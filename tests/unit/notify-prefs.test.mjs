/* Notification choices: the app and the server read them the same way,
   each member sees only the kinds that apply to them, and the rules accept
   exactly what the app writes. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { NOTIFY_TYPES, REMINDER_TIMES, DEFAULT_PREFS, normalizePrefs, typesFor } from '../../app/lib/notify-prefs.js';

const require = createRequire(import.meta.url);
const server = require('../../functions/notify-prefs.js');
const read = file => fs.readFileSync(new URL('../../' + file, import.meta.url), 'utf8');

test('the app and the server have the same kinds, times and defaults', () => {
  assert.deepEqual(NOTIFY_TYPES, Array.from(server.TYPES));
  assert.deepEqual(REMINDER_TIMES, Array.from(server.REMINDER_TIMES));
  assert.deepEqual(DEFAULT_PREFS, Object.assign({}, server.DEFAULT_PREFS));
  for (const saved of [undefined, null, {}, { newDuty: false, reminderTime: 'morningOf' }, { songs: 'yes', reminderTime: 'noon' }]) {
    assert.deepEqual(normalizePrefs(saved), server.normalizePrefs(saved), JSON.stringify(saved));
  }
});

test('nothing saved keeps the alerts members had before: new duties, reminders the day before, requests', () => {
  assert.deepEqual(normalizePrefs(null), { newDuty: true, reminder: true, dutyChanges: false, requests: true, songs: false, reminderTime: 'dayBefore' });
});

test('only the kinds that apply: songs for Presiders, reminders and requests while those features are on', () => {
  assert.deepEqual(typesFor({}), ['newDuty', 'reminder', 'dutyChanges', 'requests']);
  assert.deepEqual(typesFor({ presider: true }), NOTIFY_TYPES);
  assert.deepEqual(typesFor({ presider: true, songs: false }), ['newDuty', 'reminder', 'dutyChanges', 'requests']);
  assert.deepEqual(typesFor({ requests: false, reminders: false }), ['newDuty', 'dutyChanges']);
});

test('the rules allow exactly the fields the app saves', () => {
  const rules = read('firestore.rules');
  const allowed = rules.match(/function notifyPrefsValid[\s\S]*?hasOnly\(\[([^\]]*)\]\)/)[1].match(/'([^']+)'/g).map(item => item.slice(1, -1));
  assert.deepEqual(allowed.slice().sort(), ['name', 'updatedAt'].concat(NOTIFY_TYPES, ['reminderTime']).sort());
  assert.match(rules, /match \/notifyPrefs\/\{memberId\}/);
  assert.match(read('app/services/notify-prefs.js'), /\{ name: session\.member\.memberName, updatedAt: Date\.now\(\) \}/);
});
