import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const migration = require('../functions/migrate-member-access.js');
const memberAuth = require('../functions/member-auth.js');
const memberAccess = require('../member-access.js');

const PRIVILEGED_HASH = await memberAuth.hashPin('0000', { salt: 'migration-test-salt' });

function fixture() {
  return {
    app: {
      members: { list: ['D. Clio', 'B. Ansel L', 'M. Clio'] },
      departments: { map: { Worship: ['D. Clio', 'M. Clio'], 'Usher Sisters': ['D. Clio'] } },
      settings: { schedulerName: 'D. Clio', departmentLeaders: ['D. Clio'], pinHash: PRIVILEGED_HASH },
      nameMap: { map: { 'B. Ansel L': 'B. Ansel', 'D. Clio': 'D. Clio' } },
      songSettings: { editorNames: ['D. Clio'] },
      presiders: { names: ['D. Clio'] }
    },
    schedule: {
      service1: {
        date: '2026-10-01', service: 'Morning',
        assignments: { Presider: 'D. Clio', Sermon: 'B. Ansel L' },
        conflictOk: { 'D. Clio': ['Presider', 'Usher Door'] },
        acknowledgment: { by: 'D. Clio', acknowledgedFor: 'D. Clio' }
      }
    },
    requests: {
      request1: { name: 'D. Clio', requestedBy: 'B. Ansel L', resolvedBy: 'D. Clio', status: 'pending' }
    },
    tokens: { token1: { name: 'D. Clio', updatedAt: 1 } },
    notifications: { notification1: { recipientName: 'D. Clio', senderName: 'B. Ansel L' } },
    accounts: { account1: { displayName: 'D. Clio', memberName: 'B. Ansel L' } },
    setlists: { service1: { id: 'service1', presider: 'D. Clio', updatedBy: 'B. Ansel L', confirmedBy: 'D. Clio', songs: ['song-1'] } },
    songStats: { 'song-1': { songId: 'song-1', history: [{ date: '2026-09-01', service: 'old', by: 'D. Clio' }] } }
  };
}

function getPath(value, path) {
  return path.split('/').reduce((node, key) => node && node[key], value);
}

test('canonical transformation covers every identity reference and D. Clio becomes M. Clio', () => {
  const result = migration.transformDatabase(fixture(), {
    leaderNames: ['D. Clio'],
    songEditorNames: ['D. Clio'],
    privilegedPinHash: PRIVILEGED_HASH
  });
  const db = result.database;

  assert.deepEqual(db.app.members.list, ['B. Ansel', 'M. Clio']);
  assert.deepEqual(db.app.departments.map.Worship, ['M. Clio']);
  assert.equal(db.app.settings.schedulerName, 'M. Clio');
  assert.deepEqual(db.app.settings.departmentLeaders, ['M. Clio']);
  assert.equal(db.schedule.service1.assignments.Presider, 'M. Clio');
  assert.deepEqual(db.schedule.service1.conflictOk, { 'M. Clio': ['Presider', 'Usher Door'] });
  assert.deepEqual(db.schedule.service1.acknowledgment, { by: 'M. Clio', acknowledgedFor: 'M. Clio' });
  assert.equal(db.requests.request1.name, 'M. Clio');
  assert.equal(db.requests.request1.requestedBy, 'B. Ansel');
  assert.equal(db.tokens.token1.name, 'M. Clio');
  assert.equal(db.notifications.notification1.recipientName, 'M. Clio');
  assert.equal(db.accounts.account1.displayName, 'M. Clio');
  assert.equal(db.setlists.service1.presider, 'M. Clio');
  assert.equal(db.setlists.service1.confirmedBy, 'M. Clio');
  assert.equal(db.songStats['song-1'].history[0].by, 'M. Clio');
  assert.deepEqual(db.app.presiders.names, ['M. Clio']);
  assert.deepEqual(db.app.songSettings.editorNames, ['M. Clio']);
  assert.equal(db.app.songSettings.editorPinHash, PRIVILEGED_HASH);
  assert.equal(db.app.nameMap.map['D. Clio'], 'M. Clio');
});

test('known ghost roster entries merge into their exact canonical identities', () => {
  const result = migration.transformDatabase({
    app: {
      members: {
        list: [
          'B,Jarvis', 'B. Jarvis', 'BJethro', 'B. Jethro', 'S. Merielle', 'S. Meriel',
          'S. Minerva C.', 'S. Minerva C', 'S. Minerva S.', 'S. Minerva S', 'D. Clio', 'M. Clio'
        ]
      },
      departments: {
        map: {
          Worship: ['B,Jarvis', 'B. Jarvis', 'BJethro', 'B. Jethro'],
          Lobby: ['S. Merielle', 'S. Meriel', 'S. Minerva C.', 'S. Minerva C', 'S. Minerva S.', 'S. Minerva S'],
          'Usher Sisters': ['D. Clio', 'M. Clio']
        }
      }
    },
    schedule: {
      service1: {
        assignments: { Presider: 'B,Jarvis', Sermon: 'BJethro', Lobby: 'S. Merielle' },
        conflictOk: { 'S. Minerva C.': ['Lobby'], 'S. Minerva S.': ['Translation'] }
      }
    }
  }, { privilegedPinHash: PRIVILEGED_HASH });
  const db = result.database;

  assert.deepEqual(db.app.members.list, ['B. Jarvis', 'B. Jethro', 'M. Clio', 'S. Meriel', 'S. Minerva C', 'S. Minerva S']);
  assert.deepEqual(db.app.departments.map.Worship, ['B. Jarvis', 'B. Jethro']);
  assert.deepEqual(db.app.departments.map.Lobby, ['S. Meriel', 'S. Minerva C', 'S. Minerva S']);
  assert.deepEqual(db.app.departments.map['Usher Sisters'], ['M. Clio']);
  assert.deepEqual(db.schedule.service1.assignments, {
    Presider: 'B. Jarvis', Sermon: 'B. Jethro', Lobby: 'S. Meriel'
  });
  assert.deepEqual(db.schedule.service1.conflictOk, {
    'S. Minerva C': ['Lobby'], 'S. Minerva S': ['Translation']
  });
});

test('migration is idempotent and preserves exact leader and song editor configuration', () => {
  const options = {
    leaderNames: ['D. Clio', 'B. Ansel L'],
    songEditorNames: ['D. Clio'],
    privilegedPinHash: PRIVILEGED_HASH
  };
  const first = migration.transformDatabase(fixture(), options);
  const second = migration.transformDatabase(first.database, options);

  assert.equal(second.writes.length, 0, JSON.stringify(second.writes));
  assert.deepEqual(first.database.app.settings.departmentLeaders, ['B. Ansel', 'M. Clio']);
  assert.deepEqual(first.database.app.songSettings.editorNames, ['M. Clio']);
  assert.equal(first.database.app.songSettings.editorPinHash, PRIVILEGED_HASH);
});

test('dry run produces a plan without mutating the store', async () => {
  const source = fixture();
  const writes = [];
  const store = {
    async read() { return structuredClone(source); },
    async write(...args) { writes.push(args); }
  };
  let hashCalls = 0;
  const result = await migration.migrateMemberAccess({
    store,
    dryRun: true,
    leaderNames: ['D. Clio'],
    songEditorNames: ['D. Clio'],
    hashPin: async () => { hashCalls++; return PRIVILEGED_HASH; }
  });

  assert.equal(result.dryRun, true);
  assert.ok(result.changed > 0);
  assert.equal(writes.length, 0);
  assert.equal(hashCalls, 1);
  assert.deepEqual(source, fixture());
});

test('injected hash is stored only in the song editor hash field', async () => {
  const writes = [];
  const result = await migration.migrateMemberAccess({
    store: {
      async read() { return { app: { songSettings: {} }, schedule: { keep: { date: '2026-10-01', assignments: {} } } }; },
      async write(path, data) { writes.push({ path, data }); }
    },
    dryRun: false,
    leaderNames: ['B. Ansel'],
    songEditorNames: ['B. Ansel'],
    hashPin: async () => PRIVILEGED_HASH
  });

  const songWrite = writes.find(write => write.path === 'app/songSettings');
  assert.ok(songWrite);
  assert.equal(songWrite.data.editorPinHash, PRIVILEGED_HASH);
  assert.equal(Object.prototype.hasOwnProperty.call(songWrite.data, 'privilegedPin'), false);
  assert.equal(result.privilegedPinHashApplied, true);
});

test('migration has no plaintext PIN and never wipes or reseeds the schedule', () => {
  const result = migration.transformDatabase(fixture(), {
    leaderNames: ['D. Clio'],
    songEditorNames: ['D. Clio'],
    privilegedPinHash: PRIVILEGED_HASH
  });
  const scheduleWrites = result.writes.filter(write => write.path.startsWith('schedule/'));
  assert.equal(scheduleWrites.length, 1);
  assert.equal(scheduleWrites.some(write => write.data === undefined), false);
  assert.equal(result.writes.some(write => write.path === 'schedule'), false);
  assert.equal(result.writes.some(write => write.delete === true), false);
  assert.equal(JSON.stringify(result.database).includes('plaintext'), false);
  assert.equal(JSON.stringify(result.database).includes('privilegedPin'), false);
  assert.equal(Object.keys(result.database.schedule).length, 1);
  assert.equal(getPath(result.database, 'schedule/service1').assignments.Presider, 'M. Clio');
});

test('cached member references are canonicalized without changing unrelated state', () => {
  const cached = {
    members: ['D. Clio', 'B. Ansel L'],
    departments: { map: { Worship: ['D. Clio'] } },
    services: [{ assignments: { Presider: 'D. Clio' }, conflictOk: { 'D. Clio': ['Presider'] } }],
    requests: [{ name: 'D. Clio' }],
    stats: { song: { history: [{ by: 'D. Clio' }] } },
    nameMap: { map: { 'D. Clio': 'D. Clio' } },
    unrelated: 'keep'
  };
  const next = migration.migrateCachedMemberState(cached);
  assert.deepEqual(next.members, ['B. Ansel', 'M. Clio']);
  assert.equal(next.services[0].assignments.Presider, 'M. Clio');
  assert.deepEqual(next.services[0].conflictOk, { 'M. Clio': ['Presider'] });
  assert.equal(next.requests[0].name, 'M. Clio');
  assert.equal(next.stats.song.history[0].by, 'M. Clio');
  assert.equal(next.nameMap.map['D. Clio'], 'M. Clio');
  assert.equal(next.unrelated, 'keep');
});

test('default migration records the requested roles and initializes privileged accounts from the injected hash', () => {
  const result = migration.transformDatabase({ app: {} }, { privilegedPinHash: PRIVILEGED_HASH });
  const settings = result.database.app.settings;

  assert.deepEqual(settings.access.admin, ['B. Ansel']);
  assert.deepEqual(settings.access.globalLeaderManager, ['B. Ansel', 'E. Silvan']);
  assert.deepEqual(settings.access.departmentLeaders['Usher Sisters'], ['M. Clio']);
  assert.deepEqual(settings.access.departmentLeaders.Translation, ['S. Petra']);
  assert.deepEqual(settings.access.departmentLeaders['Parking Lot'], ['D. Abner']);
  assert.deepEqual(settings.access.songEditors, ['D. Delphine', 'B. Jarvis', 'D. Abner', 'D. Arvid', 'B. Brock']);
  assert.deepEqual(settings.departmentLeaders, settings.access.departmentLeaders);
  assert.deepEqual(result.database.app.songSettings.editorNames, settings.access.songEditors);

  const anthony = result.database.accounts['B. Ansel'];
  const clio = result.database.accounts['M. Clio'];
  assert.equal(anthony.pinHash, PRIVILEGED_HASH);
  assert.equal(anthony.mustChangePin, true);
  assert.equal(clio.pinHash, PRIVILEGED_HASH);
  assert.equal(clio.mustChangePin, true);
  assert.equal(result.database.accounts['D. Clio'], undefined);
});

test('existing privileged account hash and completed PIN state are preserved', async () => {
  const existingHash = await memberAuth.hashPin('4567', { salt: 'existing-test-salt' });
  const result = migration.transformDatabase({
    app: {},
    accounts: { known: { name: 'D. Clio', pinHash: existingHash, mustChangePin: false } }
  }, { privilegedPinHash: PRIVILEGED_HASH });

  assert.equal(result.database.accounts.known.name, 'M. Clio');
  assert.equal(result.database.accounts.known.pinHash, existingHash);
  assert.equal(result.database.accounts.known.mustChangePin, false);
});

test('local cache migration updates identity-bearing keys while preserving token and unrelated values', () => {
  const cache = {
    'wds-me': 'D. Clio',
    'wds-fcm-name': 'D. Clio',
    'wds-fcm-token': 'token-placeholder',
    'wds-alerts-D. Clio': JSON.stringify([{ txt: 'old' }]),
    'wds-alerts-M. Clio': JSON.stringify([{ txt: 'new' }]),
    'wds-reminded': JSON.stringify({ 'D. Clio|service-1|Presider': 1 }),
    'wds-data-v2': JSON.stringify({ members: ['D. Clio'], services: [{ assignments: { Presider: 'D. Clio' } }] }),
    'nss-data-v1': JSON.stringify({ presiders: ['D. Clio'], setlists: { service: { presider: 'D. Clio' } } }),
    unrelated: 'keep'
  };
  const next = migration.migrateLocalStorageSnapshot(cache);

  assert.equal(next['wds-me'], 'M. Clio');
  assert.equal(next['wds-fcm-name'], 'M. Clio');
  assert.equal(next['wds-fcm-token'], 'token-placeholder');
  assert.equal(next['wds-alerts-D. Clio'], undefined);
  assert.ok(next['wds-alerts-M. Clio'].includes('old'));
  assert.ok(next['wds-alerts-M. Clio'].includes('new'));
  assert.equal(next['wds-reminded'], JSON.stringify({ 'M. Clio|service-1|Presider': 1 }));
  assert.equal(JSON.parse(next['wds-data-v2']).services[0].assignments.Presider, 'M. Clio');
  assert.equal(JSON.parse(next['nss-data-v1']).setlists.service.presider, 'M. Clio');
  assert.equal(next.unrelated, 'keep');
});

test('full remapper covers tokens, accounts, memberships, requestedBy, and nested acknowledgments', () => {
  const result = migration.transformDatabase({
    app: {},
    tokens: { token1: { name: 'D. Clio', metadata: { requestedBy: 'D. Clio' } } },
    accounts: {
      'D. Clio': { name: 'D. Clio', aliasOnly: true },
      'M. Clio': { name: 'M. Clio', canonicalOnly: true }
    },
    memberships: {
      'D. Clio': { memberName: 'D. Clio', departments: ['Worship'] },
      'M. Clio': { memberName: 'M. Clio', departments: ['Media'] }
    },
    requests: {
      request1: {
        requestedBy: 'D. Clio',
        audit: { acknowledgment: { acknowledgedBy: 'D. Clio', acknowledgedFor: 'D. Clio' } }
      }
    }
  });

  assert.equal(result.database.tokens.token1.name, 'M. Clio');
  assert.equal(result.database.tokens.token1.metadata.requestedBy, 'M. Clio');
  assert.equal(result.database.requests.request1.requestedBy, 'M. Clio');
  assert.equal(result.database.requests.request1.audit.acknowledgment.acknowledgedBy, 'M. Clio');
  assert.equal(result.database.requests.request1.audit.acknowledgment.acknowledgedFor, 'M. Clio');
  assert.deepEqual(result.database.accounts['M. Clio'], {
    name: 'M. Clio', aliasOnly: true, canonicalOnly: true, active: true, roleVersion: 1
  });
  assert.deepEqual(result.database.memberships['M. Clio'].departments, ['Media', 'Worship']);
  assert.equal(result.database.accounts['D. Clio'], undefined);
  assert.equal(result.database.memberships['D. Clio'], undefined);
  assert.ok(result.writes.some(write => write.path === 'accounts/D. Clio' && write.delete));
  assert.ok(result.writes.some(write => write.path === 'memberships/D. Clio' && write.delete));
  assert.equal(migration.transformDatabase(result.database).writes.length, 0);
});

test('browser cleanup remapper merges identity maps and nested acknowledgment references', () => {
  const canon = memberAccess.makeCanonicalizer();
  const next = memberAccess.remapNamedDocument({
    requestedBy: 'D. Clio',
    acknowledgment: { acknowledgedBy: 'D. Clio' },
    memberships: {
      'D. Clio': { legacyOnly: true, roles: ['legacy'] },
      'M. Clio': { canonicalOnly: true, roles: ['canonical'] }
    }
  }, canon);

  assert.equal(next.requestedBy, 'M. Clio');
  assert.equal(next.acknowledgment.acknowledgedBy, 'M. Clio');
  assert.deepEqual(next.memberships['M. Clio'], {
    legacyOnly: true,
    roles: ['canonical', 'legacy'],
    canonicalOnly: true
  });
  assert.equal(next.memberships['D. Clio'], undefined);
});

test('browser collection cleanup coalesces alias account records', () => {
  const canon = memberAccess.makeCanonicalizer();
  const remember = value => canon(value);
  const docs = [
    { id: 'D. Clio', ref: { id: 'alias' }, data: () => ({ name: 'D. Clio', aliasOnly: true }) },
    { id: 'M. Clio', ref: { id: 'canonical' }, data: () => ({ name: 'M. Clio', canonicalOnly: true }) }
  ];
  const result = memberAccess.remapFirestoreCollection(
    'accounts',
    { forEach(callback) { docs.forEach(callback); } },
    remember,
    { doc(_db, collection, id) { return { collection, id }; } },
    {}
  );

  const write = result.writes.find(item => item.ref.id === 'canonical');
  assert.deepEqual(write.data, { name: 'M. Clio', aliasOnly: true, canonicalOnly: true });
  assert.ok(result.writes.some(item => item.delete && item.ref.id === 'alias'));
});

test('plaintext PIN input is rejected unless it is explicitly hashed through the injected function', async () => {
  await assert.rejects(
    migration.migrateMemberAccess({ snapshot: { app: {} }, privilegedPin: 'fixture-plaintext-value' }),
    /plaintext PIN input is not accepted/
  );

  await assert.rejects(
    migration.migrateMemberAccess({
      snapshot: { app: {} },
      privilegedPin: 'fixture-plaintext-value',
      privilegedPinHash: PRIVILEGED_HASH,
      hashPin: async () => PRIVILEGED_HASH
    }),
    /provide a PIN hash or plaintext PIN/
  );

  assert.throws(
    () => migration.transformDatabase({ app: { settings: { privilegedPin: 'fixture-plaintext-value' } } }, {
      privilegedPinHash: PRIVILEGED_HASH
    }),
    /plaintext PIN field/
  );

  let received;
  const converted = await migration.migrateMemberAccess({
    snapshot: { app: {} },
    privilegedPin: 'fixture-plaintext-value',
    hashPin: async value => { received = value; return PRIVILEGED_HASH; }
  });
  assert.equal(received, 'fixture-plaintext-value');
  assert.equal(converted.privilegedPinHashApplied, true);
  assert.equal(JSON.stringify(converted.database).includes('fixture-plaintext-value'), false);
});

test('invalid existing privileged hashes are replaced and require a PIN change', () => {
  const result = migration.transformDatabase({
    app: {},
    accounts: { account1: { name: 'B. Ansel', pinHash: 'not-a-hash', mustChangePin: false } },
    songSettings: { editorPinHash: 'also-not-a-hash' }
  }, { privilegedPinHash: PRIVILEGED_HASH });

  assert.equal(result.database.accounts.account1.pinHash, PRIVILEGED_HASH);
  assert.equal(result.database.accounts.account1.mustChangePin, true);
  assert.equal(result.database.app.songSettings.editorPinHash, PRIVILEGED_HASH);
});

test('invalid existing settings hash is rejected unless a replacement hash is supplied', () => {
  assert.throws(
    () => migration.transformDatabase({ app: { settings: { pinHash: 'not-a-hash' } } }),
    /app\/settings\.pinHash must be/
  );

  const result = migration.transformDatabase({ app: { settings: { pinHash: 'not-a-hash' } } }, {
    settingsPinHash: PRIVILEGED_HASH
  });
  assert.equal(result.database.app.settings.pinHash, PRIVILEGED_HASH);
});

test('local unread cache collisions preserve the larger count', () => {
  const next = migration.migrateLocalStorageSnapshot({
    'wds-unread-D. Clio': '7',
    'wds-unread-M. Clio': '2'
  });
  assert.equal(next['wds-unread-D. Clio'], undefined);
  assert.equal(next['wds-unread-M. Clio'], '7');
  assert.equal(memberAccess.mergeCachedValues('7', '2'), '7');
  assert.equal(memberAccess.mergeCachedValues('2', '7'), '7');
});

test('non-dry collision writes the merged canonical record and removes the alias record', async () => {
  const calls = [];
  const source = {
    app: {},
    memberships: {
      'D. Clio': { memberName: 'D. Clio', legacyOnly: true },
      'M. Clio': { memberName: 'M. Clio', canonicalOnly: true }
    }
  };
  const result = await migration.migrateMemberAccess({
    store: {
      async read() { return structuredClone(source); },
      async write(path, data, options) { calls.push({ path, data, options }); }
    },
    dryRun: false
  });

  assert.equal(result.dryRun, false);
  assert.deepEqual(calls.find(call => call.path === 'memberships/M. Clio').data, {
    memberName: 'M. Clio', legacyOnly: true, canonicalOnly: true
  });
  assert.equal(calls.find(call => call.path === 'memberships/D. Clio').data, undefined);
  assert.equal(calls.find(call => call.path === 'memberships/D. Clio').options.delete, true);
});
