import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const migration = require('../functions/migrate-member-access.js');

const PRIVILEGED_HASH = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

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

test('migration is idempotent and preserves exact leader and song editor configuration', () => {
  const options = {
    leaderNames: ['D. Clio', 'B. Ansel L'],
    songEditorNames: ['D. Clio'],
    privilegedPinHash: PRIVILEGED_HASH
  };
  const first = migration.transformDatabase(fixture(), options);
  const second = migration.transformDatabase(first.database, options);

  assert.equal(second.writes.length, 0);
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

test('existing privileged account hash and completed PIN state are preserved', () => {
  const existingHash = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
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
