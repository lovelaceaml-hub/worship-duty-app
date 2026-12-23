/* Notification choices: the app and the server read them the same way,
   each member sees only the kinds that apply to them, and the rules accept
   exactly what the app writes. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { NOTIFY_TYPES, REMINDER_TIMES, DEFAULT_PREFS, normalizePrefs, preferenceRecord, typesFor, reminderDueAt } from '../../app/lib/notify-prefs.js';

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
  const record = preferenceRecord({ requests: false, extra: 'old' }, { dutyChanges: true, ignored: 1 }, 'A. Member', 123);
  assert.deepEqual(Object.keys(record).sort(), allowed.slice().sort());
  assert.deepEqual(record, { ...DEFAULT_PREFS, requests: false, dutyChanges: true, name: 'A. Member', updatedAt: 123 });
});

test('the app times a reminder like the server: Morning of is 7 AM on the day, an early service keeps the day before', () => {
  const { pacificTime } = require('../../functions/time.js');
  const wall = (date, clock) => Date.parse(date + 'T' + clock + ':00Z');
  const date = '2026-07-11';
  assert.equal(reminderDueAt(date, wall(date, '10:00'), 'morningOf'), wall(date, '07:00'));
  assert.equal(reminderDueAt(date, wall(date, '08:00'), 'morningOf'), wall(date, '08:00') - 24 * 3600 * 1000);
  assert.equal(reminderDueAt(date, wall(date, '10:00'), 'dayBefore'), wall(date, '10:00') - 24 * 3600 * 1000);
  for (const [clock, time] of [['10:00', 'morningOf'], ['08:00', 'morningOf'], ['19:30', 'dayBefore'], ['05:00', 'morningOf']]) {
    const appLead = wall(date, clock) - reminderDueAt(date, wall(date, clock), time);
    const serverStart = pacificTime(date, clock);
    assert.equal(appLead, serverStart - server.reminderDueAt(date, serverStart, time), clock + ' ' + time);
  }
});
