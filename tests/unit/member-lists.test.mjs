import test from 'node:test';
import assert from 'node:assert/strict';
import { fb, call, write } from '../../app/firebase.js';
import { session, forgetMemberState } from '../../app/store.js';
import { memberList, personalUid } from '../../app/services/member-lists.js';

function harness(t) {
  const listeners = [];
  let records, complete;
  const saved = { ...fb };
  t.after(() => { Object.assign(fb, saved); Object.assign(session, { member: null, user: null, status: 'signedOut' }); });
  Object.assign(fb, {
    db: {}, collection: (_, path) => ({ path }), where: (field, op, value) => ({ field, op, value }),
    query: (ref, filter) => ({ ...ref, ...filter }),
    onSnapshot(query, next, fail) {
      const listener = { query, fail, send(...ids) { next({ docs: ids.map(id => ({ id, data: () => ({ id: 'old' }) })) }); } };
      listeners.push(listener);
      return () => { listener.stopped = true; };
    }
  });
  const watch = memberList('requests', ['requesterUid', 'partnerUid'], {
    reset() { records = []; complete = false; },
    receive(all, ready) { records = [...all.values()].map(item => item.id).sort(); complete = ready; },
    failed() {}
  });
  function signIn(fields) {
    session.status = 'verified';
    session.user = { uid: 'one' };
    session.member = { memberName: 'One', ...fields };
    watch();
  }
  return { watch, signIn, listeners, snapshot: () => ({ records, complete }) };
}

test('one admin query covers all records, including personal ones, and stops at sign-out', t => {
  const h = harness(t);
  h.signIn({ roles: ['administrator'] });
  h.watch();
  assert.equal(h.listeners.length, 1);
  h.listeners[0].send('a', 'b');
  assert.deepEqual(h.snapshot(), { records: ['a', 'b'], complete: true });
  session.status = 'signedOut';
  h.watch();
  assert.ok(h.listeners[0].stopped);
  h.listeners[0].send('late');
  assert.deepEqual(h.snapshot(), { records: [], complete: false });
});

test('department chunks and personal queries merge once, handle failure and ignore late callbacks', t => {
  const h = harness(t);
  const departments = Array.from({ length: 11 }, (_, i) => 'Dept ' + i);
  h.signIn({ roles: ['leader'], departments: [...departments, '', null, departments[0]] });
  const [group, last, own, partner] = h.listeners;
  assert.deepEqual(group.query.value, departments.slice(0, 10));
  assert.deepEqual(last.query.value, departments.slice(10));
  assert.deepEqual([own.query.field, partner.query.field], ['requesterUid', 'partnerUid']);
  group.send('one', 'two');
  last.send('three');
  own.send('two');
  assert.equal(h.snapshot().complete, false);
  partner.send('three');
  assert.deepEqual(h.snapshot(), { records: ['one', 'three', 'two'], complete: true });
  group.fail(new Error('subscription ended'));
  assert.deepEqual(h.snapshot(), { records: ['three', 'two'], complete: false });
  h.watch();
  assert.equal(h.listeners.length, 8);
  last.send('stale');
  assert.deepEqual(h.snapshot(), { records: [], complete: false });
});

test('View as follows the displayed role without reading the underlying personal inbox', t => {
  const h = harness(t);
  h.signIn({ viewOnly: true, memberName: 'Two', roles: ['member'] });
  assert.equal(personalUid(), '');
  assert.equal(h.listeners.length, 0);
  h.signIn({ viewOnly: true, memberName: 'Three', role: 'departmentLeader', departments: ['Media'] });
  assert.deepEqual(h.listeners.map(item => item.query.value), [['Media']]);
});

test('an offline Firestore or callable save cannot replay when another member connects', async t => {
  const h = harness(t);
  h.signIn({});
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const online = Object.getOwnPropertyDescriptor(navigator, 'onLine');
  globalThis.window = new EventTarget();
  Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'window', descriptor); else delete globalThis.window;
    if (online) Object.defineProperty(navigator, 'onLine', online); else delete navigator.onLine;
  });
  const sent = [];
  fb.callable = name => async () => { sent.push(name); };
  const pending = [write(() => sent.push('direct')), call('saveDepartmentAssignments', {})];
  forgetMemberState();
  h.signIn({ memberName: 'Two' });
  Object.defineProperty(navigator, 'onLine', { value: true });
  window.dispatchEvent(new Event('online'));
  for (const task of pending) await assert.rejects(task, { code: 'cancelled' });
  await write(() => sent.push('new'));
  assert.deepEqual(sent, ['new']);
});
