'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { memoryDb } = require('./memory-db');
const { fakeSheets } = require('./fake-sheets');
const { isoToSerial } = require('../entry-grid');
const { createPlannerAssistant, parseDelimitedDocument, imagePart, matchRows, publicSheetDocument } = require('../planner-assistant');
const delimitedRows = source => parseDelimitedDocument(source).rows;
const publicSheetRows = async (id, gid, fetchResponse) => (await publicSheetDocument(id, gid, {}, fetchResponse)).rows;

const scope = { month: '2026-07', department: 'Worship' };
const actor = { uid: 'leader', memberName: 'F. Leader' };
const service = { id: '2026-07-18_morning', date: '2026-07-18', service: 'Morning', time: '09:00',
  assignments: { Presider: 'P. Example', 'Usher Door': 'U. Example' } };
const entry = { date: '7/18/2026', service: 'Morning', duty: 'Opening Prayer', memberName: 'A. Member' };

function assistant(ai) {
  const docs = {
    'app/leaderConfig': { departmentLeaders: { Worship: ['F. Leader'] } },
    'schedule/2026-07-18_morning': service,
    'schedule/2026-07-01_morning': { ...service, date: '2026-07-01' },
    'schedule/2026-08-01_morning': { ...service, date: '2026-08-01' }
  };
  const run = createPlannerAssistant({ db: memoryDb(docs, { live: true }), ai, now: () => Date.parse('2026-07-08T00:00:00Z'),
    fetchSongs: async () => { throw new Error('no network in tests'); } });
  return { run: (data, auth = actor) => run({ auth, data: { ...scope, ...data } }), docs };
}

test('imports long CSV and pasted wide ranges with quoted, tab-delimited cells', () => {
  const expected = [{ ...entry, memberName: 'Member, A.' }];
  const projected = rows => rows.map(({ date, service, duty, memberName }) => ({ date, service, duty, memberName }));
  assert.deepEqual(projected(delimitedRows('Date,Service,Duty,Member\r\n7/18/2026,Morning,Opening Prayer,"Member, A."')),
    [{ ...expected[0], date: '2026-07-18', memberName: 'Member, A.' }]);
  assert.deepEqual(projected(delimitedRows('Date\tService Time\tOpening Prayer\tClosing Prayer\n7/18/2026\tMorning\tMember, A.\t')),
    [{ ...expected[0], date: '2026-07-18', duty: 'Sermon', memberName: 'Member, A.' }]);
  assert.deepEqual(delimitedRows('Worship Schedule\nDate,Service,Duty,Member\n7/18/26,Morning,Opening Prayer,A. Member').map(row => row.duty), ['Opening Prayer']);
  assert.deepEqual(delimitedRows('Date,Service,Usher #1,Ushers #2,Lobby Security\n12/12/2026,A,D. Crispin K,B. Dunstan,B. Ivor').map(row => row.duty),
    ['Usher #1', 'Usher #2', 'Lobby Security']);
  assert.throws(() => delimitedRows('Date,Member\n7/18/2026,Nobody'), { code: 'invalid-argument' });
});

test('parses titled song tables, expands merged dates and keeps blank source cells', () => {
  const document = parseDelimitedDocument([
    'December 2026',
    'Date,Service,Song Number,Title',
    '12/1,E,194,This Earthly and Incomplete',
    ',M,App 33,I Reminisce About Your Love',
    '12/5,A,,Our Mother Saves the World'
  ].join('\n'), { selectedMonth: '2026-07' });
  assert.equal(document.documentType, 'songs');
  assert.deepEqual(document.items.map(({ date, service, songNumber, songTitle }) => ({ date, service, songNumber, songTitle })), [
    { date: '2026-12-01', service: 'Evening', songNumber: '194', songTitle: 'This Earthly and Incomplete' },
    { date: '2026-12-01', service: 'Morning', songNumber: 'App 33', songTitle: 'I Reminisce About Your Love' },
    { date: '2026-12-05', service: 'Afternoon', songNumber: '', songTitle: 'Our Mother Saves the World' }
  ]);
  assert.equal(document.items[1].source.date, '');
  assert.equal(document.items[1].source.mergedDate, '12/1');
  assert.equal(document.items[2].source.songNumber, '');
});

test('parses headerless song calendar rows and dates that include a weekday suffix', () => {
  const document = parseDelimitedDocument([
    'August 2026',
    '08/01 Saturday,E,194,This Earthly and Incomplete',
    ',M,App 33,I Reminisce About Your Love',
    ',A,,Our Mother Saves the World'
  ].join('\n'), { selectedMonth: '2026-12' });
  assert.equal(document.documentType, 'songs');
  assert.equal(document.items.length, 3);
  assert.equal(document.items[0].date, '2026-08-01');
  assert.deepEqual(document.items.map(item => item.service), ['Evening', 'Morning', 'Afternoon']);
  assert.equal(document.items[1].date, '2026-08-01');
  assert.equal(document.items[2].songNumber, '');
  assert.equal(document.items[0].sourceDate, '08/01 Saturday');
});

test('limits month-title inference to the title preamble and clears invalid merged song dates', () => {
  const scoped = parseDelimitedDocument([
    'Date,Service,Song Number,Title',
    '08/01 Saturday,E,194,See December 2026',
    ',M,App 33,I Reminisce About Your Love'
  ].join('\n'), { selectedMonth: '2026-08' });
  assert.deepEqual(scoped.items.map(item => item.date), ['2026-08-01', '2026-08-01']);
  const headerless = parseDelimitedDocument([
    '08/01 Saturday,E,194,See December 2026',
    ',M,App 33,I Reminisce About Your Love'
  ].join('\n'), { selectedMonth: '2026-08' });
  assert.deepEqual(headerless.items.map(item => item.date), ['2026-08-01', '2026-08-01']);

  const invalid = parseDelimitedDocument([
    'December 2026',
    'Date,Service,Song Number,Title',
    '12/1,E,194,This Earthly and Incomplete',
    'not a date,M,App 33,I Reminisce About Your Love',
    ',A,187,O Garden Where I Lived'
  ].join('\n'), { selectedMonth: '2026-12' });
  assert.deepEqual(invalid.items.map(item => item.date), ['2026-12-01', '', '']);
  assert.equal(invalid.items[2].source.mergedDate, '');

  const invalidDutyDate = parseDelimitedDocument([
    'December 2026',
    'Date,Service,Usher #1',
    '12/1,Evening Service,B. Dunstan',
    'not a date,Morning Service,D. Crispin K',
    ',Afternoon Service,B. Ansel'
  ].join('\n'));
  assert.deepEqual(invalidDutyDate.rows.map(row => row.date), ['2026-12-01', '', '']);
});

test('accepts alternate duty headers, carries merged dates, and never moves a Tuesday row to Saturday', () => {
  const document = parseDelimitedDocument([
    'August 2026',
    'Service Date,Period,Role,Volunteer',
    '08/04 Tuesday,Evening Service,Closing Prayer,D. Jarvis',
    ',Morning Service,Usher #1,B. Jethro'
  ].join('\n'), { selectedMonth: '2026-12' });
  assert.deepEqual(document.rows.map(row => [row.date, row.service, row.duty, row.memberName]), [
    ['2026-08-04', 'Evening Service', 'Closing Prayer', 'D. Jarvis'],
    ['2026-08-04', 'Morning Service', 'Usher #1', 'B. Jethro']
  ]);
  assert.equal(document.rows[1].source.mergedDate, '08/04 Tuesday');
  const services = [
    { id: '2026-08-04_evening', date: '2026-08-04', service: 'Evening', assignments: {} },
    { id: '2026-08-08_morning', date: '2026-08-08', service: 'Morning', assignments: {} }
  ];
  const result = matchRows(document.rows, services, new Set(['Closing Prayer', 'Usher #1']), {}, '2026-08');
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].serviceId, '2026-08-04_evening');
  assert.equal(result.skippedDetails[0].reason, 'service-unmatched');
});

test('uses a centered Saturday afternoon date for blank morning only in a Third Day bracketed cycle', () => {
  const document = parseDelimitedDocument([
    'Date,Service,Usher #1',
    'Third Day 12/01/2026,Evening Service,B. Delmar',
    ',Morning Service,D. Crispin K',
    'Sabbath Day 12/05/2026,Afternoon Service,D. Crispin K',
    ',Evening Service,B. Gilbart',
    'Third Day 12/08/2026,Evening Service,B. Dunstan'
  ].join('\n'), { sourceScopeMonth: '2026-12' });
  assert.deepEqual(document.rows.map(row => [row.date, row.service, row.memberName]), [
    ['2026-12-01', 'Evening Service', 'B. Delmar'],
    ['2026-12-05', 'Morning Service', 'D. Crispin K'],
    ['2026-12-05', 'Afternoon Service', 'D. Crispin K'],
    ['2026-12-05', 'Evening Service', 'B. Gilbart'],
    ['2026-12-08', 'Evening Service', 'B. Dunstan']
  ]);
  assert.equal(document.rows[1].source.rawDate, '');
  assert.equal(document.rows[1].source.mergedDate, 'Sabbath Day 12/05/2026');

  const unsafe = parseDelimitedDocument([
    'Date,Service,Usher #1',
    'Third Day 12/01,Evening Service,B. Delmar',
    ',Morning Service,D. Crispin K'
  ].join('\n'), { source: { scope: { month: '2026-12' } } });
  assert.equal(unsafe.rows[1].date, '2026-12-01');
  assert.equal(unsafe.rows[0].date, '2026-12-01');
});

test('does not infer a missing year from the selected month when it conflicts with the source title', () => {
  const document = parseDelimitedDocument([
    'December 2026',
    'Date,Service,Usher #1',
    '08/01 Saturday,Morning Service,B. Dunstan'
  ].join('\n'), { selectedMonth: '2026-08' });
  const result = matchRows(document.rows, [
    { id: '2026-08-01_morning', date: '2026-08-01', service: 'Morning', assignments: {} }
  ], new Set(['Usher #1']), {}, '2026-08');
  assert.equal(result.rows.length, 0);
  assert.equal(result.skippedDetails[0].reason, 'date-unreadable');
  assert.equal(result.skippedDetails[0].sourceDate, '08/01 Saturday');
});

test('filters dash placeholders before creating CSV assignments and skipped-row counts', () => {
  const document = parseDelimitedDocument('Date,Service,Usher #1,Usher #2\n12/12/2026,Afternoon,-,B. Dunstan');
  assert.deepEqual(document.rows.map(row => row.duty), ['Usher #2']);
  const result = matchRows([
    { date: '2026-07-18', service: 'Morning', duty: 'Closing Prayer', memberName: '-' }
  ], [service], new Set(['Closing Prayer']), {}, '2026-07');
  assert.equal(result.rows.length, 0);
  assert.equal(result.skipped, 0);
});

test('reports ambiguous fallback columns rather than guessing', () => {
  assert.throws(() => parseDelimitedDocument('Date,Service Date,Service,Role,Volunteer\n12/12/2026,12/12/2026,Afternoon,Usher #1,B. Dunstan'),
    { code: 'invalid-argument' });
});

test('preserves populated unfamiliar duty columns for explicit unmatched review', () => {
  const document = parseDelimitedDocument([
    'Date,Service,Announcer,Player of Thanks,Closing Prayer',
    '08/01 Saturday,Morning,B. Dunstan,B. Brock,D. Clio'
  ].join('\n'), { selectedMonth: '2026-08' });
  assert.deepEqual(document.rows.map(row => [row.duty, row.memberName]), [
    ['Announcer', 'B. Dunstan'], ['Player of Thanks', 'B. Brock'], ['Closing Prayer', 'D. Clio']
  ]);
  const result = matchRows(document.rows, [
    { id: '2026-08-01_morning', date: '2026-08-01', service: 'Morning', assignments: {} }
  ], new Set(['Prayer of Thanks', 'Closing Prayer']), {}, '2026-08');
  assert.equal(result.rows.length, 1);
  assert.deepEqual(result.skippedDetails.map(row => [row.sourceDuty, row.reason]), [
    ['Announcer', 'duty-unmatched'], ['Player of Thanks', 'duty-unmatched']
  ]);
});

test('returns spreadsheet song rows through the assistant import response', async () => {
  const { run } = assistant(() => assert.fail('song tables do not call OpenAI'));
  const result = await run({ kind: 'table', source: 'December 2026\n12/1,E,194,This Earthly and Incomplete\n,M,App 33,I Reminisce About Your Love' });
  assert.equal(result.documentType, 'songs');
  assert.equal(result.rows.length, 0);
  assert.equal(result.items.length, 2);
  assert.equal(result.items[1].date, '2026-12-01');
  assert.equal(result.items[1].source.mergedDate, '12/1');
});

test('matches exact upcoming slots and provides a reason for every row it cannot use', () => {
  const result = matchRows([
    entry, { ...entry, date: '2026-07-18' }, { ...entry, memberName: 'A different person' },
    { ...entry, duty: 'Closing Prayer', date: '2026-07-31' }, { ...entry, duty: 'Presider' },
    { ...entry, duty: 'Usher Door' }, { ...entry, duty: 'Closing Prayer', date: '2026-07-18' }
  ], [service], new Set(['Presider', 'Sermon', 'Closing Prayer']), {});
  assert.deepEqual(result.rows.map(({ serviceId, duty, memberName }) => ({ serviceId, duty, memberName })),
    [{ serviceId: service.id, duty: 'Closing Prayer', memberName: 'A. Member' }]);
  assert.equal(result.skipped, 5);
  assert.deepEqual(Object.fromEntries(result.reasons), {
    'duplicate-conflict': 2, 'service-unmatched': 1, 'already-filled': 1, 'not-in-scope': 1
  });
  assert.ok(result.skippedDetails.every(item => item.sourceDate && item.sourceDuty && item.sourceName && item.reason));
});

test('recognizes day labels and dotted dates, and separates a past service from a missing service', () => {
  const past = { ...service, id: '2026-07-01_morning', date: '2026-07-01', assignments: {} };
  const result = matchRows([
    { ...entry, date: 'Sabbath Day 07.01.26' },
    { ...entry, date: '08/01/2026' }
  ], [], new Set(['Sermon']), {}, '2026-07', [past]);
  assert.deepEqual(result.skippedDetails.map(item => item.reason), ['past-service', 'outside-month']);
});

test('normalizes common service labels while requiring an exact available service date', () => {
  const services = ['Morning', 'Afternoon', 'Evening'].map(label => ({ ...service,
    id: '2026-07-18_' + label.toLowerCase(), service: label, assignments: {} }));
  const rows = [
    { ...entry, date: '7/18/26', service: 'Morning Service', duty: 'Opening Prayer', memberName: 'D. Crispin K' },
    { ...entry, date: '7/18/26', service: 'A', duty: 'Usher #1', memberName: 'B. Dunstan' },
    { ...entry, date: '7/18/26', service: 'E', duty: 'Ushers #2', memberName: 'B. Ivor' }
  ];
  const result = matchRows(rows, services, new Set(['Sermon', 'Usher #1', 'Usher #2']), {}, '2026-07');
  assert.equal(result.rows.length, 3);
  assert.equal(result.rows[0].memberName, 'D. Crispin');
  assert.deepEqual(result.rows.map(row => row.serviceId), ['2026-07-18_morning', '2026-07-18_afternoon', '2026-07-18_evening']);
});

test('matches an event label only through its unique service-period label', () => {
  const saturdayMorning = { ...service, date: '2026-07-18', service: 'Morning', assignments: {} };
  const result = matchRows([{ ...entry, date: '07/18/2026', service: 'Sabbath Day · Morning Service', duty: 'Usher #1' }],
    [saturdayMorning], new Set(['Usher #1']), {}, '2026-07');
  assert.equal(result.rows[0].serviceId, service.id);
  assert.equal(result.rows[0].sourceService, 'Sabbath Day · Morning Service');
});

test('AI questions use scoped upcoming services and mask assignment names before calling the model', async () => {
  const { run, docs } = assistant(async (parts, _instructions, schema) => {
    const context = JSON.parse(parts[0].text);
    assert.equal(context.today, '2026-07-07');
    assert.equal(context.question, 'Is MEMBER_1 the presider?');
    assert.deepEqual(context.history, ['[Mon, Jul 6, 2026, 5:00 PM] Member: Who is serving? | Assistant: MEMBER_1 presides.']);
    assert.equal(context.songCatalog, undefined);
    assert.equal(context.appGuide, undefined);
    assert.equal(context.signedInMember, 'MEMBER_2');
    assert.deepEqual(context.schedule, ['2026-07-18 Morning 09:00 · Presider MEMBER_1']);
    assert.equal(context.access.canDraftDuties, true);
    assert.equal(schema.type, 'object');
    assert.equal(schema.additionalProperties, false);
    return { answer: 'MEMBER_1 is the presider.', action: 'draft', date: '2026-07-18', service: 'Morning', duty: 'Closing Prayer' };
  });
  docs['assistantChats/leader/turns/old'] = { at: Date.parse('2026-07-07T00:00:00Z'), question: 'Who is serving?', answer: 'P. Example presides.', kind: 'answer' };
  docs['assistantChats/leader/turns/too-old'] = { at: Date.parse('2026-07-01T00:00:00Z'), question: 'Ancient', answer: 'Old', kind: 'answer' };
  const result = await run({ kind: 'question', question: 'Is P. Example the presider?' });
  assert.deepEqual(result, { kind: 'draft', answer: 'P. Example is the presider.', date: '2026-07-18', service: 'Morning', duty: 'Closing Prayer', at: Date.parse('2026-07-08T00:00:00Z') });
  const saved = Object.entries(docs).filter(([path]) => path.startsWith('assistantChats/leader/turns/') && !path.endsWith('old')).map(([, turn]) => turn);
  assert.deepEqual(saved.map(turn => turn.question), ['Is P. Example the presider?']);
  assert.deepEqual(docs['schedule/2026-07-18_morning'].assignments, service.assignments);
  await assert.rejects(run({ kind: 'question', department: 'Media', question: 'Who is serving?' }), { code: 'permission-denied' });
  await assert.rejects(run({ kind: 'question', department: 'All', question: 'Who is serving?' }), { code: 'permission-denied' });
});

test('first-person schedule questions use the verified member and former-name map without an AI call', async () => {
  const { run, docs } = assistant(() => assert.fail('personal schedule answers are deterministic'));
  docs['app/nameMap'] = { map: { 'F. Former': 'F. Leader' } };
  docs['schedule/2026-07-18_morning'] = { ...service, assignments: { ...service.assignments, 'Closing Prayer': 'F. Former' } };
  assert.deepEqual(await run({ kind: 'question', question: 'When am I serving?', previousQuestion: 'Is F. Former serving?', memberName: 'Impostor' }),
    { kind: 'answer', answer: 'You are assigned to Closing Prayer at Morning Service on Saturday, July 18 at 9:00 AM.', at: Date.parse('2026-07-08T00:00:00Z') });
});

test('personal schedule answers name prayers as the app shows them, not as they are stored', async () => {
  const { run, docs } = assistant(() => assert.fail('personal schedule answers are deterministic'));
  docs['schedule/2026-07-18_morning'] = { ...service, assignments: { Sermon: 'F. Leader' } };
  docs['schedule/2026-07-21_evening'] = { date: '2026-07-21', service: 'Evening', time: '19:30', assignments: { 'Prayer of Thanks': 'F. Leader' } };
  const result = await run({ kind: 'question', question: 'When am I serving?' });
  assert.match(result.answer, /- Opening Prayer · Morning Service, Saturday, July 18 at 9:00 AM/);
  assert.match(result.answer, /- Thanks Prayer · Evening Service, Tuesday, July 21 at 7:30 PM/);
  assert.doesNotMatch(result.answer, /Sermon|Prayer of Thanks/);
});

test('member view and model context use the displayed prayer names', async () => {
  const assignments = { Sermon: 'M. Member', 'Prayer of Thanks': 'M. Member' };
  const extra = { 'schedule/2026-07-18_morning': { ...service, assignments } };
  const member = { uid: 'member', memberName: 'M. Member' };
  const ask = memberAssistant(async parts => {
    const context = JSON.parse(parts[0].text);
    assert.deepEqual(context.schedule, ['2026-07-18 Morning 09:00 · Opening Prayer MEMBER_1; Thanks Prayer MEMBER_1']);
    assert.deepEqual(context.myDuties, ['2026-07-18 Morning 09:00 · Opening Prayer', '2026-07-18 Morning 09:00 · Thanks Prayer']);
    return { answer: 'Both prayers.', action: 'answer' };
  }, extra);
  const personal = await ask({ kind: 'question', question: 'When am I serving?' }, member);
  assert.match(personal.answer, /Opening Prayer/);
  assert.match(personal.answer, /Thanks Prayer/);
  await ask({ kind: 'question', question: 'Who is serving on July 18?' }, member);
});

test('personal schedule question does not claim another member’s assigned duty', async () => {
  const { run } = assistant(() => assert.fail('personal schedule response must not call the model'));
  const result = await run({ kind: 'question', question: 'When am I serving?' });
  assert.deepEqual(result, { kind: 'answer', answer: 'I don’t see any upcoming assignments for you in the selected month.', at: Date.parse('2026-07-08T00:00:00Z') });
});

test('bounds billed calls and validates image content before starting extraction', async () => {
  let billed = 0;
  const { run } = assistant(async parts => {
    billed++;
    assert.equal(parts[0].inlineData.mimeType, 'image/png');
    return { rows: [entry, { ...entry, date: '2026-08-01' }] };
  });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j/BsAAAAASUVORK5CYII=', 'base64').toString('base64');
  const source = { mimeType: 'image/png', data: png };
  assert.throws(() => imagePart({ ...source, mimeType: 'image/jpeg' }), { code: 'invalid-argument' });
  await assert.rejects(run({ kind: 'image', source: { ...source, data: 'file' } }), { code: 'invalid-argument' });
  for (let attempts = 0; attempts < 30; attempts++) {
    const result = await run({ kind: 'image', source });
    assert.deepEqual(result.rows.map(({ serviceId, duty, memberName }) => ({ serviceId, duty, memberName })),
      [{ serviceId: service.id, duty: 'Sermon', memberName: 'A. Member' }]);
    assert.equal(result.skipped, 1);
  }
  await assert.rejects(run({ kind: 'image', source }), { code: 'resource-exhausted' });
  assert.equal(billed, 30);
});

test('classifies a song-only image separately from duty imports', async () => {
  const { run } = assistant(async (_parts, _instructions, schema) => {
    assert.ok(schema.properties.items);
    return { documentType: 'songs', documentNote: 'Song selections do not map to member duties.', sourceMonth: '2026-12', rows: [],
      items: [{ date: '2026-12-05', service: 'Morning', songNumber: '33', songTitle: 'I Reminisce About Your Love' }] };
  });
  const source = { mimeType: 'image/png', data: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j/BsAAAAASUVORK5CYII=', 'base64').toString('base64') };
  const result = await run({ kind: 'image', source });
  assert.equal(result.documentType, 'songs');
  assert.deepEqual(result.rows, []);
  assert.equal(result.items[0].songNumber, '33');
});

test('still transcribes an image when the month has no future services and explains that rows are past', async () => {
  const docs = {
    'app/leaderConfig': { departmentLeaders: { Worship: ['F. Leader'] } },
    'schedule/2026-07-01_morning': { ...service, id: undefined, date: '2026-07-01', assignments: {} }
  };
  let called = false;
  const run = createPlannerAssistant({ db: memoryDb(docs, { live: true }),
    ai: async (_parts, _instructions, schema) => {
      called = true;
      assert.equal(schema.properties.documentType.enum[0], 'duties');
      return { documentType: 'duties', documentNote: '', sourceMonth: '2026-07', items: [],
        rows: [{ date: '07/01/2026', service: 'Morning Service', duty: 'Closing Prayer', memberName: 'A. Member' }] };
    }, now: () => Date.parse('2026-07-08T00:00:00Z') });
  const result = await run({ auth: actor, data: { ...scope, kind: 'image', source: {
    mimeType: 'image/png', data: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j/BsAAAAASUVORK5CYII=', 'base64').toString('base64')
  } } });
  assert.equal(called, true);
  assert.equal(result.skippedDetails[0].reason, 'past-service');
});

test('uses only the image document sourceMonth to classify month-only OCR dates', async () => {
  const { run } = assistant(async (_parts, _instructions, schema) => {
    assert.ok(schema.properties.sourceMonth);
    return { documentType: 'duties', documentNote: 'August 2026', sourceMonth: '2026-08', items: [],
      rows: [{ date: '08/01 Saturday', service: 'Morning Service', duty: 'Announcer', memberName: 'B. Dunstan' }] };
  });
  const source = { mimeType: 'image/png', data: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j/BsAAAAASUVORK5CYII=', 'base64').toString('base64') };
  const result = await run({ kind: 'image', source });
  assert.equal(result.skippedDetails[0].sourceDate, '08/01 Saturday');
  assert.equal(result.skippedDetails[0].reason, 'outside-month');
});


test('reads only the configured linked Sheet year and returns scoped, unfilled duties without writing', async () => {
  const docs = {
    'app/settings': { sheetId: 'organization-sheet' },
    'app/leaderConfig': { departmentLeaders: { Worship: ['F. Leader'] } },
    'schedule/2026-07-18_morning': service
  };
  const sheets = fakeSheets({
    '2026 Entry': [
      ['Worship schedule'], ['Date', 'Service', 'Worship', 'Presider', 'Closing Prayer', 'Media Booth #2'],
      ['July 2026'], [isoToSerial(service.date), 'Morning', 'Sabbath Day', 'Other Person', 'A. Member', 'U. Example']
    ],
    '2025 Entry': []
  });
  const read = sheets.values;
  sheets.values = async title => {
    assert.equal(title, '2026 Entry');
    return read(title);
  };
  const handler = createPlannerAssistant({
    db: memoryDb(docs),
    createSheets: id => {
      assert.equal(id, 'organization-sheet');
      return sheets;
    },
    ai: () => assert.fail('linked imports do not use the model'),
    now: () => Date.parse('2026-07-08T00:00:00Z')
  });
  const result = await handler({ auth: actor, data: { ...scope, kind: 'sheet', sheetId: 'untrusted' } });
  assert.deepEqual(result.rows.map(({ serviceId, duty, memberName }) => ({ serviceId, duty, memberName })),
    [{ serviceId: service.id, duty: 'Closing Prayer', memberName: 'A. Member' }]);
  assert.equal(result.skippedDetails[0].reason, 'already-filled');
  assert.deepEqual(sheets.log, []);
});

test('validates a pasted Sheet URL and requires its selected tab to match the plan year', async () => {
  const docs = {
    'app/settings': { sheetId: 'organization-sheet' },
    'app/leaderConfig': { departmentLeaders: { Worship: ['F. Leader'] } },
    'schedule/2026-07-18_morning': service
  };
  const sheets = fakeSheets({ '2026 Entry': [[''], ['Date', 'Service', 'Closing Prayer'], [isoToSerial(service.date), 'Morning', 'A. Member']],
    '2025 Entry': [[''], ['Date', 'Service', 'Closing Prayer']] });
  const handler = createPlannerAssistant({ db: memoryDb(docs), createSheets: () => sheets,
    ai: () => assert.fail('sheet URL does not use the model'), fetchSheet: async () => assert.fail('linked sheet uses Sheets API'),
    now: () => Date.parse('2026-07-08T00:00:00Z') });
  const linked = await handler({ auth: actor, data: { ...scope, kind: 'sheetUrl', sheetId: 'organization-sheet', gid: '100' } });
  assert.equal(linked.rows.length, 1);
  await assert.rejects(handler({ auth: actor, data: { ...scope, kind: 'sheetUrl', sheetId: 'organization-sheet', gid: '101' } }),
    error => error.code === 'failed-precondition' && /2026 Entry/.test(error.message));
  await assert.rejects(handler({ auth: actor, data: { ...scope, kind: 'sheetUrl', sheetId: 'organization-sheet', gid: '999' } }),
    { code: 'failed-precondition' });
  await assert.rejects(handler({ auth: actor, data: { ...scope, kind: 'sheetUrl', sheetId: 'different-sheet', gid: '100' } }),
    { code: 'failed-precondition' });
});

test('public Sheet URL export uses a fixed endpoint, disables redirects and caps response size', async () => {
  const calls = [];
  const fakeFetch = async (url, options) => {
    calls.push({ url: String(url), options });
    return { ok: true, status: 200, headers: { get: () => 'text/csv' }, text: async () =>
      'Date,Service,Closing Prayer\n7/18/2026,Morning,A. Member' };
  };
  const rows = await publicSheetRows('public_sheet_id_12345678901234567890', '123', fakeFetch);
  assert.equal(rows[0].memberName, 'A. Member');
  assert.match(calls[0].url, /^https:\/\/docs\.google\.com\/spreadsheets\/d\//);
  assert.equal(calls[0].options.redirect, 'manual');
  await assert.rejects(publicSheetRows('x/evil.example', '', fakeFetch), { code: 'invalid-argument' });
  await assert.rejects(publicSheetRows('public_sheet_id_12345678901234567890', 'nope', fakeFetch), { code: 'invalid-argument' });
});

test('follows only the bounded public Google Sheets CSV redirect and preserves layout errors', async () => {
  const id = '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms';
  const calls = [];
  const fakeFetch = async (url, options) => {
    calls.push(String(url));
    if (calls.length === 1) return { status: 307, ok: false, headers: { get: name => name === 'location'
      ? 'https://doc-08-4o-sheets.googleusercontent.com/export.csv' : null } };
    return { status: 200, ok: true, headers: { get: name => name === 'content-type' ? 'text/csv' : null },
      text: async () => 'unrecognized,worksheet\nvalue,value' };
  };
  await assert.rejects(publicSheetRows(id, '0', fakeFetch), { code: 'invalid-argument' });
  assert.equal(calls.length, 2);
  assert.match(calls[0], /^https:\/\/docs\.google\.com\//);
  assert.match(calls[1], /^https:\/\/doc-08-4o-sheets\.googleusercontent\.com\//);
  const unsafe = async () => ({ status: 307, ok: false, headers: { get: () => 'https://evil.example/data' } });
  await assert.rejects(publicSheetRows(id, '0', unsafe), { code: 'failed-precondition' });
});

test('returns public Sheet song rows and identifies the default tab when a gid is absent', async () => {
  const docs = { 'app/leaderConfig': { departmentLeaders: { Worship: ['F. Leader'] } } };
  const source = 'December 2026\nDate,Service,Song Number,Title\n12/1,E,194,This Earthly and Incomplete';
  const handler = createPlannerAssistant({ db: memoryDb(docs), ai: () => assert.fail('CSV does not use OpenAI'),
    fetchSheet: async () => ({ ok: true, status: 200, headers: { get: () => 'text/csv' }, text: async () => source }),
    now: () => Date.parse('2026-07-08T00:00:00Z') });
  const result = await handler({ auth: actor, data: { ...scope, kind: 'sheetUrl', sheetId: 'public_sheet_id_12345678901234567890', gid: '7' } });
  assert.equal(result.documentType, 'songs');
  assert.equal(result.items[0].songNumber, '194');
  const defaultTab = await handler({ auth: actor, data: { ...scope, kind: 'sheetUrl', sheetId: 'public_sheet_id_12345678901234567890' } });
  assert.equal(defaultTab.items.length, 1);
  assert.match(defaultTab.documentNote, /first sheet tab/);
});

test('song questions get the catalog with counts and return a checked song suggestion for the presider service', async () => {
  const csv = ['Category,#,New Song,Duration']
    .concat(Array.from({ length: 400 }, (_, index) => 'Faith,' + (index + 1) + ',Song ' + (index + 1) + ',2:30'))
    .concat(['Repentance,Appx. 32,Appendix Song,3:00']).join('\n');
  let fetched = 0;
  const fetchSongs = async () => { fetched++; return { ok: true, text: async () => csv }; };
  const docs = {
    'app/leaderConfig': { departmentLeaders: { Worship: ['F. Leader'] } },
    'schedule/2026-07-18_morning': { ...service, assignments: { Presider: 'F. Leader' } },
    'songStats/312': { timesSung: 4, lastSung: '2026-06-01' },
    'setlists/2026-07-18_morning': { date: '2026-07-18', serviceLabel: 'Morning', songs: ['001'] }
  };
  const run = createPlannerAssistant({ db: memoryDb(docs, { live: true }), fetchSongs, now: () => Date.parse('2026-07-08T00:00:00Z'),
    ai: async (parts, instructions) => {
      const context = JSON.parse(parts[1].text);
      assert.match(instructions, /App guide:[\s\S]*Presider tab/);
      const catalog = parts[0].text.split('\n').slice(1);
      assert.equal(catalog.length, 401, 'every song');
      assert.ok(catalog.includes('312|312|Song 312|Faith|2:30|4|2026-06-01'));
      assert.ok(catalog.includes('appx-32|A32|Appendix Song|Repentance|3:00|0|'));
      assert.deepEqual(context.myDuties, ['2026-07-18 Morning 09:00 · Presider']);
      assert.deepEqual(context.songLists, ['2026-07-18 Morning: 001']);
      return { answer: 'Try these.', action: 'songs', date: '', service: '', duty: '', songDate: '2026-07-18', songService: 'Morning',
        songIds: ['A32', '312', '312', 'nope'] };
    } });
  const result = await run({ auth: actor, data: { ...scope, kind: 'question', question: 'Help me pick songs for my Presider duty. I want A32 and 312.' } });
  assert.equal(result.kind, 'songs');
  assert.deepEqual(result.songs.map(song => song.number), ['A32', '312']);
  assert.equal(result.serviceId, '2026-07-18_morning');
  assert.equal(result.confirm, true);
  assert.match(result.answer, /Try these\.\n\nDo you want to confirm this action\?$/);
  assert.equal(fetched, 1);
});

test('song and how-to questions about my duties go to the assistant, not the fixed schedule answer', async () => {
  let called = 0;
  const { run } = assistant(async () => { called++; return { answer: 'Open My Duties.', action: 'answer', date: '', service: '', duty: '', songDate: '', songService: '', songIds: [] }; });
  const result = await run({ kind: 'question', question: 'How do I ask for a change to my upcoming duties?' });
  assert.equal(called, 1);
  assert.equal(result.answer, 'Open My Duties.');
});

function memberAssistant(ai, extra = {}) {
  const docs = {
    'app/leaderConfig': { departmentLeaders: { Worship: ['F. Leader'] } },
    'app/departments': { map: { "Children's Teachers": ['C. Teacher'], 'Usher Sisters': ['U. Example'] } },
    'schedule/2026-07-18_morning': { ...service, assignments: { Presider: 'P. Example', 'Usher Door': 'U. Example', 'Small Sanctuary #1': 'C. Teacher' } },
    ...extra
  };
  const run = createPlannerAssistant({ db: memoryDb(docs, { live: true }), ai, now: () => Date.parse('2026-07-08T00:00:00Z'),
    fetchSongs: async () => { throw new Error('no network in tests'); } });
  return (data, auth) => run({ auth, data: { month: '2026-07', department: 'Mine', ...data } });
}

test('any member can ask in their own view, sees what the app shows them and cannot draft or import', async () => {
  const contexts = [];
  const ask = memberAssistant(async parts => {
    contexts.push(JSON.parse(parts[0].text));
    return { answer: 'Drafted.', action: 'draft', date: '', service: '', duty: '', songDate: '', songService: '', songIds: [] };
  });
  const usher = { uid: 'usher', memberName: 'U. Example' };
  const result = await ask({ kind: 'question', question: 'Who is presiding this month?' }, usher);
  assert.equal(result.kind, 'answer');
  assert.equal(contexts[0].access.role, 'member');
  assert.equal(contexts[0].access.canDraftDuties, false);
  assert.match(contexts[0].schedule[0], /Presider MEMBER_\d; Usher Door MEMBER_\d; Small Sanctuary #1 MEMBER_\d/);
  await ask({ kind: 'question', question: 'Who else serves this month?' }, { uid: 'teacher', memberName: 'C. Teacher' });
  assert.equal(contexts[1].schedule[0], '2026-07-18 Morning 09:00 · Small Sanctuary #1 MEMBER_1');
  await assert.rejects(ask({ kind: 'table', source: 'Date,Service,Duty,Member' }, usher), { code: 'permission-denied' });
  await assert.rejects(ask({ kind: 'question', question: 'Hi', department: 'Worship' }, usher), { code: 'permission-denied' });
});

test('a song suggestion offers the add button only to someone who may change that service’s songs', async () => {
  const csv = ['Category,#,New Song,Duration'].concat(Array.from({ length: 400 }, (_, index) => 'Faith,' + (index + 1) + ',Song ' + (index + 1) + ',2:30')).join('\n');
  const docs = {
    'app/leaderConfig': { departmentLeaders: { Worship: ['F. Leader'] } },
    'schedule/2026-07-18_morning': { ...service, assignments: { Presider: 'P. Example' } }
  };
  const run = createPlannerAssistant({ db: memoryDb(docs, { live: true }), now: () => Date.parse('2026-07-08T00:00:00Z'),
    fetchSongs: async () => ({ ok: true, text: async () => csv }),
    ai: async () => ({ answer: 'Try these.', action: 'songs', date: '', service: '', duty: '', songDate: '2026-07-18', songService: 'Morning', songIds: ['312'] }) });
  const ask = memberName => run({ auth: { uid: memberName, memberName }, data: { month: '2026-07', department: 'Mine', kind: 'question', question: 'Suggest songs for July 18' } });
  assert.equal((await ask('P. Example')).serviceId, '2026-07-18_morning');
  const other = await ask('U. Example');
  assert.equal(other.kind, 'songs');
  assert.equal(other.serviceId, undefined);
  assert.equal(other.confirm, undefined);
});

const blank = { date: '', service: '', duty: '', songDate: '', songService: '', songIds: [], requestNote: '', feedbackKind: '', feedbackText: '' };

test('change requests and problem reports come back as actions to confirm, only for the member’s own duties', async () => {
  let reply;
  const ask = memberAssistant(async () => reply);
  const usher = { uid: 'usher', memberName: 'U. Example' };
  reply = { ...blank, answer: 'I will ask your leader to take you off Usher Door on July 18.', action: 'changeRequest',
    date: '2026-07-18', service: 'Morning', duty: 'Usher Door', requestNote: 'Out of town' };
  const request = await ask({ kind: 'question', question: 'I can’t make Usher Door on the 18th, I am out of town' }, usher);
  assert.equal(request.kind, 'confirm');
  assert.deepEqual(request.action, { type: 'changeRequest', serviceId: '2026-07-18_morning', date: '2026-07-18', service: 'Morning', duty: 'Usher Door', note: 'Out of town' });
  assert.match(request.answer, /Do you want to confirm this action\?$/);
  reply = { ...reply, duty: 'Presider' };
  const notMine = await ask({ kind: 'question', question: 'Take me off Presider on the 18th' }, usher);
  assert.equal(notMine.kind, 'answer');
  assert.equal(notMine.action, undefined);
  reply = { ...blank, answer: 'I will send this problem report.', action: 'feedback', feedbackKind: 'bug', feedbackText: 'The calendar link does not open on my phone.' };
  const report = await ask({ kind: 'question', question: 'The calendar link is broken' }, usher);
  assert.deepEqual(report.action, { type: 'feedback', feedbackKind: 'bug', text: 'The calendar link does not open on my phone.' });
});

test('conversation history loads the last three days, notes are kept, and older chats are searched only when asked about', async () => {
  const contexts = [];
  const docs = {
    'assistantChats/usher/turns/a': { at: Date.parse('2026-06-01T18:00:00Z'), question: 'Which songs for Passover?', answer: 'Try 007 and 010.', kind: 'answer' },
    'assistantChats/usher/turns/b': { at: Date.parse('2026-06-02T18:00:00Z'), question: 'Parking question', answer: 'Lot B.', kind: 'answer' },
    'assistantChats/usher/turns/c': { at: Date.parse('2026-07-07T18:00:00Z'), question: 'Hello', answer: 'Hi.', kind: 'answer' }
  };
  const ask = memberAssistant(async parts => { contexts.push(JSON.parse(parts.at(-1).text)); return { ...blank, answer: 'Okay.', action: 'answer' }; }, docs);
  const usher = { uid: 'usher', memberName: 'U. Example' };
  const history = await ask({ kind: 'history' }, usher);
  assert.deepEqual(history.turns.map(turn => turn.question), ['Hello']);
  await ask({ kind: 'note', text: 'Confirmed: change request sent.' }, usher);
  await ask({ kind: 'question', question: 'What is my next duty?' }, usher);
  assert.equal(contexts[0].archive, undefined);
  assert.equal(contexts[0].history.length, 2);
  assert.match(contexts[0].history[1], /Assistant: Confirmed: change request sent\./);
  await ask({ kind: 'question', question: 'Which Passover songs did you suggest last month?' }, usher);
  assert.equal(contexts[1].archive.length, 1);
  assert.match(contexts[1].archive[0], /^\[Mon, Jun 1, 2026, 11:00 AM\] Member: Which songs for Passover\?/);
});
