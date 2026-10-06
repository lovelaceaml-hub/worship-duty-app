/* The default for Opening Prayer (setDutyDefault): who may change it, and
   that the default must take Opening Prayer in Worship. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { setDutyDefault } = require('../duty-defaults.js');
const permissions = require('../permissions.js');
const { memoryDb } = require('./memory-db.js');

const config = { admin: ['B. Admin'], departmentLeaders: { Worship: ['E. Lead'], Media: ['D. Media'] } };
const actor = name => ({ uid: 'uid-' + name, token: { memberName: name }, memberName: name });
const worship = (name, duties, extra = {}) => ({ memberUid: 'uid-' + name, departmentId: 'Worship', memberName: name, status: 'active', schedulable: true, eligibleDuties: duties, ...extra });

function setup() {
  return memoryDb({
    'app/settings': { features: {} },
    'departments/Worship/members/uid-E. Silvan': worship('E. Silvan', ['Sermon', 'Presider']),
    'departments/Worship/members/uid-B. Adam': worship('B. Adam', ['Closing Prayer']),
    'departments/Worship/members/uid-D. Old': worship('D. Old', ['Sermon'], { status: 'inactive' })
  });
}

test('a Worship leader or an administrator sets the default, or none', async () => {
  const db = setup();
  const set = (who, memberName) => setDutyDefault({ db, actor: actor(who), config, data: { duty: 'Sermon', memberName } });
  assert.deepEqual(await set('E. Lead', 'E. Silvan'), { ok: true, duty: 'Sermon', memberName: 'E. Silvan' });
  assert.deepEqual(db.store.get('app/settings').dutyDefaults, { Sermon: 'E. Silvan' });
  await set('B. Admin', '');
  assert.deepEqual(db.store.get('app/settings').dutyDefaults, { Sermon: '' }, 'no default');
  assert.deepEqual(db.store.get('app/settings').features, {}, 'other settings stay');
  assert.equal(permissions.dutyDefault(db.store.get('app/settings'), 'Sermon'), '');
});

test('others may not change it, and the default must take Opening Prayer', async () => {
  const db = setup();
  const set = (who, data) => setDutyDefault({ db, actor: actor(who), config, data });
  await assert.rejects(set('D. Media', { duty: 'Sermon', memberName: 'E. Silvan' }), { code: 'permission-denied' });
  await assert.rejects(set('S. Member', { duty: 'Sermon', memberName: 'E. Silvan' }), { code: 'permission-denied' });
  await assert.rejects(set('E. Lead', { duty: 'Presider', memberName: 'E. Silvan' }), { code: 'invalid-argument' }, 'only duties that have a default');
  await assert.rejects(set('E. Lead', { duty: 'Sermon', memberName: 'B. Adam' }), { code: 'failed-precondition' }, 'does not take Opening Prayer');
  await assert.rejects(set('E. Lead', { duty: 'Sermon', memberName: 'D. Old' }), { code: 'failed-precondition' }, 'inactive in Worship');
  await assert.rejects(set('E. Lead', { duty: 'Sermon', memberName: 'S. Nobody' }), { code: 'failed-precondition' });
  assert.equal(db.store.get('app/settings').dutyDefaults, undefined, 'nothing saved');
});

test('the default is the overseer until a leader changes it', () => {
  assert.equal(permissions.dutyDefault({}, 'Sermon'), 'E. Silvan');
  assert.equal(permissions.dutyDefault({ dutyDefaults: { Sermon: 'P. Paul' } }, 'Sermon'), 'P. Paul');
  assert.equal(permissions.dutyDefault({ dutyDefaults: {} }, 'Sermon'), 'E. Silvan');
  assert.equal(permissions.dutyDefault({}, 'Presider'), '');
});

test('always-OK pairs: a leader of either duty or an administrator, only pairs not already allowed', async () => {
  const { setOkPair } = require('../duty-defaults.js');
  const db = setup();
  const set = (who, duties, ok) => setOkPair({ db, actor: actor(who), config, data: { duties, ok } });
  const result = await set('E. Lead', ['Prayer of Thanks', 'Offering #6']);
  assert.deepEqual(result.okPairs, ['Offering #6 + Prayer of Thanks']);
  await set('B. Admin', ['Offering #6', 'Prayer of Thanks']);
  assert.deepEqual(db.store.get('app/settings').okPairs, ['Offering #6 + Prayer of Thanks'], 'once');
  await assert.rejects(set('D. Media', ['Prayer of Thanks', 'Offering #5']), { code: 'permission-denied' });
  await assert.rejects(set('E. Lead', ['Prayer of Thanks', 'Usher Door']), { code: 'invalid-argument' }, 'already allowed');
  await assert.rejects(set('E. Lead', ['Sermon', 'Offering #6']), { code: 'invalid-argument' }, 'Opening Prayer is never paired');
  await set('E. Lead', ['Offering #6', 'Prayer of Thanks'], false);
  assert.deepEqual(db.store.get('app/settings').okPairs, []);
  assert.deepEqual(db.store.get('app/settings').features, {}, 'other settings stay');
});

test('Manual only: that department\'s leader or an administrator, per department', async () => {
  const { setManualOnly } = require('../duty-defaults.js');
  const db = setup();
  const set = (who, department, memberName, on) => setManualOnly({ db, actor: actor(who), config, data: { department, memberName, on } });
  assert.deepEqual((await set('D. Media', 'Media', 'M. Cedric')).names, ['M. Cedric']);
  await set('B. Admin', 'Worship', 'M. Cedric');
  assert.deepEqual(db.store.get('app/settings').manualOnly, { Media: ['M. Cedric'], Worship: ['M. Cedric'] });
  await assert.rejects(set('D. Media', 'Worship', 'M. Cedric', false), { code: 'permission-denied' });
  await assert.rejects(set('D. Media', 'Nowhere', 'M. Cedric'), { code: 'invalid-argument' });
  await set('D. Media', 'Media', 'M. Cedric', false);
  assert.deepEqual(db.store.get('app/settings').manualOnly, { Media: [], Worship: ['M. Cedric'] });
});
