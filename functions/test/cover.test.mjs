/* Asks to cover (cover.js): a leader asks a member, or the best few in
   turn; accepting hands the duty over through resolveDutyAttention (so the
   request is approved and the schedule changes the way an approval changes
   it); declining or not answering moves on to the next, or tells the leader;
   only the member asked answers, and only a leader asks or stops. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createWorkflowHandlers } = require('../workflows.js');
const { createCoverHandlers, askIdFor, expiryFor } = require('../cover.js');
const { memoryDb } = require('./memory-db.js');

const NOW = Date.parse('2026-10-01T17:00:00Z');
const HOUR = 3600 * 1000;
const SISTERS = ['Usher Door', 'Usher Front', 'Usher Back'];
const sister = (name, extra = {}) => Object.assign({
  uid: 'uid-' + name, memberUid: 'uid-' + name, departmentId: 'Usher Sisters', department: 'Usher Sisters', role: 'member',
  memberName: name, status: 'active', schedulable: true, eligibleDuties: SISTERS, availability: { recurring: {}, exceptions: {} }
}, extra);
const as = name => ({ uid: 'uid-' + name, token: { uid: 'uid-' + name, memberName: name, roles: ['member'] } });
const leader = { uid: 'uid-grace', token: { uid: 'uid-grace', roles: ['departmentLeader'], departments: ['Usher Sisters'], memberName: 'S. Grace' } };
const outsider = { uid: 'uid-paola', token: { uid: 'uid-paola', roles: ['departmentLeader'], departments: ['Translation'], memberName: 'S. Paola' } };
const SERVICE = 'schedule/2026-10-10_morning';
const ASK = 'coverAsks/' + askIdFor('2026-10-10_morning', 'Usher Door');
const EMPTY_ASK = 'coverAsks/' + askIdFor('2026-10-10_morning', 'Usher Back');

function setup(extra = {}) {
  const db = memoryDb(Object.assign({
    [SERVICE]: { date: '2026-10-10', service: 'Morning', time: '10:00', assignments: { 'Usher Door': 'S. Leah', 'Usher Front': 'S. Ruth', 'Usher Back': '' } },
    'departments/Usher Sisters/members/uid-S. Leah': sister('S. Leah'),
    'departments/Usher Sisters/members/uid-S. Naomi': sister('S. Naomi'),
    'departments/Usher Sisters/members/uid-S. Esther': sister('S. Esther'),
    'departments/Usher Sisters/members/uid-S. Ruth': sister('S. Ruth'),
    'accounts/S. Grace': { memberName: 'S. Grace', authUid: 'uid-grace', active: true, roleVersion: 1, roles: ['departmentLeader'], departments: ['Usher Sisters'] },
    'requests/r1': { svcId: '2026-10-10_morning', duty: 'Usher Door', name: 'S. Leah', department: 'Usher Sisters', status: 'pending', requesterUid: 'uid-S. Leah' }
  }, extra));
  let clock = NOW;
  const told = [];
  const notifier = {
    alertCoverAsk: async ask => { told.push(['ask', ask.askedName, ask.status]); },
    alertCoverOutcome: async ask => { told.push(['outcome', ask.status]); }
  };
  const logger = { info() {}, warn() {}, error() {} };
  const workflows = createWorkflowHandlers({ db, now: () => clock, logger });
  const cover = createCoverHandlers({ db, now: () => clock, logger, workflows, notifier });
  const ask = (data, auth = leader) => cover.askToCover({ auth, data: Object.assign({ departmentId: 'Usher Sisters', serviceId: '2026-10-10_morning', duty: 'Usher Door' }, data) });
  const answer = (name, decision, askPath = ASK) => cover.answerCoverAsk({ auth: as(name), data: { askId: askPath.split('/')[1], decision } });
  return { db, cover, ask, answer, told, tick: ms => { clock += ms; } };
}

const refused = (code, reason) => error => {
  assert.equal(error.code, code, error.message);
  assert.equal(error.details.reason, reason);
  return true;
};

test('asking from a request, then accepting, approves the request and hands the duty over', async () => {
  const { db, ask, answer, told } = setup();
  const asked = await ask({ requestId: 'r1', candidateUids: ['uid-S. Naomi'], mode: 'one' });
  assert.equal(asked.askedName, 'S. Naomi');
  const stored = db.store.get(ASK);
  assert.equal(stored.status, 'asking');
  assert.equal(stored.askedUid, 'uid-S. Naomi');
  assert.equal(stored.requesterName, 'S. Leah');
  assert.equal(stored.expiresAt, NOW + 24 * HOUR);
  assert.equal(db.store.get(SERVICE).assignments['Usher Door'], 'S. Leah', 'S. Leah stays on until someone accepts');

  const accepted = await answer('S. Naomi', 'accept');
  assert.equal(accepted.status, 'accepted');
  assert.equal(accepted.requestStatus, 'approved');
  const service = db.store.get(SERVICE);
  assert.equal(service.assignments['Usher Door'], 'S. Naomi');
  assert.equal(service.assignmentRevisions['Usher Door'], 1);
  const request = db.store.get('requests/r1');
  assert.equal(request.status, 'approved');
  assert.equal(request.replacementName, 'S. Naomi');
  assert.equal(request.resolvedByUid, 'uid-grace', 'approved with the asking leader\'s rights');
  const record = [...db.store.keys()].find(path => path.startsWith('departmentAssignments/'));
  assert.equal(db.store.get(record).memberName, 'S. Naomi');
  assert.equal(db.store.get(record).authorization, 'needs-attention-resolution');
  const closed = db.store.get(ASK);
  assert.equal(closed.status, 'accepted');
  assert.deepEqual(closed.tried.map(item => [item.name, item.outcome]), [['S. Naomi', 'accepted']]);
  assert.deepEqual(told, [['ask', 'S. Naomi', 'asking'], ['outcome', 'accepted']]);
  await assert.rejects(answer('S. Naomi', 'accept'), refused('failed-precondition', 'ask-closed'));
});

test('"next best": a decline asks the next; the last decline tells the leader', async () => {
  const { db, ask, answer, told } = setup();
  await ask({ requestId: 'r1', candidateUids: ['uid-S. Naomi', 'uid-S. Esther'], mode: 'next' });
  await assert.rejects(answer('S. Esther', 'accept'), refused('permission-denied', 'not-asked'), 'only the member asked now answers');
  assert.equal((await answer('S. Naomi', 'decline')).status, 'declined');
  let stored = db.store.get(ASK);
  assert.equal(stored.status, 'asking');
  assert.equal(stored.askedName, 'S. Esther');
  assert.deepEqual(stored.queue, []);
  await assert.rejects(answer('S. Naomi', 'decline'), refused('permission-denied', 'not-asked'));
  await answer('S. Esther', 'decline');
  stored = db.store.get(ASK);
  assert.equal(stored.status, 'declined');
  assert.deepEqual(stored.tried.map(item => item.outcome), ['declined', 'declined']);
  assert.equal(db.store.get('requests/r1').status, 'pending', 'the request waits for the leader again');
  assert.equal(db.store.get(SERVICE).assignments['Usher Door'], 'S. Leah');
  assert.deepEqual(told, [['ask', 'S. Naomi', 'asking'], ['ask', 'S. Esther', 'asking'], ['outcome', 'declined']]);
});

test('no answer in time: the timeout check moves on, then ends; a late answer is refused', async () => {
  const { db, cover, ask, answer, tick } = setup();
  await ask({ requestId: 'r1', candidateUids: ['uid-S. Naomi', 'uid-S. Esther'], mode: 'next' });
  tick(23 * HOUR);
  assert.equal((await cover.expireCoverAsks()).moved, 0, 'not yet');
  tick(2 * HOUR);
  assert.equal((await cover.expireCoverAsks()).moved, 1);
  assert.equal(db.store.get(ASK).askedName, 'S. Esther');
  assert.equal(db.store.get(ASK).tried[0].outcome, 'timeout');
  tick(25 * HOUR);
  // Answering after the time ran out counts as no answer.
  await assert.rejects(answer('S. Esther', 'accept'), refused('failed-precondition', 'ask-expired'));
  assert.equal(db.store.get(ASK).status, 'expired');
  assert.equal(db.store.get(SERVICE).assignments['Usher Door'], 'S. Leah');
});

test('the time to answer ends two hours before the service, and is at least an hour', () => {
  const service = { date: '2026-10-10', service: 'Morning', time: '10:00' };
  const start = Date.parse('2026-10-10T17:00:00Z');
  assert.equal(expiryFor(service, NOW), NOW + 24 * HOUR);
  assert.equal(expiryFor(service, start - 10 * HOUR), start - 2 * HOUR);
  assert.equal(expiryFor(service, start - 90 * 60 * 1000), start - 30 * 60 * 1000);
});

test('an empty duty can be asked about and accepted; a filled one cannot', async () => {
  const { db, ask, answer } = setup();
  await assert.rejects(ask({ duty: 'Usher Front', candidateUids: ['uid-S. Naomi'] }), refused('failed-precondition', 'not-open'));
  await ask({ duty: 'Usher Back', candidateUids: ['uid-S. Esther'] });
  assert.equal(db.store.get(EMPTY_ASK).expectedMemberName, '');
  await answer('S. Esther', 'accept', EMPTY_ASK);
  assert.equal(db.store.get(SERVICE).assignments['Usher Back'], 'S. Esther');
  assert.equal(db.store.get(EMPTY_ASK).status, 'accepted');
});

test('a flagged duty can be asked about; accepting clears the flag', async () => {
  const { db, ask, answer } = setup({
    [SERVICE]: { date: '2026-10-10', service: 'Morning', time: '10:00', assignments: { 'Usher Door': 'S. Leah' },
      needsReplacement: { 'Usher Door': { memberName: 'S. Leah', memberUid: 'uid-S. Leah', reason: 'unavailable' } } }
  });
  await ask({ candidateUids: ['uid-S. Naomi'] });
  await answer('S. Naomi', 'accept');
  const service = db.store.get(SERVICE);
  assert.equal(service.assignments['Usher Door'], 'S. Naomi');
  assert.equal((service.needsReplacement || {})['Usher Door'], undefined);
});

test('a duty that changed some other way closes the ask when accepted', async () => {
  const { db, ask, answer } = setup();
  await ask({ duty: 'Usher Back', candidateUids: ['uid-S. Esther'] });
  db.store.set(SERVICE, Object.assign(db.store.get(SERVICE), { assignments: { 'Usher Door': 'S. Leah', 'Usher Back': 'S. Naomi' } }));
  await assert.rejects(answer('S. Esther', 'accept', EMPTY_ASK), refused('aborted', 'changed'));
  assert.equal(db.store.get(SERVICE).assignments['Usher Back'], 'S. Naomi');
  assert.equal(db.store.get(EMPTY_ASK).status, 'closed');
  assert.equal(db.store.get(EMPTY_ASK).closedReason, 'changed');
});

test('a member who can no longer take it moves the ask on', async () => {
  const { db, ask, answer } = setup();
  await ask({ requestId: 'r1', candidateUids: ['uid-S. Naomi', 'uid-S. Esther'], mode: 'next' });
  db.store.set('departments/Usher Sisters/members/uid-S. Naomi', sister('S. Naomi', { availability: { recurring: { morning: 'unavailable' }, exceptions: {} } }));
  await assert.rejects(answer('S. Naomi', 'accept'), refused('failed-precondition', 'target-unavailable'));
  const stored = db.store.get(ASK);
  assert.equal(stored.askedName, 'S. Esther');
  assert.equal(stored.tried[0].outcome, 'could-not');
});

test('only a leader of the department asks or stops; one ask at a time; candidates must be able to take it', async () => {
  const { db, cover, ask } = setup();
  await assert.rejects(ask({ requestId: 'r1', candidateUids: ['uid-S. Naomi'] }, as('S. Naomi')), refused('permission-denied', 'cross-department'));
  await assert.rejects(ask({ requestId: 'r1', candidateUids: ['uid-S. Naomi'] }, outsider), refused('permission-denied', 'cross-department'));
  await assert.rejects(ask({ requestId: 'r1', candidateUids: ['uid-S. Naomi', 'uid-S. Esther'], mode: 'one' }), refused('invalid-argument', 'invalid-input'));
  await assert.rejects(ask({ requestId: 'r1', candidateUids: ['uid-S. Leah'] }), refused('invalid-argument', 'invalid-input'), 'not the member on it');
  await assert.rejects(ask({ requestId: 'r1', candidateUids: ['uid-S. Ruth'] }), refused('failed-precondition', 'already-serving'));
  await assert.rejects(ask({ requestId: 'r1', candidateUids: ['uid-S. Nobody'] }), refused('not-found', 'profile-missing'));
  await ask({ requestId: 'r1', candidateUids: ['uid-S. Naomi'] });
  await assert.rejects(ask({ requestId: 'r1', candidateUids: ['uid-S. Esther'] }), refused('failed-precondition', 'already-asking'));
  const askId = ASK.split('/')[1];
  await assert.rejects(cover.cancelCoverAsk({ auth: outsider, data: { askId } }), refused('permission-denied', 'cross-department'));
  await assert.rejects(cover.cancelCoverAsk({ auth: as('S. Naomi'), data: { askId } }), refused('permission-denied', 'cross-department'));
  assert.equal((await cover.cancelCoverAsk({ auth: leader, data: { askId } })).status, 'canceled');
  assert.equal(db.store.get(ASK).status, 'canceled');
  // Stopped, a new ask may start.
  await ask({ requestId: 'r1', candidateUids: ['uid-S. Esther'] });
  assert.equal(db.store.get(ASK).askedName, 'S. Esther');
});

test('a closed request or a leader who lost the department ends the ask', async () => {
  const { db, ask, answer } = setup();
  await ask({ requestId: 'r1', candidateUids: ['uid-S. Naomi'] });
  db.store.set('accounts/S. Grace', Object.assign(db.store.get('accounts/S. Grace'), { departments: ['Translation'] }));
  await assert.rejects(answer('S. Naomi', 'accept'), refused('permission-denied', 'cross-department'));
  assert.equal(db.store.get(ASK).status, 'closed');
  assert.equal(db.store.get(ASK).closedReason, 'leader-changed');
  assert.equal(db.store.get(SERVICE).assignments['Usher Door'], 'S. Leah');
});

test('pushes: the member asked hears; the leader hears how it ended', async () => {
  const { createNotifier } = require('../notify.js');
  const db = memoryDb({
    'tokens/naomi-phone': { name: 'S. Naomi' },
    'tokens/grace-phone': { name: 'S. Grace' },
    'accounts/S. Grace': { memberName: 'S. Grace', authUid: 'uid-grace', active: true }
  });
  const sent = [];
  const messaging = { async sendEachForMulticast(message) { sent.push(message); return { responses: message.tokens.map(() => ({ success: true })) }; } };
  const notifier = createNotifier({ db, messaging, logger: { error() {}, warn() {}, info() {} }, now: () => NOW });
  const ask = { status: 'asking', askedName: 'S. Naomi', createdByName: 'S. Grace', createdByUid: 'uid-grace', duty: 'Usher Door',
    date: '2026-10-10', service: 'Morning', mode: 'next', expiresAt: NOW + 24 * HOUR, tried: [] };
  await notifier.alertCoverAsk(ask);
  assert.deepEqual(sent[0].tokens, ['naomi-phone']);
  assert.equal(sent[0].data.title, 'Can you cover a duty?');
  assert.match(sent[0].data.body, /^S\. Grace asks if you can take Usher Door · Saturday, October 10 Morning/);
  await notifier.alertCoverOutcome(Object.assign({}, ask, { status: 'accepted', tried: [{ name: 'S. Naomi', outcome: 'accepted' }] }));
  assert.deepEqual(sent[1].tokens, ['grace-phone']);
  assert.equal(sent[1].data.title, 'S. Naomi will cover');
  await notifier.alertCoverOutcome(Object.assign({}, ask, { status: 'declined', tried: [{ name: 'S. Naomi' }, { name: 'S. Esther' }] }));
  assert.equal(sent[2].data.title, 'No one could cover');
  await notifier.alertCoverOutcome(Object.assign({}, ask, { status: 'expired', mode: 'one', tried: [{ name: 'S. Naomi', outcome: 'timeout' }] }));
  assert.equal(sent[3].data.title, 'S. Naomi cannot cover');
  assert.match(sent[3].data.body, /did not answer in time/);
});
