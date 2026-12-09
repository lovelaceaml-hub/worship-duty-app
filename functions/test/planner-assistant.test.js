'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { memoryDb } = require('./memory-db');
const { fakeSheets } = require('./fake-sheets');
const { isoToSerial } = require('../entry-grid');
const { createPlannerAssistant, delimitedRows, imagePart, matchRows } = require('../planner-assistant');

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
  const run = createPlannerAssistant({ db: memoryDb(docs, { live: true }), ai, now: () => Date.parse('2026-07-08T00:00:00Z') });
  return { run: (data, auth = actor) => run({ auth, data: { ...scope, ...data } }), docs };
}

test('imports long CSV and pasted wide ranges with quoted, tab-delimited cells', () => {
  const expected = [{ ...entry, memberName: 'Member, A.' }];
  assert.deepEqual(delimitedRows('Date,Service,Duty,Member\r\n7/18/2026,Morning,Opening Prayer,"Member, A."'), expected);
  assert.deepEqual(delimitedRows('Date\tService Time\tOpening Prayer\tClosing Prayer\n7/18/2026\tMorning\tMember, A.\t'), [{ ...expected[0], duty: 'Sermon' }]);
  assert.deepEqual(delimitedRows('Worship Schedule\nDate,Service,Duty,Member\n7/18/26,Morning,Opening Prayer,A. Member').map(row => row.duty), ['Opening Prayer']);
  assert.deepEqual(delimitedRows('Date,Service,Usher #1,Ushers #2,Lobby Security\n12/12/2026,A,D. Crispin K,B. Dunstan,B. Ivor').map(row => row.duty),
    ['Usher #1', 'Usher #2', 'Lobby Security']);
  assert.throws(() => delimitedRows('Date,Member\n7/18/2026,Nobody'), { code: 'invalid-argument' });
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

test('AI questions use scoped upcoming services and mask assignment names before calling the model', async () => {
  const { run, docs } = assistant(async (parts, _instructions, schema) => {
    const context = JSON.parse(parts[0].text);
    assert.equal(context.today, '2026-07-07');
    assert.equal(context.question, 'Is MEMBER_1 the presider?');
    assert.equal(context.previousQuestion, 'Who is serving?');
    assert.equal(context.signedInMember, 'MEMBER_2');
    assert.equal(context.schedule.length, 1);
    assert.deepEqual(context.schedule[0].assignments, [['Presider', 'MEMBER_1']]);
    assert.equal(schema.type, 'object');
    assert.equal(schema.additionalProperties, false);
    return { answer: 'MEMBER_1 is the presider.', action: 'draft', date: '2026-07-18', service: 'Morning', duty: 'Closing Prayer' };
  });
  const result = await run({ kind: 'question', question: 'Is P. Example the presider?', previousQuestion: 'Who is serving?' });
  assert.deepEqual(result, { kind: 'draft', answer: 'P. Example is the presider.', date: '2026-07-18', service: 'Morning', duty: 'Closing Prayer' });
  assert.deepEqual(docs['schedule/2026-07-18_morning'].assignments, service.assignments);
  await assert.rejects(run({ kind: 'question', department: 'Media', question: 'Who is serving?' }), { code: 'permission-denied' });
  await assert.rejects(run({ kind: 'question', department: 'All', question: 'Who is serving?' }), { code: 'permission-denied' });
});

test('first-person questions get the verified member alias, including assignments under a former name', async () => {
  const { run, docs } = assistant(async (parts, instructions) => {
    const context = JSON.parse(parts[0].text);
    assert.equal(context.question, 'When am I serving?');
    assert.equal(context.previousQuestion, 'Is MEMBER_2 serving?');
    assert.deepEqual(context.schedule[0].assignments, [['Presider', 'MEMBER_1'], ['Closing Prayer', context.signedInMember]]);
    assert.doesNotMatch(parts[0].text, /F\. Leader|F\. Former|Impostor/);
    assert.match(instructions, /Resolve I, me, my and mine/);
    return { answer: 'You have Closing Prayer on July 18.', action: 'answer', date: '', service: '', duty: '' };
  });
  docs['app/nameMap'] = { map: { 'F. Former': 'F. Leader' } };
  docs['schedule/2026-07-18_morning'] = { ...service, assignments: { ...service.assignments, 'Closing Prayer': 'F. Former' } };
  assert.deepEqual(await run({ kind: 'question', question: 'When am I serving?', previousQuestion: 'Is F. Former serving?', memberName: 'Impostor' }),
    { kind: 'answer', answer: 'You have Closing Prayer on July 18.' });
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
  for (let attempts = 0; attempts < 6; attempts++) {
    const result = await run({ kind: 'image', source });
    assert.deepEqual(result.rows.map(({ serviceId, duty, memberName }) => ({ serviceId, duty, memberName })),
      [{ serviceId: service.id, duty: 'Sermon', memberName: 'A. Member' }]);
    assert.equal(result.skipped, 1);
  }
  await assert.rejects(run({ kind: 'image', source }), { code: 'resource-exhausted' });
  assert.equal(billed, 6);
});

test('classifies a song-only image separately from duty imports', async () => {
  const { run } = assistant(async (_parts, _instructions, schema) => {
    assert.ok(schema.properties.items);
    return { documentType: 'songs', documentNote: 'Song selections do not map to member duties.', rows: [],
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
      return { documentType: 'duties', documentNote: '', items: [],
        rows: [{ date: '07/01/2026', service: 'Morning Service', duty: 'Closing Prayer', memberName: 'A. Member' }] };
    }, now: () => Date.parse('2026-07-08T00:00:00Z') });
  const result = await run({ auth: actor, data: { ...scope, kind: 'image', source: {
    mimeType: 'image/png', data: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j/BsAAAAASUVORK5CYII=', 'base64').toString('base64')
  } } });
  assert.equal(called, true);
  assert.equal(result.skippedDetails[0].reason, 'past-service');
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
  const { publicSheetRows } = require('../planner-assistant');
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
  const { publicSheetRows } = require('../planner-assistant');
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
