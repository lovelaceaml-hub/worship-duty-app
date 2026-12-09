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
  assert.throws(() => delimitedRows('Date,Member\n7/18/2026,Nobody'), { code: 'invalid-argument' });
});

test('matches only exact upcoming slots and drops both rows that disagree about a duty', () => {
  const result = matchRows([
    entry, { ...entry, date: '2026-07-18' }, { ...entry, memberName: 'A different person' },
    { ...entry, duty: 'Closing Prayer', date: '2026-07-31' }, { ...entry, duty: 'Presider' },
    { ...entry, duty: 'Usher Door' }, { ...entry, duty: 'Closing Prayer', date: '2026-07-18' }
  ], [service], new Set(['Presider', 'Sermon', 'Closing Prayer']), {});
  assert.deepEqual(result, { kind: 'import', rows: [{ serviceId: service.id, duty: 'Closing Prayer', memberName: 'A. Member' }], skipped: 5 });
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
    assert.deepEqual(result.rows, [{ serviceId: service.id, duty: 'Sermon', memberName: 'A. Member' }]);
    assert.equal(result.skipped, 1);
  }
  await assert.rejects(run({ kind: 'image', source }), { code: 'resource-exhausted' });
  assert.equal(billed, 6);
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
  assert.deepEqual(await handler({ auth: actor, data: { ...scope, kind: 'sheet', sheetId: 'untrusted' } }), {
    kind: 'import', rows: [{ serviceId: service.id, duty: 'Closing Prayer', memberName: 'A. Member' }], skipped: 1
  });
  assert.deepEqual(sheets.log, []);
});
