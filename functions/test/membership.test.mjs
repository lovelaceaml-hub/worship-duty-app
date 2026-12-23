/* Adding members by search and invite link (membership.js): the search
   offers members in use, including never-signed-in names from the member
   list, and reads the accounts once for a run of searches; an invite link is
   used once, never by someone already in the department; departments must
   be real ones. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createMembershipHandlers } = require('../membership.js');
const { memoryDb } = require('./memory-db.js');
const { verifyPin } = require('../member-auth.js');

const account = (name, extra = {}) => Object.assign({ memberName: name, active: true, roleVersion: 1, mustChangePin: false }, extra);
function signedIn(name, extra = {}) {
  const data = account(name, extra);
  return { uid: 'member:' + name, token: Object.assign({ memberId: name, memberName: name, roleVersion: 1 }, extra.token || {}),
    currentAccount: Object.assign({ id: name }, data) };
}
const grace = signedIn('S. Grace', { token: { roles: ['departmentLeader'], departments: ['Usher Sisters'] } });
const refused = (code, reason) => error => {
  assert.equal(error.code, code, error.message);
  assert.equal(error.details.reason, reason);
  return true;
};

function setup(extra = {}) {
  const db = memoryDb(Object.assign({
    'app/members': { list: ['S. Grace', 'S. Leah', 'S. Leanne', 'Briseis'] },
    'accounts/S. Grace': account('S. Grace'),
    'accounts/S. Leah': account('S. Leah'),
    'accounts/S. Lea': account('S. Lea', { active: false, renamedTo: 'S. Leah' }),
    'accounts/S. Naomi': account('S. Naomi')
  }, extra));
  let reads = 0;
  const counted = Object.assign({}, db, {
    collection: name => {
      const collection = db.collection(name);
      if (name !== 'accounts') return collection;
      const wrapped = Object.assign({}, collection, { get: () => { reads += 1; return collection.get(); } });
      wrapped.select = () => wrapped;
      return wrapped;
    }
  });
  let clock = 1000;
  const handlers = createMembershipHandlers({ db: counted, now: () => clock, randomBytes: size => Buffer.alloc(size, 7) });
  return { db, handlers, reads: () => reads, tick: ms => { clock += ms; } };
}

test('the search offers members in use and never-signed-in names, and reads the accounts once for a run of searches', async () => {
  const { handlers, reads, tick } = setup();
  const search = query => handlers.searchDepartmentCandidates({ auth: grace, data: { departmentId: 'Usher Sisters', query } });
  const found = await search('Lea');
  assert.deepEqual(found.members.map(row => [row.memberName, row.memberUid]),
    [['S. Leah', 'member:S. Leah'], ['S. Leanne', 'member:S. Leanne']], 'not the renamed S. Lea');
  await search('Bridg');
  assert.equal(reads(), 1);
  tick(61 * 1000);
  await search('Naomi');
  assert.equal(reads(), 2, 'read again after a minute');
  await assert.rejects(handlers.searchDepartmentCandidates({ auth: grace, data: { departmentId: 'Choir', query: 'Lea' } }), refused('invalid-argument', 'invalid-input'));
});

test('someone already in the department does not use up an invite link', async () => {
  const { db, handlers } = setup({
    'departments/Usher Sisters/members/member:S. Leah': { memberUid: 'member:S. Leah', departmentId: 'Usher Sisters', memberName: 'S. Leah', status: 'inactive' }
  });
  const { token } = await handlers.createDepartmentInvitation({ auth: grace, data: { departmentId: 'Usher Sisters' } });
  const leah = signedIn('S. Leah');
  const already = await handlers.acceptDepartmentInvitation({ auth: leah, data: { token } });
  assert.deepEqual([already.alreadyMember, already.inactive], [true, true]);
  const naomi = signedIn('S. Naomi');
  const joined = await handlers.acceptDepartmentInvitation({ auth: naomi, data: { token } });
  assert.equal(joined.alreadyMember, false);
  assert.equal(db.store.get('departments/Usher Sisters/members/member:S. Naomi').revision, 1);
  const leanne = signedIn('S. Leanne');
  db.store.set('accounts/S. Leanne', account('S. Leanne'));
  await assert.rejects(handlers.acceptDepartmentInvitation({ auth: leanne, data: { token } }), refused('already-exists', 'invite-used'));
  await assert.rejects(handlers.createDepartmentInvitation({ auth: grace, data: { departmentId: 'Lobby' } }), refused('permission-denied', 'cross-department'));
});

test('a department leader can create one ordinary member and matching roster profile', async () => {
  const { db, handlers } = setup();
  const create = (name, departmentId = 'Usher Sisters', auth = grace) =>
    handlers.createDepartmentMember({ auth, data: { departmentId, memberName: name } });
  const search = query => handlers.searchDepartmentCandidates({ auth: grace, data: { departmentId: 'Usher Sisters', query } });
  assert.equal((await search('S. leah')).hasExactMatch, true);
  assert.equal((await search('Lea')).hasExactMatch, false);
  await assert.rejects(create('S. Hazel', 'Lobby'), refused('permission-denied', 'cross-department'));
  await assert.rejects(create('S. Hazel', 'Usher Sisters', signedIn('S. Leah')), refused('permission-denied', 'cross-department'));
  await assert.rejects(create('s. LEAH'), refused('already-exists', 'member-name-exists'));
  await assert.rejects(create('S. Lea'), refused('already-exists', 'member-name-exists'));
  db.store.set('app/nameMap', { map: { 'B. Ansel L': 'B. Ansel' } });
  await assert.rejects(create('B. Ansel'), refused('already-exists', 'member-name-exists'));
  db.store.set('app/leaderConfig', { admin: ['B. Head'], departmentLeaders: { 'Usher Sisters': ['S. Reserved'] } });
  await assert.rejects(create('B. Head'), refused('permission-denied', 'member-name-reserved'));
  await assert.rejects(create('S. Reserved'), refused('permission-denied', 'member-name-reserved'));
  const attempts = await Promise.allSettled([create(' S.  Hazel '), create('s. hazel')]);
  assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 1);
  const duplicate = attempts.find(result => result.status === 'rejected').reason;
  refused('already-exists', 'member-name-exists')(duplicate);
  const { profile, temporaryPin } = attempts.find(result => result.status === 'fulfilled').value;
  assert.equal(profile.memberName.toLowerCase(), 's. hazel');
  assert.equal(profile.schedulable, false);
  assert.deepEqual(db.store.get('departments/Usher Sisters/members/' + profile.memberUid), profile);
  assert.ok(db.store.get('app/members').list.includes(profile.memberName));
  const createdAccount = db.store.get('accounts/' + profile.memberName);
  assert.deepEqual([createdAccount.role, createdAccount.roles, createdAccount.departments, createdAccount.mustChangePin], ['member', [], [], true]);
  assert.match(temporaryPin, /^\d{6}$/);
  assert.equal(await verifyPin(temporaryPin, createdAccount.pinHash), true);
  assert.equal((await search('S. Hazel')).hasExactMatch, true);
  db.store.set('accounts/S. Grace', account('S. Grace', { roleVersion: 2 }));
  await assert.rejects(create('S. Violet'), refused('permission-denied', 'session-ended'));
  assert.equal(db.store.has('accounts/S. Violet'), false);
});
