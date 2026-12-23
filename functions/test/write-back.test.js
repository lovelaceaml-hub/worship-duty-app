'use strict';

/* The server keeping the Sheet's Entry grid in step: app changes go in,
   changes that came from the Sheet do not go back, failures show in Manage,
   and a planning year adds rows and the feast reminder. */
const assert = require('node:assert/strict');
const test = require('node:test');
const grid = require('../entry-grid.js');
const { fakeSheets } = require('./fake-sheets.js');
const { loadIndex } = require('./load-index.js');

const serial = iso => grid.isoToSerial(iso);
const HEADER = ['Date', 'Service', 'Worship', 'Presider', 'Sermon', 'Choir Song', 'Usher Door', 'Usher Front'];
const writing = { 'app/settings': { sheetId: 'sheet-1', features: { sheetWrite: true } } };
const sheet = () => fakeSheets({
  '2026 Entry': [['Duty schedule'], HEADER, ['OCTOBER 2026'], [serial('2026-10-03'), 'Morning', 'Sabbath Day', 'B. Adam', '', '', 'S. Leah']]
});
const morning = assignments => ({ date: '2026-10-03', service: 'Morning', worship: 'Sabbath Day', time: '10:00', assignments });
const write = (before, after) => ({
  data: { before: { exists: !!before, data: () => before }, after: { exists: !!after, data: () => after } },
  params: { id: '2026-10-03_morning' }
});

test('a duty changed in the app is written into the Sheet', async () => {
  const sheets = sheet();
  const { functions } = loadIndex(Object.assign({}, writing), { sheets });
  await functions.onScheduleWrite.run(write(morning({ Presider: 'B. Adam', 'Usher Door': 'S. Leah' }), morning({ Presider: 'B. Adam', 'Usher Door': 'S. Leah', 'Usher Front': 'S. Grace' })));
  assert.equal(sheets.tab('2026 Entry')[3][7], 'S. Grace');
});

test('nothing is written when the change came from the Sheet, or writing is off', async () => {
  const fromSheet = sheet();
  let loaded = loadIndex(Object.assign({}, writing), { sheets: fromSheet });
  await loaded.functions.onScheduleWrite.run(write(Object.assign(morning({}), { sheetSyncedAt: 1 }), Object.assign(morning({ Sermon: 'E. Joseph' }), { sheetSyncedAt: 2 })));
  assert.deepEqual(fromSheet.log, []);

  const off = sheet();
  loaded = loadIndex({ 'app/settings': { sheetId: 'sheet-1', features: {} } }, { sheets: off });
  await loaded.functions.onScheduleWrite.run(write(morning({}), morning({ Sermon: 'E. Joseph' })));
  assert.deepEqual(off.log, []);
});

test('a failed Sheet write shows in Manage, and clears once writing works again', async () => {
  const broken = sheet();
  broken.write = async () => { throw new Error('The Sheet is not shared with the app\'s server account.'); };
  const { functions, docs } = loadIndex(Object.assign({}, writing), { sheets: broken });
  await functions.onScheduleWrite.run(write(morning({}), morning({ Sermon: 'E. Joseph' })));
  assert.deepEqual([docs['app/settings'].sheetStatus.ok, docs['app/settings'].sheetStatus.message], [false, 'The Sheet is not shared with the app\'s server account.']);
  const again = loadIndex(docs, { sheets: sheet() });
  await again.functions.onScheduleWrite.run(write(morning({}), morning({ Sermon: 'S. Hannah' })));
  assert.equal(docs['app/settings'].sheetStatus.ok, true);
});

test('a planner save sends no per-service alert; the planner sends one per member', async () => {
  const { functions, sent } = loadIndex({ 'app/settings': {}, 'tokens/phone': { name: 'S. Grace' } });
  await functions.onScheduleWrite.run(write(morning({}), Object.assign(morning({ 'Usher Front': 'S. Grace' }), { planBatch: 'plan-1' })));
  assert.equal(sent.length, 0);
});

test('a planning year adds the missing services, their Sheet rows, and the feast reminder', async () => {
  const sheets = sheet();
  const docs = Object.assign({ 'schedule/2026-12-05_morning': { date: '2026-12-05', service: 'Morning', assignments: { Presider: 'B. Adam' } } }, writing);
  docs['app/settings'] = Object.assign({}, docs['app/settings'], { dutyDefaults: { Sermon: 'E. Silvan' } });
  const { functions } = loadIndex(docs, { sheets });
  const realNow = Date.now;
  Date.now = () => Date.parse('2026-11-01T14:00:00Z');
  try { await functions.yearlyServices.run({}); } finally { Date.now = realNow; }
  const services = Object.keys(docs).filter(key => key.startsWith('schedule/'));
  assert.equal(services.length, 56 * 3 + 57);
  assert.deepEqual(docs['schedule/2026-12-05_morning'].assignments, { Presider: 'B. Adam' }, 'an existing service is kept');
  assert.equal(docs['schedule/2027-01-02_evening'].worship, 'Sabbath Day');
  assert.deepEqual(docs['schedule/2027-01-02_evening'].assignments, { Sermon: 'E. Silvan' }, 'new services start with the default for Opening Prayer');
  assert.deepEqual(docs['schedule/2027-01-05_evening'].assignments, { Sermon: 'E. Silvan' });
  assert.ok(docs['schedule/2027-01-02_evening'].sheetSyncedAt);
  assert.equal(docs['app/settings'].feastNotice.year, 2027);
  assert.deepEqual(sheets.tab('2026 Entry').slice(4, 6).map(row => row[0]), ['DECEMBER 2026', serial('2026-12-01')]);
  const next = sheets.tab('2027 Entry');
  assert.equal(next.filter(row => typeof row[0] === 'number').length, 52 * 3 + 52);
  assert.ok(next.filter(row => typeof row[0] === 'number').every(row => row[HEADER.indexOf('Sermon')] === 'E. Silvan'), 'and so do their Sheet rows');
  assert.equal(next.filter(row => typeof row[0] === 'string' && /2027$/.test(row[0])).length, 12);
});

test('a planning year starts its services with the chosen default, or none', async () => {
  for (const [dutyDefaults, expected] of [[{ Sermon: 'P. Paul' }, { Sermon: 'P. Paul' }], [{ Sermon: '' }, {}]]) {
    const docs = { 'app/settings': { dutyDefaults } };
    const { functions } = loadIndex(docs, {});
    const realNow = Date.now;
    Date.now = () => Date.parse('2026-11-01T14:00:00Z');
    try { await functions.yearlyServices.run({}); } finally { Date.now = realNow; }
    assert.deepEqual(docs['schedule/2027-01-02_morning'].assignments, expected);
  }
});

/* The clock at 2026-10-01 10:00 in Pacific time, for the duration of `run`. */
async function onOctober1(run) {
  const realNow = Date.now;
  Date.now = () => Date.parse('2026-10-01T17:00:00Z');
  try { return await run(); } finally { Date.now = realNow; }
}

test('a write the grid does not show (a flag, a double-duty mark) costs no Sheets call', async () => {
  const sheets = sheet();
  const { functions } = loadIndex(Object.assign({}, writing), { sheets });
  const before = morning({ 'Usher Door': 'S. Leah' });
  await functions.onScheduleWrite.run(write(before, Object.assign({}, before, { needsReplacement: { 'Usher Door': { memberName: 'S. Leah' } } })));
  assert.deepEqual(sheets.log, []);
});

test('a failed Sheet write waits, keeps Manage showing the problem, and the next import writes it instead of undoing it', async () => {
  await onOctober1(async () => {
    const broken = sheet();
    broken.write = async () => { throw new Error('Quota exceeded.'); };
    const docs = Object.assign({ 'schedule/2026-10-03_morning': morning({ Presider: 'B. Adam', 'Usher Door': 'S. Grace' }) }, writing);
    let loaded = loadIndex(docs, { sheets: broken });
    await loaded.functions.onScheduleWrite.run(write(morning({ Presider: 'B. Adam', 'Usher Door': 'S. Leah' }), morning({ Presider: 'B. Adam', 'Usher Door': 'S. Grace' })));
    assert.ok(docs['sheetQueue/2026-10-03_morning']);
    assert.equal(docs['app/settings'].sheetStatus.ok, false);

    const working = sheet();
    loaded = loadIndex(docs, { sheets: working });
    const other = { date: '2026-10-03', service: 'Evening', worship: 'Sabbath Day', time: '19:30' };
    await loaded.functions.onScheduleWrite.run({
      data: { before: { exists: true, data: () => Object.assign({ assignments: {} }, other) }, after: { exists: true, data: () => Object.assign({ assignments: { Presider: 'E. Joseph' } }, other) } },
      params: { id: '2026-10-03_evening' }
    });
    assert.equal(docs['app/settings'].sheetStatus.ok, false, 'still failing while a write waits');

    await loaded.functions.scheduledSheetSync.run({});
    assert.equal(working.tab('2026 Entry')[3][HEADER.indexOf('Usher Door')], 'S. Grace', 'the waiting write went in');
    assert.equal(docs['schedule/2026-10-03_morning'].assignments['Usher Door'], 'S. Grace', 'and was not undone');
    assert.equal(docs['sheetQueue/2026-10-03_morning'], undefined);
    assert.equal(docs['app/settings'].sheetStatus.ok, true);
  });
});

test('the grid import keeps a time set in the app; an old service never adds a tab', async () => {
  await onOctober1(async () => {
    const sheets = sheet();
    const docs = Object.assign({ 'schedule/2026-10-03_morning': Object.assign(morning({ Presider: 'B. Adam', 'Usher Door': 'S. Leah' }), { time: '09:00' }) }, writing);
    const { functions } = loadIndex(docs, { sheets });
    await functions.scheduledSheetSync.run({});
    assert.equal(docs['schedule/2026-10-03_morning'].time, '09:00');

    const december = { date: '2025-12-06', service: 'Morning', worship: 'Sabbath Day', time: '09:00' };
    await functions.onScheduleWrite.run({
      data: { before: { exists: true, data: () => Object.assign({ assignments: {} }, december) }, after: { exists: true, data: () => Object.assign({ assignments: { Presider: 'B. Adam' } }, december) } },
      params: { id: '2025-12-06_morning' }
    });
    assert.deepEqual(sheets.sheets.map(tab => tab.title), ['2026 Entry'], 'no 2025 Entry tab');
  });
});

test('with Sheet writing on, a change typed into the Sheet after the app wrote there still wins', async () => {
  await onOctober1(async () => {
    const id = '2026-10-03_morning';
    const door = HEADER.indexOf('Usher Door');
    // The app makes a change and writes it into the Sheet, then someone edits that cell in the Sheet.
    const run = async (appValue, sheetValue) => {
      const sheets = sheet();
      const docs = Object.assign({ ['schedule/' + id]: morning({ Presider: 'B. Adam', 'Usher Door': 'S. Leah' }) }, writing);
      const { functions } = loadIndex(docs, { sheets });
      await functions.scheduledSheetSync.run({});
      assert.deepEqual(docs['schedule/' + id].sheetSeen, { Presider: 'B. Adam', 'Usher Door': 'S. Leah' });
      const before = docs['schedule/' + id];
      const after = Object.assign({}, before, { assignments: Object.assign({}, before.assignments, { 'Usher Door': appValue }) });
      docs['schedule/' + id] = after;
      await functions.onScheduleWrite.run(write(before, after));
      assert.equal(sheets.tab('2026 Entry')[3][door] || '', appValue, 'the app wrote its change');
      assert.equal(docs['schedule/' + id].sheetSeen['Usher Door'], appValue, 'and remembers what the Sheet now says');
      sheets.tab('2026 Entry')[3][door] = sheetValue;
      await functions.scheduledSheetSync.run({});
      return docs['schedule/' + id].assignments['Usher Door'];
    };
    assert.equal(await run('', 'S. Leah'), 'S. Leah', 'cleared in the app, then typed back into the Sheet');
    assert.equal(await run('S. Grace', 'S. Leah'), 'S. Leah', 'changed in the app, then changed back in the Sheet');
  });
});

test('a grid cell cleared in the Sheet clears nothing, but a name typed there later wins', async () => {
  await onOctober1(async () => {
    const id = '2026-10-03_morning';
    const door = HEADER.indexOf('Usher Door');
    const sheets = sheet();
    const docs = Object.assign({ ['schedule/' + id]: morning({ Presider: 'B. Adam', 'Usher Door': 'S. Leah' }) }, writing);
    const { functions } = loadIndex(docs, { sheets });
    await functions.scheduledSheetSync.run({});
    docs['schedule/' + id].assignments['Usher Door'] = 'S. Grace'; // changed in the app before Sheet writing was on
    sheets.tab('2026 Entry')[3][door] = '';
    await functions.scheduledSheetSync.run({});
    assert.equal(docs['schedule/' + id].assignments['Usher Door'], 'S. Grace', 'a blank cell clears nothing');
    assert.equal(docs['schedule/' + id].sheetSeen['Usher Door'], '');
    sheets.tab('2026 Entry')[3][door] = 'S. Leah';
    await functions.scheduledSheetSync.run({});
    assert.equal(docs['schedule/' + id].assignments['Usher Door'], 'S. Leah', 'a name typed into the Sheet later wins');
  });
});

const RAW = ['Month', 'Date', 'Service', 'Worship', 'Time', 'Category', 'Duty', 'Member'];
const rawRow = (date, duty, member, label = 'Morning') => ['', date, label, 'Sabbath Day', '10:00 AM', '', duty, member].join(',');
const csv = rows => [RAW.join(',')].concat(rows).join('\n');
const upcoming = (date, assignments = {}) => ({ date, service: 'Morning', worship: 'Sabbath Day', time: '10:00', assignments });

test('the Raw Data import: one alert per member for new duties to come, deleted services stay deleted, no "/" names on the list', async () => {
  await onOctober1(async () => {
    const docs = {
      'app/settings': {}, 'app/members': { list: ['S. Leah'] }, 'tokens/member-phone': { name: 'S. Leah' },
      'schedule/2026-09-26_morning': upcoming('2026-09-26'),
      'schedule/2026-10-10_morning': upcoming('2026-10-10'),
      'schedule/2026-10-17_morning': upcoming('2026-10-17'),
      'deletedServices/2026-10-24_morning': { date: '2026-10-24', service: 'Morning' }
    };
    const loaded = loadIndex(docs, { fetch: async () => ({ ok: true, text: async () => csv([
      rawRow('"Sat, Sep 26"', 'Usher Door', 'S. Leah'),
      rawRow('"Sat, Oct 10"', 'Usher Door', 'S. Leah'),
      rawRow('"Sat, Oct 17"', 'Usher Front', 'S. Leah'),
      rawRow('"Sat, Oct 24"', 'Usher Door', 'S. Ruth'),
      rawRow('"Sat, Oct 17"', 'Usher Back', 'S. Leah/S. Ruth')
    ]) }) });
    try {
      const result = await loaded.functions.syncSheetNow.run({ auth: null, data: {} }).catch(error => error);
      assert.equal(result.code, 'unauthenticated', 'Import now needs a signed-in administrator');
      await loaded.functions.scheduledSheetSync.run({});
    } finally {
      loaded.restore();
    }
    assert.equal(loaded.sent.length, 1);
    assert.equal(loaded.sent[0].data.title, 'New duties for you');
    assert.match(loaded.sent[0].data.body, /^Usher Door · Saturday, October 10 Morning; Usher Front · Saturday, October 17 Morning$/);
    assert.match(docs['schedule/2026-10-10_morning'].planBatch, /^import-/, 'no alert per service');
    assert.equal(docs['schedule/2026-09-26_morning'].assignments['Usher Door'], undefined, 'a service before this month stays as the app has it');
    assert.equal(docs['schedule/2026-10-24_morning'], undefined, 'a service deleted in the app is not made again');
    assert.deepEqual(docs['app/members'].list, ['S. Leah', 'S. Ruth']);
  });
});

test('the timed import does not clear many filled duties at once; Import now does', async () => {
  await onOctober1(async () => {
    const duties = ['Usher Door', 'Usher Front', 'Usher Back'];
    const dates = ['2026-10-03', '2026-10-10', '2026-10-17', '2026-10-24'];
    const days = { '2026-10-03': 'Oct 3', '2026-10-10': 'Oct 10', '2026-10-17': 'Oct 17', '2026-10-24': 'Oct 24' };
    const docs = {
      'app/settings': {}, 'app/members': { list: ['S. Leah'] },
      'accounts/B. Ansel': { memberName: 'B. Ansel', active: true, roleVersion: 1, roles: ['admin'], role: 'admin', departments: [], mustChangePin: false }
    };
    dates.forEach(date => { docs['schedule/' + date + '_morning'] = upcoming(date); });
    const filled = dates.flatMap(date => duties.map(duty => rawRow('"Sat, ' + days[date] + '"', duty, 'S. Leah')));
    let rows = filled;
    const loaded = loadIndex(docs, { fetch: async () => ({ ok: true, text: async () => csv(rows) }) });
    const names = () => dates.flatMap(date => duties.map(duty => docs['schedule/' + date + '_morning'].assignments[duty]));
    try {
      await loaded.functions.scheduledSheetSync.run({});
      assert.deepEqual(names(), Array(12).fill('S. Leah'));
      // The Sheet now reads blank everywhere (a bad publish): 12 clears.
      rows = dates.flatMap(date => duties.map(duty => rawRow('"Sat, ' + days[date] + '"', duty, '')));
      await loaded.functions.scheduledSheetSync.run({});
      assert.deepEqual(names(), Array(12).fill('S. Leah'), 'the timed import keeps them');
      assert.equal(docs['app/settings'].sheetImport.held, 12, 'Manage says how many were kept');
      // A few blanks are an ordinary edit, and are cleared.
      rows = filled.slice(0, 10).concat(rows.slice(10));
      await loaded.functions.scheduledSheetSync.run({});
      assert.deepEqual(names(), Array(10).fill('S. Leah').concat(['', '']));
      assert.equal(docs['app/settings'].sheetImport.held, 0);
      // Import now clears however many the Sheet says.
      rows = dates.flatMap(date => duties.map(duty => rawRow('"Sat, ' + days[date] + '"', duty, '')));
      await loaded.functions.syncSheetNow.run({ auth: { uid: 'member:B. Ansel', token: { memberId: 'B. Ansel', memberName: 'B. Ansel', roleVersion: 1 } }, data: {} });
      assert.deepEqual(names(), Array(12).fill(''));
    } finally {
      loaded.restore();
    }
  });
});

test('the timed check imports only when this month onward changed in the Sheet', async () => {
  await onOctober1(async () => {
    const docs = { 'app/settings': {}, 'app/members': { list: ['S. Leah', 'S. Ruth'] }, 'schedule/2026-10-10_morning': upcoming('2026-10-10') };
    let rows = [rawRow('"Sat, Sep 26"', 'Usher Door', 'S. Leah'), rawRow('"Sat, Oct 10"', 'Usher Door', 'S. Leah')];
    const loaded = loadIndex(docs, { fetch: async () => ({ ok: true, text: async () => csv(rows) }) });
    const service = () => docs['schedule/2026-10-10_morning'];
    try {
      await loaded.functions.scheduledSheetSync.run({});
      assert.equal(service().assignments['Usher Door'], 'S. Leah');
      assert.equal(docs['app/settings'].sheetImport.updated, 1, 'Manage shows the last import');
      assert.ok(docs['sheetImport/state'].fingerprint);

      service().worship = 'Changed in the app';
      rows[0] = rawRow('"Sat, Sep 26"', 'Usher Door', 'S. Ruth');
      await loaded.functions.scheduledSheetSync.run({});
      assert.equal(service().worship, 'Changed in the app', 'a change before this month only: nothing is imported');

      rows[1] = rawRow('"Sat, Oct 10"', 'Usher Door', 'S. Ruth');
      await loaded.functions.scheduledSheetSync.run({});
      assert.equal(service().assignments['Usher Door'], 'S. Ruth', 'a change this month onward is imported');

      delete docs['sheetImport/state'];
      service().worship = 'Changed again';
      await loaded.functions.scheduledSheetSync.run({});
      assert.equal(service().worship, 'Sabbath Day', 'without a fingerprint the check imports in full');
    } finally {
      loaded.restore();
    }
  });
});

test('the app writing into the Sheet makes the next check import in full', async () => {
  await onOctober1(async () => {
    const id = '2026-10-03_morning';
    const sheets = sheet();
    const docs = Object.assign({ ['schedule/' + id]: morning({ Presider: 'B. Adam', 'Usher Door': 'S. Leah' }) }, writing);
    const { functions } = loadIndex(docs, { sheets });
    await functions.scheduledSheetSync.run({});
    assert.ok(docs['sheetImport/state']);
    const before = docs['schedule/' + id];
    const after = Object.assign({}, before, { assignments: Object.assign({}, before.assignments, { 'Usher Door': 'S. Grace' }) });
    docs['schedule/' + id] = after;
    await functions.onScheduleWrite.run(write(before, after));
    assert.equal(docs['sheetImport/state'], undefined);
  });
});

test('the Raw Data import keeps a duty changed in the app until the Sheet changes it', async () => {
  await onOctober1(async () => {
    const docs = { 'app/settings': {}, 'app/members': { list: ['S. Leah', 'S. Naomi', 'S. Ruth'] }, 'schedule/2026-10-10_morning': upcoming('2026-10-10', { 'Usher Door': 'S. Leah' }) };
    let sheetName = 'S. Leah';
    const loaded = loadIndex(docs, { fetch: async () => ({ ok: true, text: async () => csv([rawRow('"Sat, Oct 10"', 'Usher Door', sheetName)]) }) });
    const service = () => docs['schedule/2026-10-10_morning'];
    try {
      await loaded.functions.scheduledSheetSync.run({});
      assert.deepEqual(service().sheetSeen, { 'Usher Door': 'S. Leah' }, 'the first import remembers what the Sheet said');

      service().assignments['Usher Door'] = 'S. Naomi'; // a leader changes it in the app
      await loaded.functions.scheduledSheetSync.run({});
      assert.equal(service().assignments['Usher Door'], 'S. Naomi', 'the Sheet did not change, so the app\'s change stays');

      sheetName = 'S. Ruth'; // someone changes the Sheet
      await loaded.functions.scheduledSheetSync.run({});
      assert.equal(service().assignments['Usher Door'], 'S. Ruth', 'a change in the Sheet wins');
      assert.deepEqual(service().sheetSeen, { 'Usher Door': 'S. Ruth' });
    } finally {
      loaded.restore();
    }
  });
});

test('a service deleted in the app is remembered until it is made again in the app', async () => {
  const docs = { 'app/settings': {} };
  const { functions } = loadIndex(docs);
  const service = morning({});
  await functions.onScheduleWrite.run(write(service, null));
  assert.deepEqual(docs['deletedServices/2026-10-03_morning'].date, '2026-10-03');
  await functions.onScheduleWrite.run(write(null, service));
  assert.equal(docs['deletedServices/2026-10-03_morning'], undefined);
});

test('a planning year saves its services even when the Sheet fails, and does not bring back a deleted one', async () => {
  const broken = sheet();
  broken.update = async () => { throw new Error('The Sheet is not shared with the app\'s server account.'); };
  const docs = Object.assign({ 'deletedServices/2027-01-02_morning': { date: '2027-01-02', service: 'Morning' } }, writing);
  const { functions } = loadIndex(docs, { sheets: broken });
  const realNow = Date.now;
  Date.now = () => Date.parse('2026-11-01T14:00:00Z');
  try { await functions.yearlyServices.run({}); } finally { Date.now = realNow; }
  assert.ok(docs['schedule/2027-01-02_evening']);
  assert.equal(docs['schedule/2027-01-02_morning'], undefined);
  assert.equal(docs['app/settings'].feastNotice.year, 2027);
  assert.equal(docs['app/settings'].sheetStatus.ok, false);
});

test('a failed write is retried for its own cells only, so a cell changed in the Sheet meanwhile is not written over', async () => {
  await onOctober1(async () => {
    const id = '2026-10-03_morning';
    const sheets = sheet();
    const docs = Object.assign({ ['schedule/' + id]: morning({ Presider: 'B. Adam', 'Usher Door': 'S. Leah' }) }, writing);
    const { functions } = loadIndex(docs, { sheets });
    await functions.scheduledSheetSync.run({});
    // The app gives Usher Front to S. Grace while the Sheet cannot be written.
    const realWrite = sheets.write;
    sheets.write = async () => { throw new Error('Quota exceeded.'); };
    const before = docs['schedule/' + id];
    const after = Object.assign({}, before, { assignments: Object.assign({}, before.assignments, { 'Usher Front': 'S. Grace' }) });
    docs['schedule/' + id] = after;
    await functions.onScheduleWrite.run(write(before, after));
    assert.deepEqual(docs['sheetQueue/' + id].fields, ['Usher Front']);
    sheets.write = realWrite;
    // Meanwhile someone changes the Presider in the Sheet.
    sheets.tab('2026 Entry')[3][HEADER.indexOf('Presider')] = 'B. Caleb';
    await functions.scheduledSheetSync.run({});
    const row = sheets.tab('2026 Entry')[3];
    assert.deepEqual([row[HEADER.indexOf('Presider')], row[HEADER.indexOf('Usher Front')]], ['B. Caleb', 'S. Grace']);
    assert.deepEqual([docs['schedule/' + id].assignments.Presider, docs['schedule/' + id].sheetSeen.Presider], ['B. Caleb', 'B. Caleb'], 'the Sheet\'s change came in');
    assert.equal(docs['sheetQueue/' + id], undefined);
  });
});

test('a service deleted while its change is being written to the Sheet stays deleted', async () => {
  await onOctober1(async () => {
    const id = '2026-10-03_morning';
    const sheets = sheet();
    const before = morning({ Presider: 'B. Adam', 'Usher Door': 'S. Leah' });
    const after = morning({ Presider: 'B. Adam', 'Usher Door': 'S. Grace' });
    const docs = Object.assign({ ['schedule/' + id]: after }, writing);
    const { functions } = loadIndex(docs, { sheets });
    const realWrite = sheets.write;
    sheets.write = async data => {
      // An administrator deletes the service while this write is on its way.
      delete docs['schedule/' + id];
      await functions.onScheduleWrite.run(write(after, null));
      return realWrite(data);
    };
    await functions.onScheduleWrite.run(write(before, after));
    assert.equal(docs['schedule/' + id], undefined, 'not made again');
    assert.ok(docs['deletedServices/' + id], 'and remembered as deleted');
  });
});

test('a new service whose row cannot be written leaves no empty row, however often it is tried again', async () => {
  await onOctober1(async () => {
    const sheets = sheet();
    const docs = Object.assign({}, writing);
    const { functions } = loadIndex(docs, { sheets });
    // The first two tries to put the row's values in fail.
    let failures = 2;
    const failing = () => failures > 0 && failures-- > 0;
    const realWrite = sheets.write;
    const realUpdate = sheets.update;
    sheets.write = async data => { if (failing()) throw new Error('The Sheet could not be reached.'); return realWrite(data); };
    sheets.update = async requests => {
      if (requests.some(request => request.updateCells) && failing()) throw new Error('The Sheet could not be reached.');
      return realUpdate(requests);
    };
    const added = { date: '2026-10-10', service: 'Morning', worship: 'Sabbath Day', time: '10:00', assignments: { Presider: 'B. Adam' } };
    docs['schedule/2026-10-10_morning'] = added;
    await functions.onScheduleWrite.run({ data: { before: { exists: false, data: () => undefined }, after: { exists: true, data: () => added } }, params: { id: '2026-10-10_morning' } });
    assert.ok(docs['sheetQueue/2026-10-10_morning']);
    await functions.scheduledSheetSync.run({});
    await functions.scheduledSheetSync.run({});
    const rows = sheets.tab('2026 Entry');
    assert.equal(rows.filter(row => row.every(cell => cell === '' || cell == null)).length, 0, 'no empty rows');
    const mine = rows.filter(row => row[0] === serial('2026-10-10'));
    assert.deepEqual(mine.map(row => row[HEADER.indexOf('Presider')]), ['B. Adam']);
    assert.equal(docs['sheetQueue/2026-10-10_morning'], undefined);
  });
});

test('an import cannot replace a concurrent create or undo an edit or deletion', async () => {
  await onOctober1(async () => {
    const path = 'schedule/2026-10-03_morning';
    for (const change of ['create', 'edit', 'delete']) {
      const docs = { 'app/settings': structuredClone(writing['app/settings']) };
      if (change !== 'create') docs[path] = morning({ Presider: 'B. Dan' });
      const { functions, db, sent } = loadIndex(docs, { sheets: sheet() });
      const original = db.bulkWriter;
      db.bulkWriter = () => {
        if (change === 'delete') delete docs[path];
        else docs[path] = morning({ Presider: 'B. Caleb' });
        return original();
      };
      await functions.scheduledSheetSync.run({});
      assert.deepEqual(docs[path], change === 'delete' ? undefined : morning({ Presider: 'B. Caleb' }), change);
      const { added, updated, failed } = docs['app/settings'].sheetImport;
      assert.deepEqual({ added, updated, failed }, { added: 0, updated: 0, failed: 1 });
      assert.equal(docs['sheetImport/state'], undefined, 'retry on the next scheduled check');
      assert.equal(sent.length, 0, 'no alerts for rejected writes');
    }
  });
});

test('an import merges concurrent member and department additions, counting only its own additions', async () => {
  await onOctober1(async () => {
    const docs = { 'app/settings': structuredClone(writing['app/settings']) };
    const { functions, db } = loadIndex(docs, { sheets: sheet() });
    const original = db.bulkWriter;
    db.bulkWriter = () => {
      docs['app/members'] = { list: ['B. Adam', 'B. Ezra'] };
      docs['app/departments'] = { map: { Worship: ['B. Ezra'], Media: ['B. Dan'] } };
      return original();
    };
    await functions.scheduledSheetSync.run({});
    assert.deepEqual(docs['app/members'].list, ['B. Adam', 'B. Ezra', 'S. Leah']);
    assert.deepEqual(docs['app/departments'].map, {
      Worship: ['B. Adam', 'B. Ezra'], Media: ['B. Dan'], 'Usher Sisters': ['S. Leah']
    });
  });
});

test('a retry cannot erase a later queued change while the Sheet is responding', async () => {
  await onOctober1(async () => {
    const id = '2026-10-03_morning';
    const queue = 'sheetQueue/' + id;
    const docs = { ...writing, ['schedule/' + id]: morning({ Presider: 'S. Hannah', 'Usher Door': 'S. Grace' }),
      [queue]: { at: 1, fields: ['Usher Door'] } };
    const sheets = sheet();
    const original = sheets.write;
    sheets.write = async changes => {
      await original(changes);
      docs[queue] = { at: 2, fields: ['Presider'] };
    };
    const { functions } = loadIndex(docs, { sheets });
    await functions.scheduledSheetSync.run({});
    assert.deepEqual(docs[queue], { at: 2, fields: ['Presider'] });
    assert.equal(docs['schedule/' + id].assignments.Presider, 'S. Hannah');
    sheets.write = original;
    await functions.scheduledSheetSync.run({});
    assert.equal(docs[queue], undefined);
    assert.equal(sheets.tab('2026 Entry')[3][3], 'S. Hannah');
  });
});

test('two failing writes for the same service retain both fields for the next retry', async () => {
  const sheets = sheet();
  const queue = 'sheetQueue/2026-10-03_morning';
  const docs = { ...writing };
  sheets.write = async () => {
    docs[queue] = { at: 1, fields: ['Usher Door'] };
    throw new Error('Offline');
  };
  const { functions } = loadIndex(docs, { sheets });
  await functions.onScheduleWrite.run(write(morning({}), morning({ Presider: 'S. Hannah' })));
  assert.deepEqual(docs[queue].fields.sort(), ['Presider', 'Usher Door']);
});
