'use strict';

const retiredFixtures = require('./synthetic-retired-pins');

/* Signing in, PINs and roles, through index.js on the in-memory Firestore:
   a removed leader or song editor stays removed and never leads the
   departments they only belong to; the lockout counts every attempt; a reset
   lifts the lockout, ends the member's sessions and is recorded; only an
   administrator resets a privileged member's PIN; the shared starting PINs
   cannot be chosen. */
const assert = require('node:assert/strict');
const test = require('node:test');
const { hashPin } = require('../member-auth.js');
const { loadIndex } = require('./load-index.js');

const SETUP_PIN = '738619';
process.env.MEMBER_SETUP_PIN = SETUP_PIN;
const PINS = {};
const pinHash = async pin => (PINS[pin] = PINS[pin] || await hashPin(pin));

/* M. Clio leads Usher Sisters in the leader settings and also serves in
   Lobby. B. Ansel is the administrator, E. Silvan a leader manager. */
async function church(extra = {}) {
  return Object.assign({
    'app/members': { list: ['B. Ansel', 'E. Silvan', 'M. Clio', 'S. Leah', 'D. Delphine', 'D. Crispin'] },
    'app/departments': { map: { Lobby: ['M. Clio', 'S. Leah'], 'Usher Sisters': ['M. Clio', 'S. Leah'] } },
    'app/leaderConfig': {
      admin: ['B. Ansel'], globalLeaderManager: ['B. Ansel', 'E. Silvan'],
      departmentLeaders: { Worship: ['E. Silvan'], 'Usher Sisters': ['M. Clio'], 'Usher Brothers': ['D. Crispin'] },
      songEditors: ['B. Ansel', 'D. Delphine']
    },
    'accounts/B. Ansel': {
      id: 'B. Ansel', memberId: 'B. Ansel', name: 'B. Ansel', memberName: 'B. Ansel', active: true, roleVersion: 1,
      roles: ['admin', 'globalLeaderManager', 'songEditor'], role: 'admin', departments: [], mustChangePin: false, pinHash: await pinHash('4321')
    },
    'accounts/E. Silvan': {
      id: 'E. Silvan', memberId: 'E. Silvan', name: 'E. Silvan', memberName: 'E. Silvan', active: true, roleVersion: 1,
      roles: ['globalLeaderManager', 'departmentLeader'], role: 'globalLeaderManager', departments: ['Worship'], mustChangePin: false, pinHash: await pinHash('4321')
    }
  }, extra);
}

const as = (name, roleVersion = 1, extra = {}) => ({ uid: 'member:' + name, token: Object.assign({ memberId: name, memberName: name, roleVersion }, extra) });
const signIn = (functions, name, pin) => functions.verifyMemberPin.run({ data: { selectedMemberId: name, selectedMemberName: name, pin } });
const claimsOf = result => JSON.parse(result.token).claims;
const rejectsWith = (promise, code, reason) => assert.rejects(promise, error => {
  assert.equal(error.code, code, error.message);
  if (reason) assert.equal(error.details && error.details.reason, reason);
  return true;
});

test('a removed leader stays removed after signing in and changing their PIN, and leads nothing they only belong to', async () => {
  const docs = await church({ 'accounts/M. Clio': { memberName: 'M. Clio', active: true, roleVersion: 1, pinHash: await pinHash('741983') } });
  const { functions } = loadIndex(docs);
  await functions.updateRoleConfiguration.run({ auth: as('B. Ansel'), data: { roleType: 'departmentLeader', department: 'Usher Sisters', memberName: 'M. Clio', enabled: false } });
  assert.deepEqual([docs['accounts/M. Clio'].roles, docs['accounts/M. Clio'].departments], [[], []]);

  const claims = claimsOf(await signIn(functions, 'M. Clio', '741983'));
  assert.equal(claims.leader, false);
  assert.equal(claims.privileged, false);
  assert.ok(!(claims.roles || []).includes('departmentLeader'));
  assert.deepEqual(claims.departments || [], [], 'belonging to Lobby is not leading it');

  const version = docs['accounts/M. Clio'].roleVersion;
  await functions.changeMemberPin.run({ auth: { uid: 'member:M. Clio', token: claims }, data: { newPin: '5678' } });
  const account = docs['accounts/M. Clio'];
  assert.deepEqual([account.roles, account.departments], [[], []], 'a PIN change writes only the PIN');
  const again = claimsOf(await signIn(functions, 'M. Clio', '5678'));
  assert.ok(!(again.roles || []).includes('departmentLeader'));

  for (const department of ['Lobby', 'Usher Sisters']) {
    await rejectsWith(functions.listDepartmentRoster.run({ auth: as('M. Clio', version), data: { departmentId: department } }), 'permission-denied');
  }
});

test('a role change keeps the administrators and leader managers, and no settings means no roles', async () => {
  const docs = await church();
  const { functions } = loadIndex(docs);
  await functions.updateRoleConfiguration.run({ auth: as('E. Silvan'), data: { roleType: 'songEditor', memberName: 'S. Leah', enabled: true } });
  const saved = docs['app/leaderConfig'];
  assert.deepEqual([saved.admin, saved.globalLeaderManager], [['B. Ansel'], ['B. Ansel', 'E. Silvan']]);
  assert.deepEqual(saved.songEditors, ['B. Ansel', 'D. Delphine', 'S. Leah']);
  assert.deepEqual(saved.departmentLeaders.Worship, ['E. Silvan']);

  const { runtimePermissionConfig } = require('../app-docs.js');
  const permissions = require('../permissions.js');
  const read = data => runtimePermissionConfig({ collection: () => ({ doc: () => ({ get: async () => ({ exists: !!data, data: () => data }) }) }) });
  assert.equal(permissions.isAdmin('B. Ansel', await read(saved)), true);
  for (const data of [null, {}, { departmentLeaders: {} }]) {
    const config = await read(data);
    assert.equal(permissions.isAdmin('B. Ansel', config), false);
    assert.equal(permissions.canManageLeaders('E. Silvan', config), false);
    assert.deepEqual(permissions.departmentsForLeader('E. Silvan', config), []);
  }
});

test('a removed song editor stays removed', async () => {
  const docs = await church({ 'accounts/D. Delphine': { memberName: 'D. Delphine', active: true, roleVersion: 1, pinHash: await pinHash('741983') } });
  const { functions } = loadIndex(docs);
  await functions.updateRoleConfiguration.run({ auth: as('B. Ansel'), data: { roleType: 'songEditor', memberName: 'D. Delphine', enabled: false } });
  const claims = claimsOf(await signIn(functions, 'D. Delphine', '741983'));
  assert.equal(claims.songEditor, false);
  assert.ok(!(claims.roles || []).includes('songEditor'));
});

test('a first sign-in takes roles from the leader settings', async () => {
  // The saved leader settings name someone else for Usher Brothers.
  const docs = await church({ 'app/leaderConfig': { departmentLeaders: { 'Usher Brothers': ['B. Nell'] }, songEditors: [] } });
  const { functions } = loadIndex(docs);
  await rejectsWith(signIn(functions, 'D. Crispin', '741983'), 'unauthenticated');
  assert.equal(docs['accounts/D. Crispin'].pinHash, undefined);
  const claims = claimsOf(await signIn(functions, 'D. Crispin', SETUP_PIN));
  assert.equal(claims.leader, false);
  assert.deepEqual(docs['accounts/D. Crispin'].roles, []);
  assert.equal(claims.mustChangePin, true);
  assert.equal(docs['accounts/D. Crispin'].mustChangePin, true);

  await functions.changeMemberPin.run({ auth: { uid: 'member:D. Crispin', token: claims }, data: { newPin: '5678' } });
  await rejectsWith(signIn(functions, 'D. Crispin', SETUP_PIN), 'unauthenticated');
  assert.equal(claimsOf(await signIn(functions, 'D. Crispin', '5678')).mustChangePin, false);
});

test('guesses made at the same moment are counted: five are checked, the rest refused', async () => {
  const docs = await church({ 'accounts/S. Leah': { memberName: 'S. Leah', active: true, roleVersion: 1, roles: [], departments: [], mustChangePin: false, pinHash: await pinHash('2468') } });
  const { functions } = loadIndex(docs);
  const outcomes = await Promise.all(Array.from({ length: 12 }, (_, index) =>
    signIn(functions, 'S. Leah', String(1000 + index)).then(() => 'signed in', error => error.code)));
  assert.equal(outcomes.filter(code => code === 'unauthenticated').length, 5);
  assert.equal(outcomes.filter(code => code === 'resource-exhausted').length, 7);
  await rejectsWith(signIn(functions, 'S. Leah', '2468'), 'resource-exhausted', 'locked');
});

test('a device the member signed in on before is not held by a lock made from elsewhere, and is counted by itself', async () => {
  const docs = await church({ 'accounts/S. Leah': { memberName: 'S. Leah', active: true, roleVersion: 1, roles: [], departments: [], mustChangePin: false, pinHash: await pinHash('2468') } });
  const { functions } = loadIndex(docs);
  const withKey = (pin, deviceKey) => functions.verifyMemberPin.run({ data: { selectedMemberId: 'S. Leah', selectedMemberName: 'S. Leah', pin, deviceKey } });
  const first = await signIn(functions, 'S. Leah', '2468');
  assert.match(first.deviceKey, /^[0-9a-f]{64}$/, 'a new device is given a key after a correct PIN');
  assert.equal(JSON.stringify(docs['accounts/S. Leah']).includes(first.deviceKey), false, 'only the hash of the key is stored');
  // Someone else guesses five times: the name is locked for new devices.
  for (let guess = 0; guess < 5; guess += 1) await rejectsWith(signIn(functions, 'S. Leah', String(1000 + guess)), 'unauthenticated');
  await rejectsWith(signIn(functions, 'S. Leah', '2468'), 'resource-exhausted', 'locked');
  await rejectsWith(withKey('2468', 'f'.repeat(64)), 'resource-exhausted', 'locked');
  // The member's own device still signs in, and gets no second key.
  const own = await withKey('2468', first.deviceKey);
  assert.equal(own.deviceKey, null);
  // A known device is limited too: five wrong PINs lock that device.
  for (let guess = 0; guess < 5; guess += 1) await rejectsWith(withKey(String(2000 + guess), first.deviceKey), 'unauthenticated');
  await rejectsWith(withKey('2468', first.deviceKey), 'resource-exhausted', 'locked');
});

test('a reset forgets the member\'s known devices', async () => {
  const docs = await church({ 'accounts/S. Leah': { memberName: 'S. Leah', active: true, roleVersion: 1, roles: [], departments: [], mustChangePin: false, pinHash: await pinHash('2468') } });
  const { functions } = loadIndex(docs);
  const first = await signIn(functions, 'S. Leah', '2468');
  await functions.resetMemberPin.run({ auth: as('B. Ansel'), data: { memberId: 'S. Leah' } });
  assert.equal(docs['accounts/S. Leah'].trustedDevices, null);
  for (let guess = 0; guess < 5; guess += 1) await rejectsWith(signIn(functions, 'S. Leah', String(1000 + guess)), 'unauthenticated');
  await rejectsWith(functions.verifyMemberPin.run({ data: { selectedMemberId: 'S. Leah', selectedMemberName: 'S. Leah', pin: '741983', deviceKey: first.deviceKey } }), 'resource-exhausted', 'locked');
});

test('a reset lifts the lockout, ends the member\'s sessions, stops alerts to their phones and is recorded', async () => {
  const docs = await church({
    'accounts/S. Leah': {
      memberName: 'S. Leah', active: true, roleVersion: 3, roles: [], departments: [], mustChangePin: false,
      pinHash: await pinHash('2468'), failedLoginAttempts: 7, loginLockedUntil: Date.now() + 600000
    },
    'app/nameMap': { map: { 'S.  Leah': 'S. Leah' } },
    'tokens/leah-phone': { name: 'S. Leah', updatedAt: 1, lastSeenAt: 1 },
    'tokens/leah-old-phone': { name: 'S.  Leah', updatedAt: 1, lastSeenAt: 1 },
    'tokens/clio-phone': { name: 'M. Clio', updatedAt: 1, lastSeenAt: 1 }
  });
  const { functions, auth } = loadIndex(docs);
  await functions.resetMemberPin.run({ auth: as('B. Ansel'), data: { memberId: 'S. Leah' } });
  const account = docs['accounts/S. Leah'];
  assert.deepEqual([account.failedLoginAttempts, account.loginLockedUntil, account.mustChangePin, account.roleVersion], [0, 0, true, 4]);
  assert.deepEqual(auth.revoked, ['member:S. Leah']);
  assert.deepEqual(Object.keys(docs).filter(path => path.startsWith('tokens/')), ['tokens/clio-phone'], 'her phones, under any spelling, get no alerts');
  const audit = Object.entries(docs).filter(([path]) => path.startsWith('audit/')).map(([, entry]) => entry);
  assert.deepEqual(audit.map(entry => [entry.action, entry.actor, entry.target]), [['member-pin-reset', 'B. Ansel', 'S. Leah']]);
  assert.ok(audit[0].timestamp > 0);
  const result = await signIn(functions, 'S. Leah', SETUP_PIN);
  assert.equal(result.mustChangePin, true);
  assert.equal(claimsOf(result).roleVersion, 4);
});

test('only an administrator resets the PIN of an administrator, leader or song editor', async () => {
  const docs = await church({
    'app/leaderConfig': { departmentLeaders: { 'Usher Sisters': ['M. Clio'] }, songEditors: ['D. Delphine'] },
    'accounts/M. Clio': { memberName: 'M. Clio', active: true, roleVersion: 1, roles: ['departmentLeader'], departments: ['Usher Sisters'], mustChangePin: false, pinHash: await pinHash('4321') }
  });
  const { functions } = loadIndex(docs);
  const reset = (by, name) => functions.resetMemberPin.run({ auth: as(by), data: { memberId: name } });
  for (const target of ['B. Ansel', 'M. Clio', 'D. Delphine']) {
    await rejectsWith(reset('E. Silvan', target), 'permission-denied', 'privileged-target');
  }
  await rejectsWith(reset('M. Clio', 'D. Delphine'), 'permission-denied', 'privileged-target');
  await reset('E. Silvan', 'S. Leah');
  await reset('M. Clio', 'S. Leah');
  await rejectsWith(reset('M. Clio', 'D. Crispin'), 'permission-denied', 'cross-department');
  await reset('B. Ansel', 'M. Clio');
  const audit = Object.entries(docs).filter(([path]) => path.startsWith('audit/')).map(([, entry]) => [entry.actor, entry.target]);
  assert.deepEqual(audit, [['E. Silvan', 'S. Leah'], ['M. Clio', 'S. Leah'], ['B. Ansel', 'M. Clio']]);
});

test('a session ended by a reset cannot reset or change a PIN', async () => {
  const docs = await church();
  const { functions } = loadIndex(docs);
  await rejectsWith(functions.resetMemberPin.run({ auth: as('E. Silvan', 0), data: { memberId: 'S. Leah' } }), 'permission-denied');
  await rejectsWith(functions.changeMemberPin.run({ auth: as('E. Silvan', 0), data: { newPin: '9753' } }), 'permission-denied');
});

test('the shared starting PINs cannot be chosen as a new PIN', async () => {
  const docs = await church();
  const { functions } = loadIndex(docs);
  const retired = retiredFixtures;
  assert.equal(retired.length, 2);
  for (const pin of [...retired, SETUP_PIN]) {
    await rejectsWith(signIn(functions, 'E. Silvan', pin), 'unauthenticated');
    await rejectsWith(functions.changeMemberPin.run({ auth: as('E. Silvan'), data: { newPin: pin } }), 'invalid-argument', 'pin-too-common');
  }
  await functions.changeMemberPin.run({ auth: as('E. Silvan'), data: { newPin: '9753' } });
});

/* Firebase Auth has a user record only for a uid that has signed in with a
   custom token; setting claims on any other uid fails, as the Admin SDK's
   setCustomUserClaims does. */
function authWithUsers(auth, uids) {
  const users = new Set(uids);
  auth.setCustomUserClaims = async (uid, claims) => {
    if (!users.has(uid)) throw Object.assign(new Error('There is no user record corresponding to the provided identifier.'), { code: 'auth/user-not-found' });
    auth.claims.push({ uid, claims });
  };
  return users;
}

test('a member whose name was fixed before they ever signed in can have their PIN reset, sign in and choose a PIN', async () => {
  const docs = await church({ 'app/members': { list: ['B. Ansel', 'E. Silvan', 'M. Clio', 'S. Leah', 'Briseis'] } });
  const { functions, auth } = loadIndex(docs);
  const users = authWithUsers(auth, ['member:B. Ansel']);
  await functions.renameMember.run({ auth: as('B. Ansel'), data: { from: 'Briseis', to: 'S. Briseis' } });
  assert.equal(docs['accounts/S. Briseis'].authUid, 'member:Briseis', 'she keeps the uid her profiles are filed under');

  await functions.resetMemberPin.run({ auth: as('B. Ansel'), data: { memberId: 'S. Briseis' } });
  const audit = Object.entries(docs).filter(([path]) => path.startsWith('audit/')).map(([, entry]) => [entry.action, entry.target]);
  assert.deepEqual(audit.filter(([action]) => action === 'member-pin-reset'), [['member-pin-reset', 'S. Briseis']]);

  const result = await signIn(functions, 'S. Briseis', SETUP_PIN);
  assert.equal(JSON.parse(result.token).uid, 'member:Briseis');
  assert.equal(result.mustChangePin, true);
  users.add('member:Briseis'); // the app signs in with the token, which makes the user
  const claims = claimsOf(result);
  await functions.changeMemberPin.run({ auth: { uid: 'member:Briseis', token: claims }, data: { newPin: '8642' } });
  const again = await signIn(functions, 'S. Briseis', '8642');
  assert.equal(again.mustChangePin, false);
  assert.equal(claimsOf(again).memberId, 'S. Briseis');
});
