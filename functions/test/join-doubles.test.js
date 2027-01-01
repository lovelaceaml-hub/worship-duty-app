'use strict';

/* The one-time join of members who are on the list twice (join-doubles.js).
   Every name is made up. */
const assert = require('node:assert/strict');
const test = require('node:test');
const { memoryDb } = require('./memory-db.js');
const { renameMember } = require('../rename-member.js');
const { createJoinDoubles } = require('../join-doubles.js');

// The same name with one letter too many.
const EXTRA = 'B. Caleb'.replace('l', 'll');
const LIST = ['B. Caleb', EXTRA, 'Hannah', 'S. Hannah', 'Ruth', 'S. Ruth', 'S. Ruth)', 'D'];
const docs = () => ({
  'app/members': { list: LIST.slice() },
  'app/nameMap': { map: {} },
  'app/settings': { features: { sheetSync: true } },
  'app/departments': { map: { 'Usher Sisters': LIST.slice() } },
  'accounts/S. Hannah': { memberName: 'S. Hannah', pinHash: 'own', pinSetupRequired: false, active: true },
  'departments/Usher Sisters/members/member:Hannah': { memberUid: 'member:Hannah', memberName: 'Hannah', status: 'inactive', eligibleDuties: ['Usher Door'] },
  'departments/Usher Sisters/members/member:S. Hannah': { memberUid: 'member:S. Hannah', memberName: 'S. Hannah', status: 'active', eligibleDuties: ['Usher Back'] },
  'schedule/a': { date: '2026-10-03', assignments: { 'Usher Door': 'Hannah', 'Usher #1': 'B. Caleb' } },
  'schedule/b': { date: '2026-10-10', assignments: { 'Usher Door': 'S. Hannah', 'Usher Back': 'Ruth' } }
});
const auth = signedIn => ({
  revokeRefreshTokens: async () => {},
  getUser: async uid => {
    if (!signedIn.includes(uid)) throw Object.assign(new Error('none'), { code: 'auth/user-not-found' });
    return { metadata: { lastSignInTime: 'yes' } };
  }
});
function setup({ signedIn = [], data = docs() } = {}) {
  const db = memoryDb(data, { live: true });
  let clock = 1000;
  const runner = stage => createJoinDoubles({
    db, auth: auth(signedIn), renameMember, departments: ['Usher Sisters'], stage, expected: { untitled: 2, letter: 1 },
    newAccount: async name => ({ memberName: name, pinSetupRequired: true, active: true }), now: () => clock
  }).run();
  return { data, runner, later: ms => { clock += ms; } };
}
const without = (data, ...keys) => Object.fromEntries(Object.entries(data).filter(([key]) => !keys.includes(key)));

test('the check finds the pairs, changes no member data and reports no name', async () => {
  const { data, runner } = setup();
  const before = JSON.parse(JSON.stringify(data));
  await runner('check');
  assert.deepEqual(data['joinDoubles/state'].pairs, [
    { kind: 'letter', from: EXTRA, to: 'B. Caleb' },
    { kind: 'untitled', from: 'Hannah', to: 'S. Hannah' },
    { kind: 'untitled', from: 'Ruth', to: 'S. Ruth' }
  ]);
  const report = data['app/settings'].joinReport;
  assert.equal(report.asExpected, true);
  assert.deepEqual([report.found, report.totals.clear, report.totals.oldSignedIn, report.totals.keptSignedIn], [3, 3, 0, 1]);
  assert.deepEqual(report.totals.unclear, {});
  LIST.filter(name => name.length > 1).forEach(name => assert.ok(!JSON.stringify(report).includes(name)));
  delete data['app/settings'].joinReport;
  assert.deepEqual(without(data, 'joinDoubles/state'), before);
});

test('each run joins one pair, with a copy first, and the report goes an hour later', async () => {
  const { data, runner, later } = setup();
  await runner('join');
  assert.equal(data['joinDoubles/state'], undefined);
  await runner('check');
  await runner('join');
  assert.ok(!data['app/members'].list.includes(EXTRA));
  assert.ok(data['app/members'].list.includes('Hannah'));
  await runner('join');
  const copy = Object.entries(data).filter(([path]) => path.startsWith('joinDoubles/copy-2/records/')).map(([, value]) => value);
  const copied = path => copy.find(item => item.path === path).data;
  assert.equal(copied('schedule/a').assignments['Usher Door'], 'Hannah');
  assert.equal(copied('accounts/S. Hannah').pinHash, 'own');
  assert.deepEqual(copied('departments/Usher Sisters/members/member:Hannah').eligibleDuties, ['Usher Door']);
  assert.ok(copied('app/members').list.includes('Hannah'));
  assert.equal(data['joinDoubles/copy-2'].records, copy.length);
  await runner('join');
  assert.deepEqual(data['app/members'].list, ['B. Caleb', 'D', 'S. Hannah', 'S. Ruth', 'S. Ruth)']);
  assert.equal(data['schedule/a'].assignments['Usher Door'], 'S. Hannah');
  assert.equal(data['accounts/S. Hannah'].pinHash, 'own');
  assert.deepEqual(data['departments/Usher Sisters/members/member:S. Hannah'].eligibleDuties.sort(), ['Usher Back', 'Usher Door']);
  assert.deepEqual([data['app/settings'].joinReport.done, data['app/settings'].joinReport.stopped], [3, false]);
  later(61 * 60 * 1000);
  await runner('join');
  assert.deepEqual(data['app/settings'], { features: { sheetSync: true } });
});

/* Runs the check and then every join, after `change` altered the records. */
async function stopped(change, signedIn = []) {
  const data = docs();
  change(data);
  const run = setup({ data, signedIn });
  await run.runner('check');
  for (let step = 0; step < 4; step += 1) await run.runner('join');
  assert.ok(data['app/members'].list.includes('Hannah'));
  assert.equal(data['app/settings'].joinReport.stopped, true);
  return data['joinDoubles/state'].stopped;
}
const PROFILE = 'departments/Usher Sisters/members/member:Hannah';

test('a pair that is unclear is not joined', async () => {
  assert.equal(await stopped(() => {}, ['member:Hannah']), 'accounts');
  assert.equal(await stopped(data => { data['accounts/Hannah'] = { memberName: 'Hannah', pinHash: 'old' }; }), 'accounts');
  assert.equal(await stopped(data => { data['accounts/Hannah'] = { memberName: 'Hannah', pinSetupRequired: true, trustedDevices: { a: {} } }; }), 'accounts');
  assert.equal(await stopped(data => { data['tokens/t'] = { name: 'Hannah' }; }), 'accounts');
  assert.equal(await stopped(data => { data['accounts/other'] = { memberName: 'Hannah' }; }), 'accounts');
  assert.equal(await stopped(data => { data['schedule/b'].assignments['Usher Front'] = 'Hannah'; }), 'together');
  assert.equal(await stopped(data => { data[PROFILE].availability = { dates: { '2027-01-09': 'unavailable' } }; }), 'availability');
  assert.equal(await stopped(data => { data['coverAsks/c'] = { askedUid: 'member:Hannah' }; }), 'asks');
  assert.equal(await stopped(data => { data['coverAsks/c'] = { queue: [{ uid: 'member:Hannah' }] }; }), 'asks');
  assert.equal(await stopped(data => {
    data['notifyPrefs/a'] = { name: 'Hannah' };
    data['notifyPrefs/b'] = { name: 'S. Hannah' };
  }), 'choices');
});

test('an old name that alone has signed in keeps its PIN on the full name', async () => {
  const data = docs();
  delete data['accounts/S. Hannah'];
  data['accounts/Hannah'] = { memberName: 'Hannah', pinHash: 'old', pinSetupRequired: false, active: true };
  const run = setup({ data });
  await run.runner('check');
  await run.runner('join');
  await run.runner('join');
  assert.equal(data['accounts/S. Hannah'].pinHash, 'old');
  assert.equal(data['accounts/Hannah'].active, false);
});

test('a request known only by the old sign-in is copied before it changes', async () => {
  const data = docs();
  data['requests/r'] = { requesterUid: 'member:Hannah', name: 'Someone' };
  const run = setup({ data });
  await run.runner('check');
  await run.runner('join');
  await run.runner('join');
  assert.equal(data['requests/r'].requesterUid, 'member:S. Hannah');
  assert.ok(Object.values(data).some(item => item.path === 'requests/r' && item.data.requesterUid === 'member:Hannah'));
});

test('a join waits for the Sheet, and stops when the pair changed since the check', async () => {
  const waiting = setup();
  await waiting.runner('check');
  waiting.data['sheetQueue/a'] = { at: 1 };
  await waiting.runner('join');
  assert.deepEqual(waiting.data['app/members'].list, LIST);
  assert.equal(waiting.data['joinDoubles/state'].stopped, false);
  delete waiting.data['sheetQueue/a'];
  waiting.data['schedule/a'].assignments['Usher #2'] = EXTRA;
  await waiting.runner('join');
  assert.equal(waiting.data['joinDoubles/state'].stopped, 'pair changed');
});

test('another number of pairs, or a run that broke off, joins nothing', async () => {
  const data = docs();
  data['app/members'].list.push('New', 'S. New');
  const more = setup({ data });
  await more.runner('check');
  await more.runner('join');
  assert.equal(more.data['app/settings'].joinReport.asExpected, false);
  assert.ok(more.data['app/members'].list.includes('Hannah'));
  const broken = setup();
  await broken.runner('check');
  broken.data['joinDoubles/state'].running = true;
  await broken.runner('join');
  assert.equal(broken.data['joinDoubles/state'].stopped, 'unfinished');
  assert.deepEqual(broken.data['app/members'].list, LIST);
});
