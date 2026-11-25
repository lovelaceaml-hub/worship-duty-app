'use strict';

/* Fixing a member's name changes it everywhere, keeps their sign-in uid and
   PIN, and marks the services so no "New duty" alerts go out. */
const assert = require('node:assert/strict');
const test = require('node:test');
const { renameMember } = require('../rename-member.js');

function fakeDb(docs) {
  const store = new Map(Object.entries(docs));
  const docRef = path => ({
    id: path.split('/').pop(),
    ref: null,
    collection: name => collectionRef(path + '/' + name),
    get: async () => ({ exists: store.has(path), data: () => store.get(path) }),
    set: async (value, options) => { store.set(path, options && options.merge ? Object.assign({}, store.get(path), value) : value); },
    update: async value => { store.set(path, Object.assign({}, store.get(path), value)); },
    delete: async () => { store.delete(path); }
  });
  const collectionRef = path => ({
    doc: id => docRef(path + '/' + id),
    get: async () => ({
      docs: Array.from(store.keys()).filter(key => key.startsWith(path + '/') && !key.slice(path.length + 1).includes('/'))
        .map(key => { const ref = docRef(key); return { id: ref.id, ref, data: () => store.get(key) }; })
    })
  });
  return {
    store,
    collection: name => collectionRef(name),
    runTransaction: async run => {
      const writes = [];
      const result = await run({ get: ref => ref.get(), set: (...args) => writes.push(args) });
      for (const [ref, value, options] of writes) await ref.set(value, options);
      return result;
    }
  };
}

const newAccount = async name => ({ id: name, memberName: name, role: 'member', pinSetupRequired: true, mustChangePin: true, active: true });

test('a name is fixed everywhere and the member keeps their sign-in', async () => {
  const db = fakeDb({
    'app/members': { list: ['Briseis', 'S. Leah'] },
    'app/nameMap': { map: { 'Brisei': 'Briseis' } },
    'app/departments': { map: { 'Usher Sisters': ['Briseis', 'S. Leah'] } },
    'app/leaderConfig': { departmentLeaders: { 'Usher Sisters': ['Briseis'] }, admin: ['B. Adam'] },
    'accounts/Briseis': { memberName: 'Briseis', pinHash: 'her-own-pin', active: true },
    'departments/Usher Sisters/members/member:Briseis': { memberUid: 'member:Briseis', memberName: 'Briseis', status: 'active' },
    'schedule/2026-10-03_morning': { date: '2026-10-03', assignments: { 'Usher Door': 'Briseis', 'Usher Front': 'S. Leah' }, conflictOk: { Briseis: ['Usher Door'] } },
    'schedule/2026-10-03_evening': { date: '2026-10-03', assignments: { 'Usher Door': 'S. Leah' } },
    'setlists/2026-10-03_morning': { presider: 'Briseis' },
    'requests/r1': { name: 'Briseis', duty: 'Usher Door' }
  });
  const result = await renameMember(db, { from: 'Briseis', to: 'S. Briseis', newAccount, now: 5 });
  assert.deepEqual([result.services, result.songLists, result.requests, result.profiles], [1, 1, 1, 1]);
  assert.deepEqual(db.store.get('app/members').list, ['S. Briseis', 'S. Leah']);
  assert.deepEqual(db.store.get('app/nameMap').map, { 'Brisei': 'S. Briseis', Briseis: 'S. Briseis' });
  assert.deepEqual(db.store.get('app/departments').map['Usher Sisters'], ['S. Briseis', 'S. Leah']);
  assert.deepEqual(db.store.get('app/leaderConfig').departmentLeaders['Usher Sisters'], ['S. Briseis']);
  const service = db.store.get('schedule/2026-10-03_morning');
  assert.equal(service.assignments['Usher Door'], 'S. Briseis');
  assert.deepEqual(service.conflictOk, { 'S. Briseis': ['Usher Door'] });
  assert.equal(service.planBatch, 'rename-5');
  assert.equal(db.store.get('schedule/2026-10-03_evening').planBatch, undefined);
  assert.equal(db.store.get('setlists/2026-10-03_morning').presider, 'S. Briseis');
  assert.equal(db.store.get('requests/r1').name, 'S. Briseis');
  const account = db.store.get('accounts/S. Briseis');
  assert.equal(account.authUid, 'member:Briseis');
  assert.equal(account.pinHash, 'her-own-pin');
  assert.equal(account.pinSetupRequired, false);
  assert.equal(account.mustChangePin, false);
  assert.equal(db.store.get('accounts/Briseis').active, false);
  assert.equal(db.store.get('departments/Usher Sisters/members/member:Briseis').memberName, 'S. Briseis');
});

test('a name that is not on the list is refused', async () => {
  const db = fakeDb({ 'app/members': { list: ['Briseis', 'S. Leah'] } });
  await assert.rejects(renameMember(db, { from: 'Nobody', to: 'S. Nobody', newAccount }), error => error.code === 'not-found');
});

test('when the right name is already a member, the two become one', async () => {
  const db = fakeDb({
    'app/members': { list: ['Briseis', 'S. Briseis', 'S. Leah'] },
    'accounts/S. Briseis': { memberName: 'S. Briseis', authUid: 'sb-uid', pinHash: 'her-pin' },
    'accounts/Briseis': { memberName: 'Briseis', pinHash: 'other-pin' },
    'departments/Usher Sisters/members/sb-uid': { memberUid: 'sb-uid', memberName: 'S. Briseis', status: 'inactive', schedulable: true, eligibleDuties: ['Usher Door'] },
    'departments/Usher Sisters/members/member:Briseis': { memberUid: 'member:Briseis', memberName: 'Briseis', status: 'active', schedulable: true, eligibleDuties: ['Usher Back'] },
    'departments/Lobby/members/member:Briseis': { memberUid: 'member:Briseis', memberName: 'Briseis', status: 'active', schedulable: true, eligibleDuties: ['Lobby Desk #1'] },
    'schedule/2026-10-03_morning': { date: '2026-10-03', assignments: { 'Usher Back': 'Briseis' } }
  });
  const result = await renameMember(db, { from: 'Briseis', to: 'S. Briseis', newAccount, now: 7 });
  assert.equal(result.merged, true);
  assert.deepEqual(db.store.get('app/members').list, ['S. Briseis', 'S. Leah']);
  assert.equal(db.store.get('accounts/S. Briseis').pinHash, 'her-pin', 'her own account stays');
  assert.equal(db.store.get('accounts/Briseis').active, false);
  const usher = db.store.get('departments/Usher Sisters/members/sb-uid');
  assert.deepEqual([usher.status, usher.eligibleDuties], ['active', ['Usher Door', 'Usher Back']]);
  assert.equal(db.store.has('departments/Usher Sisters/members/member:Briseis'), false);
  assert.equal(db.store.get('departments/Lobby/members/sb-uid').memberName, 'S. Briseis');
  assert.equal(db.store.has('departments/Lobby/members/member:Briseis'), false);
  assert.equal(db.store.get('schedule/2026-10-03_morning').assignments['Usher Back'], 'S. Briseis');
});

test('a fix that stopped part way finishes when run again, and the member list changes last', async () => {
  const db = fakeDb({
    'app/members': { list: ['Briseis', 'S. Leah'] },
    'accounts/Briseis': { memberName: 'Briseis', pinHash: 'her-own-pin', active: true, roleVersion: 2 },
    'schedule/2026-10-03_morning': { date: '2026-10-03', assignments: { 'Usher Door': 'Briseis' } }
  });
  const schedule = db.collection('schedule');
  let failOnce = true;
  const real = db.collection;
  db.collection = name => (name === 'schedule' && failOnce
    ? Object.assign({}, schedule, { get: async () => { failOnce = false; throw new Error('deadline exceeded'); } })
    : real(name));
  await assert.rejects(renameMember(db, { from: 'Briseis', to: 'S. Briseis', newAccount, now: 5 }), /deadline/);
  assert.deepEqual(db.store.get('app/members').list, ['Briseis', 'S. Leah'], 'the list is untouched until the end');
  const partiallyRenamed = db.store.get('accounts/S. Briseis');
  assert.equal(partiallyRenamed.active, true);
  Object.assign(partiallyRenamed, {
    trustedDevices: null, mustChangePin: true, pinSetupRequired: true, pinHash: 'recovery-hash'
  });
  await renameMember(db, { from: 'Briseis', to: 'S. Briseis', newAccount, now: 6 });
  assert.deepEqual(db.store.get('app/members').list, ['S. Briseis', 'S. Leah']);
  assert.equal(db.store.get('schedule/2026-10-03_morning').assignments['Usher Door'], 'S. Briseis');
  const account = db.store.get('accounts/S. Briseis');
  assert.deepEqual([account.active, account.renamedTo, account.pinHash, account.authUid], [true, undefined, 'recovery-hash', 'member:Briseis']);
  assert.equal(account.trustedDevices, null);
  assert.equal(account.pinSetupRequired, true);
  assert.equal(db.store.get('accounts/Briseis').roleVersion, 3, 'the old name\'s sessions end once');
});

test('a fix an older version left with the list already changed can be finished', async () => {
  const db = fakeDb({
    'app/members': { list: ['S. Briseis', 'S. Leah'] },
    'app/nameMap': { map: { Briseis: 'S. Briseis' } },
    'schedule/2026-10-03_morning': { date: '2026-10-03', assignments: { 'Usher Door': 'Briseis' } }
  });
  await renameMember(db, { from: 'Briseis', to: 'S. Briseis', newAccount, now: 7 });
  assert.equal(db.store.get('schedule/2026-10-03_morning').assignments['Usher Door'], 'S. Briseis');
  await assert.rejects(renameMember(db, { from: 'Nobody', to: 'S. Briseis', newAccount }), error => error.code === 'not-found');
});

test('a merge gives the kept account its roles and the old uid\'s requests and flags; sessions end; devices follow', async () => {
  const revoked = [];
  const auth = { async revokeRefreshTokens(uid) { revoked.push(uid); } };
  const leaderAccount = async name => ({ id: name, memberName: name, role: 'departmentLeader', roles: ['departmentLeader'], departments: ['Usher Sisters'], globalLeaderManager: false, pinHash: 'default-hash', active: true });
  const db = fakeDb({
    'app/members': { list: ['Briseis', 'S. Briseis'] },
    'app/leaderConfig': { departmentLeaders: { 'Usher Sisters': ['Briseis'] } },
    'accounts/S. Briseis': { memberName: 'S. Briseis', authUid: 'sb-uid', pinHash: 'her-pin', roles: [], departments: [], role: 'member', roleVersion: 4 },
    'accounts/Briseis': { memberName: 'Briseis', pinHash: 'other-pin', roleVersion: 1 },
    'schedule/2026-10-03_morning': { date: '2026-10-03', assignments: { 'Usher Back': 'Briseis' },
      needsReplacement: { 'Usher Back': { memberName: 'Briseis', memberUid: 'member:Briseis', reason: 'unavailable' } } },
    'requests/r1': { name: 'Briseis', requesterUid: 'member:Briseis', duty: 'Usher Back' },
    'tokens/phone': { name: 'Briseis' }
  });
  const result = await renameMember(db, { from: 'Briseis', to: 'S. Briseis', newAccount: leaderAccount, auth, now: 9 });
  assert.equal(result.devices, 1);
  const kept = db.store.get('accounts/S. Briseis');
  assert.deepEqual([kept.roles, kept.departments, kept.roleVersion, kept.pinHash], [['departmentLeader'], ['Usher Sisters'], 5, 'her-pin']);
  assert.deepEqual(revoked.sort(), ['member:Briseis', 'sb-uid']);
  assert.equal(db.store.get('requests/r1').requesterUid, 'sb-uid');
  assert.deepEqual(db.store.get('schedule/2026-10-03_morning').needsReplacement['Usher Back'],
    { memberName: 'S. Briseis', memberUid: 'sb-uid', reason: 'unavailable' });
  assert.equal(db.store.get('tokens/phone').name, 'S. Briseis');
});

test('a reset before the account transfer is carried to the renamed account', async () => {
  const db = fakeDb({
    'app/members': { list: ['Briseis'] },
    'accounts/Briseis': { pinHash: 'personal-hash', active: true, roleVersion: 2, mustChangePin: false }
  });
  const runTransaction = db.runTransaction;
  db.runTransaction = async run => {
    Object.assign(db.store.get('accounts/Briseis'), {
      pinHash: null, pinSetupRequired: true, mustChangePin: true, roleVersion: 3
    });
    return runTransaction(run);
  };
  await renameMember(db, { from: 'Briseis', to: 'S. Briseis', newAccount });
  const account = db.store.get('accounts/S. Briseis');
  assert.equal(account.pinHash, null);
  assert.equal(account.pinSetupRequired, true);
  assert.equal(account.mustChangePin, true);
  assert.equal(db.store.get('accounts/Briseis').active, false);
});
