/* Swaps with a named teammate (swaps.js, workflows.js approveSwap,
   notify.js): who can be asked, what a leader's approval writes (the same
   schedule and assignment writes as a replacement, so the Sheet write-back
   follows), the steps a swap must pass first, and who hears at each step.
   Made-up members only. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createWorkflowHandlers } = require('../workflows.js');
const { createSwapHandlers, swapOptions } = require('../swaps.js');
const { memoryDb } = require('./memory-db.js');
const { loadIndex } = require('./load-index.js');
const { fakeSheets } = require('./fake-sheets.js');
const grid = require('../entry-grid.js');

const NOW = Date.parse('2026-10-01T17:00:00Z');
const SISTERS = ['Usher Door', 'Usher Front', 'Usher Back'];
const sister = (name, extra = {}) => Object.assign({
  uid: 'uid-' + name, memberUid: 'uid-' + name, departmentId: 'Usher Sisters', department: 'Usher Sisters', role: 'member',
  memberName: name, status: 'active', schedulable: true, eligibleDuties: SISTERS, availability: { recurring: {}, exceptions: {} }
}, extra);
const leader = { uid: 'uid-grace', token: { uid: 'uid-grace', roles: ['departmentLeader'], departments: ['Usher Sisters'], memberUid: 'uid-grace', memberName: 'S. Grace' } };
const member = name => ({ uid: 'uid-' + name, token: { uid: 'uid-' + name, roles: ['member'], memberName: name } });
const SAT = '2026-10-03_morning';
const NEXT = '2026-10-10_morning';

/* S. Leah has Usher Door on the 3rd; S. Naomi has Usher Front on the 3rd and
   Usher Door on the 10th; S. Esther is not available on the 3rd. */
function church(extra = {}) {
  return Object.assign({
    ['schedule/' + SAT]: { date: '2026-10-03', service: 'Morning', worship: 'Sabbath Day', time: '10:00',
      assignments: { 'Usher Door': 'S. Leah', 'Usher Front': 'S. Naomi', Presider: 'B. Adam' } },
    ['schedule/' + NEXT]: { date: '2026-10-10', service: 'Morning', worship: 'Sabbath Day', time: '10:00',
      assignments: { 'Usher Door': 'S. Naomi', 'Usher Front': 'S. Ruth' } },
    'departments/Usher Sisters/members/uid-S. Leah': sister('S. Leah'),
    'departments/Usher Sisters/members/uid-S. Naomi': sister('S. Naomi'),
    'departments/Usher Sisters/members/uid-S. Ruth': sister('S. Ruth'),
    'departments/Usher Sisters/members/uid-S. Esther': sister('S. Esther', { availability: { recurring: {}, exceptions: { '2026-10-03': { morning: 'unavailable' } } } })
  }, extra);
}

const swap = (fields = {}) => Object.assign({
  id: 's1', type: 'swap', name: 'S. Leah', memberId: 'S. Leah', requesterUid: 'uid-S. Leah', svcId: SAT, date: '2026-10-03',
  service: 'Morning', worship: 'Sabbath Day', duty: 'Usher Door', department: 'Usher Sisters', note: '', status: 'accepted', createdAt: 1,
  partnerName: 'S. Ruth', partnerUid: 'uid-S. Ruth', returnSvcId: '', returnDate: '', returnService: '', returnDuty: ''
}, fields);

function setup(docs) {
  const db = memoryDb(docs);
  const workflows = createWorkflowHandlers({ db, now: () => NOW, logger: { info() {}, warn() {}, error() {} } });
  const decide = (decision, id = 's1', auth = leader) => workflows.resolveDutyAttention({ auth, data: {
    departmentId: 'Usher Sisters', serviceId: SAT, duty: 'Usher Door', requestId: id, decision
  } });
  return { db, decide, swaps: createSwapHandlers({ db, now: () => NOW }) };
}

const refused = (code, reason) => error => {
  assert.equal(error.code, code, error.message);
  assert.equal(error.details.reason, reason);
  return true;
};

test('teammates who can take the duty, with their duties the member could take in return', async () => {
  const { swaps } = setup(church());
  const result = await swaps.listSwapPartners({ auth: member('S. Leah'), data: { serviceId: SAT, duty: 'Usher Door' } });
  const byName = Object.fromEntries(result.partners.map(item => [item.memberName, item]));
  // S. Esther is away; S. Ruth is free on the 3rd; S. Naomi already ushers
  // on the 3rd, so only an exchange with her Usher Front there works (a
  // second usher duty would be a double duty), or with her duty on the 10th
  // (no, she would still hold Usher Front on the 3rd).
  assert.deepEqual(Object.keys(byName).sort(), ['S. Naomi', 'S. Ruth']);
  assert.equal(byName['S. Ruth'].oneWay, true);
  assert.deepEqual(byName['S. Ruth'].returns.map(item => item.serviceId + ' ' + item.duty), [NEXT + ' Usher Front']);
  assert.equal(byName['S. Naomi'].oneWay, false);
  assert.deepEqual(byName['S. Naomi'].returns.map(item => item.serviceId + ' ' + item.duty), [SAT + ' Usher Front']);
  assert.deepEqual(Object.keys(byName['S. Ruth']).sort(), ['memberName', 'memberUid', 'oneWay', 'returns'], 'only names, uids and duties');
});

test('only the member who holds the duty, in a service still to come, may list teammates', async () => {
  const { swaps } = setup(church());
  await assert.rejects(swaps.listSwapPartners({ auth: member('S. Ruth'), data: { serviceId: SAT, duty: 'Usher Door' } }), refused('failed-precondition', 'not-holder'));
  await assert.rejects(swaps.listSwapPartners({ auth: member('S. Joanna'), data: { serviceId: SAT, duty: 'Usher Door' } }), refused('not-found', 'profile-missing'));
  await assert.rejects(swaps.listSwapPartners({ auth: member('S. Leah'), data: { serviceId: '2026-09-26_morning', duty: 'Usher Door' } }), refused('not-found', 'service-missing'));
  await assert.rejects(swaps.listSwapPartners({ auth: member('S. Leah'), data: { serviceId: SAT, duty: 'Usher Door', extra: 1 } }), refused('invalid-argument', 'invalid-input'));
  const started = setup(church({ ['schedule/' + SAT]: { date: '2026-09-26', service: 'Morning', time: '10:00', assignments: { 'Usher Door': 'S. Leah' } } }));
  await assert.rejects(started.swaps.listSwapPartners({ auth: member('S. Leah'), data: { serviceId: SAT, duty: 'Usher Door' } }), refused('failed-precondition', 'service-started'));
});

test('swapOptions leaves out inactive, unschedulable and ineligible teammates', () => {
  const service = { id: SAT, data: { date: '2026-10-03', service: 'Morning', assignments: { 'Usher Door': 'S. Leah' } } };
  const profiles = [sister('S. Ruth', { status: 'inactive' }), sister('S. Joy', { schedulable: false }), sister('S. Mary', { eligibleDuties: ['Usher Back'] }), sister('S. Faith')];
  const result = swapOptions({ departmentId: 'Usher Sisters', requester: sister('S. Leah'), service, duty: 'Usher Door', profiles, services: [service], at: NOW });
  assert.deepEqual(result.map(item => item.memberName), ['S. Faith']);
});

test('a one-way swap: the leader approves and the teammate has the duty, with its assignment record', async () => {
  const { db, decide } = setup(church({ 'requests/s1': swap() }));
  const result = await decide('approved');
  assert.equal(result.requestStatus, 'approved');
  assert.equal(db.store.get('schedule/' + SAT).assignments['Usher Door'], 'S. Ruth');
  assert.equal(db.store.get('schedule/' + SAT).assignmentRevisions['Usher Door'], 1);
  const stored = db.store.get('requests/s1');
  assert.deepEqual([stored.status, stored.replacementName, stored.returnAssignmentId, stored.resolvedByName], ['approved', 'S. Ruth', null, 'S. Grace']);
  assert.equal(db.store.get('departmentAssignments/' + stored.assignmentId).memberUid, 'uid-S. Ruth');
});

test('an exchange across two services gives each the other\'s duty', async () => {
  const { db, decide } = setup(church({ 'requests/s1': swap({ partnerName: 'S. Naomi', partnerUid: 'uid-S. Naomi', returnSvcId: NEXT, returnDate: '2026-10-10', returnService: 'Morning', returnDuty: 'Usher Door' }) }));
  // S. Naomi would hold Usher Front and Usher Door on the 3rd: a double duty.
  await assert.rejects(decide('approved'), refused('failed-precondition', 'already-serving'));
  db.store.get('schedule/' + SAT).assignments['Usher Front'] = 'S. Ruth';
  await decide('approved');
  assert.equal(db.store.get('schedule/' + SAT).assignments['Usher Door'], 'S. Naomi');
  assert.equal(db.store.get('schedule/' + NEXT).assignments['Usher Door'], 'S. Leah');
  const stored = db.store.get('requests/s1');
  assert.equal(db.store.get('departmentAssignments/' + stored.returnAssignmentId).memberUid, 'uid-S. Leah');
});

test('an exchange in one service is one schedule write with both duties', async () => {
  const { db, decide } = setup(church({ 'requests/s1': swap({ partnerName: 'S. Naomi', partnerUid: 'uid-S. Naomi', returnSvcId: SAT, returnDate: '2026-10-03', returnService: 'Morning', returnDuty: 'Usher Front' }) }));
  await decide('approved');
  const after = db.store.get('schedule/' + SAT);
  assert.deepEqual([after.assignments['Usher Door'], after.assignments['Usher Front']], ['S. Naomi', 'S. Leah']);
  assert.deepEqual(after.assignmentRevisions, { 'Usher Door': 1, 'Usher Front': 1 });
});

test('a swap the teammate has not accepted cannot be approved; it can be declined at either step', async () => {
  const { db, decide } = setup(church({ 'requests/s1': swap({ status: 'pending' }), 'requests/s2': swap({ id: 's2' }) }));
  await assert.rejects(decide('approved'), refused('failed-precondition', 'swap-not-accepted'));
  assert.equal((await decide('declined')).requestStatus, 'declined');
  assert.equal((await decide('declined', 's2')).requestStatus, 'declined');
  assert.equal(db.store.get('schedule/' + SAT).assignments['Usher Door'], 'S. Leah');
  for (const status of ['partner-declined', 'withdrawn', 'approved']) {
    db.store.set('requests/s1', swap({ status }));
    await assert.rejects(decide('approved'), refused('failed-precondition', 'request-closed'));
  }
});

test('the approval checks both sides again: holders, availability, the leader, and no replacement of their own', async () => {
  let { db, decide } = setup(church({ 'requests/s1': swap() }));
  db.store.get('schedule/' + SAT).assignments['Usher Door'] = 'S. Ruth';
  await assert.rejects(decide('approved'), refused('failed-precondition', 'not-holder'));

  ({ decide } = setup(church({ 'requests/s1': swap({ partnerName: 'S. Esther', partnerUid: 'uid-S. Esther' }) })));
  await assert.rejects(decide('approved'), refused('failed-precondition', 'target-unavailable'));

  ({ decide } = setup(church({ 'requests/s1': swap({ partnerName: 'S. Ruth', returnSvcId: NEXT, returnDate: '2026-10-10', returnService: 'Morning', returnDuty: 'Usher Door' }) })));
  await assert.rejects(decide('approved'), refused('failed-precondition', 'not-holder'), 'S. Ruth does not hold Usher Door on the 10th');

  ({ decide } = setup(church({ 'requests/s1': swap({ partnerName: 'S. Naomi' }) })));
  await assert.rejects(decide('approved'), refused('failed-precondition', 'request-mismatch'), 'the name must be the uid\'s');

  ({ db, decide } = setup(church({ 'requests/s1': swap() })));
  await assert.rejects(decide('approved', 's1', member('S. Ruth')), refused('permission-denied', 'cross-department'));
  const workflows = createWorkflowHandlers({ db, now: () => NOW, logger: console });
  await assert.rejects(workflows.resolveDutyAttention({ auth: leader, data: { departmentId: 'Usher Sisters', serviceId: SAT, duty: 'Usher Door', requestId: 's1', decision: 'approved', replacementMemberUid: 'uid-S. Naomi' } }),
    refused('invalid-argument', 'invalid-input'));
  assert.equal(db.store.get('schedule/' + SAT).assignments['Usher Door'], 'S. Leah');
});

test('the approved swap reaches the Sheet through the usual schedule write-back', async () => {
  const { db, decide } = setup(church({ 'requests/s1': swap() }));
  const before = structuredClone(db.store.get('schedule/' + SAT));
  await decide('approved');
  const after = structuredClone(db.store.get('schedule/' + SAT));
  const header = ['Date', 'Service', 'Worship', 'Presider', 'Sermon', 'Choir Song', 'Usher Door', 'Usher Front'];
  const sheets = fakeSheets({ '2026 Entry': [['Duty schedule'], header, ['OCTOBER 2026'], [grid.isoToSerial('2026-10-03'), 'Morning', 'Sabbath Day', 'B. Adam', '', '', 'S. Leah', 'S. Naomi']] });
  const { functions } = loadIndex({ 'app/settings': { sheetId: 'sheet-1', features: { sheetWrite: true } } }, { sheets });
  await functions.onScheduleWrite.run({ data: { before: { exists: true, data: () => before }, after: { exists: true, data: () => after } }, params: { id: SAT } });
  assert.equal(sheets.tab('2026 Entry')[3][6], 'S. Ruth');
});

/* ---- who hears ---- */

const tokens = {
  'tokens/leah-phone': { name: 'S. Leah' }, 'tokens/ruth-phone': { name: 'S. Ruth' },
  'tokens/grace-phone': { name: 'S. Grace' }, 'tokens/joseph-phone': { name: 'E. Joseph' }
};
const people = {
  'accounts/S. Leah': { memberName: 'S. Leah', active: true, roleVersion: 1 },
  'accounts/S. Ruth': { memberName: 'S. Ruth', active: true, roleVersion: 1 },
  'app/settings': { schedulerName: 'E. Joseph' },
  'app/leaderConfig': { departmentLeaders: { 'Usher Sisters': ['S. Grace'] } },
  'schedule/2030-10-05_morning': { date: '2030-10-05', time: '10:00', service: 'Morning', worship: 'Sabbath Day', assignments: { 'Usher Door': 'S. Leah' } }
};
const later = swap({ svcId: '2030-10-05_morning', date: '2030-10-05', requesterUid: 'member:S. Leah', partnerUid: 'member:S. Ruth', status: 'pending', note: 'A wedding.' });
const recipients = sent => sent.flatMap(message => message.tokens).sort();
const changed = (from, to) => ({ data: { before: { exists: true, data: () => from }, after: { exists: true, data: () => to } }, params: { id: 's1' } });

test('a new swap reaches only the teammate it names', async () => {
  const { functions, sent } = loadIndex(Object.assign({}, tokens, people));
  await functions.onRequestCreated.run({ data: { exists: true, data: () => later }, params: { id: 's1' } });
  assert.deepEqual(recipients(sent), ['ruth-phone']);
  assert.equal(sent[0].data.title, 'Swap request');
  assert.match(sent[0].data.body, /^S\. Leah asks you to take Usher Door · Saturday, October 5 Morning · "A wedding\."/);
});

test('a swap from someone who does not hold the duty, or in another member\'s name, sends nothing', async () => {
  for (const data of [Object.assign({}, later, { requesterUid: 'member:S. Ruth' }), Object.assign({}, later, { duty: 'Usher Front' }), Object.assign({}, later, { partnerName: 'S. Naomi' })]) {
    const { functions, sent } = loadIndex(Object.assign({}, tokens, people));
    await functions.onRequestCreated.run({ data: { exists: true, data: () => data }, params: { id: 's1' } });
    assert.deepEqual(sent, []);
  }
});

test('each later step tells the people it concerns', async () => {
  const steps = [
    ['pending', 'accepted', ['grace-phone', 'joseph-phone', 'leah-phone'], ['Your swap was accepted', 'Swap to approve']],
    ['pending', 'partner-declined', ['leah-phone'], ['Your swap was declined']],
    ['pending', 'withdrawn', ['ruth-phone'], ['Swap cancelled']],
    ['accepted', 'withdrawn', ['grace-phone', 'joseph-phone', 'ruth-phone'], ['Swap cancelled']],
    ['accepted', 'approved', ['leah-phone', 'ruth-phone'], ['Swap approved']],
    ['accepted', 'declined', ['leah-phone', 'ruth-phone'], ['Swap declined']],
    ['accepted', 'accepted', [], []]
  ];
  for (const [from, to, phones, titles] of steps) {
    const { functions, sent } = loadIndex(Object.assign({}, tokens, people));
    await functions.onRequestResolved.run(changed(Object.assign({}, later, { status: from }), Object.assign({}, later, { status: to })));
    assert.deepEqual(recipients(sent), phones, from + ' to ' + to);
    assert.deepEqual(Array.from(new Set(sent.map(message => message.data.title))), titles, from + ' to ' + to);
  }
});

test('a change request still goes to the leaders, not through the swap alerts', async () => {
  const { functions, sent } = loadIndex(Object.assign({}, tokens, people));
  const request = Object.assign({}, later);
  ['type', 'partnerName', 'partnerUid', 'returnSvcId', 'returnDate', 'returnService', 'returnDuty'].forEach(key => delete request[key]);
  await functions.onRequestCreated.run({ data: { exists: true, data: () => request }, params: { id: 'r1' } });
  assert.equal(sent[0].data.title, 'Change request');
});
