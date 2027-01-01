'use strict';

/* The one-time join of members who are on the list twice (join-doubles.js).
   Every name is made up. */
const assert = require('node:assert/strict');
const test = require('node:test');
const { memoryDb } = require('./memory-db.js');
const { renameMember } = require('../rename-member.js');
const { createJoinDoubles } = require('../join-doubles.js');

const LIST = ['B. Gideon', 'B. Giddeon', 'Hannah', 'S. Hannah', 'Ruth', 'S. Ruth', 'S. Ruth)', 'D'];
const docs = () => ({
  'app/members': { list: LIST.slice() },
  'app/nameMap': { map: {} },
  'app/settings': { features: { sheetSync: true } },
  'app/departments': { map: { Usher Sisters: LIST.slice() } },
  'accounts/S. Hannah': { memberName: 'S. Hannah', pinHash: 'own', pinSetupRequired: false, active: true },
  'departments/Usher Sisters/members/member:Hannah': { memberUid: 'member:Hannah', memberName: 'Hannah', status: 'inactive', eligibleDuties: ['Usher Door'] },
  'departments/Usher Sisters/members/member:S. Hannah': { memberUid: 'member:S. Hannah', memberName: 'S. Hannah', status: 'active', eligibleDuties: ['Usher Back'] },
  'schedule/a': { date: '2026-10-03', assignments: { 'Usher Door': 'Hannah', 'Usher #1': 'B. Gideon' } },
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
    { kind: 'letter', from: 'B. Giddeon', to: 'B. Gideon' },
    { kind: 'untitled', from: 'Hannah', to: 'S. Hannah' },
    { kind: 'untitled', from: 'Ruth', to: 'S. Ruth' }
  ]);
  const report = data['app/settings'].joinReport;
  assert.equal(report.asExpected, true);
  assert.deepEqual(report.pairs.map(pair => pair.clear), [true, true, true]);
  assert.deepEqual([report.pairs[1].from.signedIn, report.pairs[1].to.signedIn, report.pairs[1].from.duties], [false, true, 1]);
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
  assert.ok(!data['app/members'].list.includes('B. Giddeon'));
  assert.ok(data['app/members'].list.includes('Hannah'));
  await runner('join');
  const copy = data['joinDoubles/copy-2'];
  assert.equal(copy.services[0].data.assignments['Usher Door'], 'Hannah');
  assert.deepEqual([copy.accounts.length, copy.profiles.length], [1, 2]);
  assert.ok(copy.app.find(item => item.path === 'app/members').data.list.includes('Hannah'));
  await runner('join');
  assert.deepEqual(data['app/members'].list, ['B. Gideon', 'D', 'S. Hannah', 'S. Ruth', 'S. Ruth)']);
  assert.equal(data['schedule/a'].assignments['Usher Door'], 'S. Hannah');
  assert.equal(data['accounts/S. Hannah'].pinHash, 'own');
  assert.deepEqual(data['departments/Usher Sisters/members/member:S. Hannah'].eligibleDuties.sort(), ['Usher Back', 'Usher Door']);
  assert.deepEqual([data['app/settings'].joinReport.done, data['app/settings'].joinReport.stopped], [3, false]);
  later(61 * 60 * 1000);
  await runner('join');
  assert.deepEqual(data['app/settings'], { features: { sheetSync: true } });
});

test('a pair is not joined when both have signed in or both serve in one service', async () => {
  const both = setup({ signedIn: ['member:B. Gideon', 'member:B. Giddeon'] });
  await both.runner('check');
  await both.runner('join');
  await both.runner('join');
  assert.equal(both.data['app/settings'].joinReport.stopped, 'unclear');
  assert.deepEqual(both.data['app/members'].list, LIST);
  const data = docs();
  data['schedule/b'].assignments['Usher Front'] = 'Hannah';
  const together = setup({ data });
  await together.runner('check');
  await together.runner('join');
  await together.runner('join');
  assert.equal(together.data['app/settings'].joinReport.stopped, 'unclear');
  assert.ok(together.data['app/members'].list.includes('Hannah'));
});

test('another number of pairs, or a run that broke off, joins nothing', async () => {
  const data = docs();
  data['app/members'].list.push('Martha', 'S. Martha');
  const more = setup({ data });
  await more.runner('check');
  await more.runner('join');
  assert.equal(more.data['app/settings'].joinReport.asExpected, false);
  assert.ok(more.data['app/members'].list.includes('Hannah'));
  const broken = setup();
  await broken.runner('check');
  broken.data['joinDoubles/state'].running = true;
  await broken.runner('join');
  assert.equal(broken.data['app/settings'].joinReport.stopped, 'unfinished');
  assert.deepEqual(broken.data['app/members'].list, LIST);
});
