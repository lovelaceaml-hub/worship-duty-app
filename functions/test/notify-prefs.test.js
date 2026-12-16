'use strict';

/* Each member's notification choices (notifyPrefs/{memberId}): a kind a
   member turned off is not sent to them, "Morning of" moves the reminder to
   7:00 AM Pacific on the day, and with no choices saved everything works as
   it did before (the two new kinds off). Made-up members only. */
const assert = require('node:assert/strict');
const test = require('node:test');
const { createNotifier } = require('../notify.js');
const { normalizePrefs, reminderDueAt, DEFAULT_PREFS } = require('../notify-prefs.js');
const { pacificTime } = require('../time.js');
const { memoryDb } = require('./memory-db.js');

const tokens = {
  'tokens/scheduler-phone': { name: 'E. Joseph' },
  'tokens/leader-phone': { name: 'S. Grace' },
  'tokens/member-phone': { name: 'S. Leah' },
  'tokens/presider-phone': { name: 'B. Caleb' }
};
const accounts = { 'accounts/S. Leah': { memberName: 'S. Leah', active: true, roleVersion: 1 } };
const prefsDoc = (name, choices) => ({ ['notifyPrefs/' + name]: Object.assign({ name, updatedAt: 1 }, choices) });
const recipients = sent => sent.flatMap(message => message.tokens).sort();
const service = (assignments, extra = {}) => Object.assign({ date: '2030-10-05', time: '10:00', service: 'Morning', worship: 'Sabbath Day', assignments }, extra);

function notifierFor(docs, now = () => Date.now()) {
  const sent = [];
  const messaging = {
    async sendEachForMulticast(message) {
      sent.push(message);
      return { responses: message.tokens.map(() => ({ success: true })) };
    }
  };
  const logger = { error() {}, warn() {}, info() {} };
  return { notifier: createNotifier({ db: memoryDb(docs, { live: true }), messaging, logger, now }), sent };
}

test('choices not saved, or malformed, read as the defaults: the alerts sent before, the two new kinds off', () => {
  assert.deepEqual(normalizePrefs(undefined), DEFAULT_PREFS);
  assert.deepEqual(DEFAULT_PREFS, { newDuty: true, reminder: true, dutyChanges: false, requests: true, songs: false, reminderTime: 'dayBefore' });
  assert.deepEqual(normalizePrefs({ newDuty: 'no', reminderTime: 'noon', songs: true }), Object.assign({}, DEFAULT_PREFS, { songs: true }));
});

test('a member who turned off new duties hears of none; others still do', async () => {
  const docs = Object.assign({}, tokens, prefsDoc('S. Leah', { newDuty: false }));
  let { notifier, sent } = notifierFor(docs);
  await notifier.alertScheduleWrite(service({}), service({ 'Usher Door': 'S. Leah', 'Usher Front': 'S. Grace' }), true);
  assert.deepEqual(recipients(sent), ['leader-phone']);
  ({ notifier, sent } = notifierFor(docs));
  const saved = name => ({ memberName: name, duty: 'Usher Door', date: '2030-10-05', service: 'Morning' });
  await notifier.alertPlanned([saved('S. Leah'), saved('S. Grace')]);
  assert.deepEqual(recipients(sent), ['leader-phone']);
});

test('a choice saved under an older spelling follows the member through app/nameMap', async () => {
  const docs = Object.assign({ 'app/nameMap': { map: { 'S. Lea': 'S. Leah' } } }, tokens, prefsDoc('S. Lea', { newDuty: false }));
  const { notifier, sent } = notifierFor(docs);
  await notifier.alertScheduleWrite(service({}), service({ 'Usher Door': 'S. Leah' }), true);
  assert.deepEqual(sent, []);
});

test('change requests and their answers honour "Requests and answers"', async () => {
  const request = {
    name: 'S. Leah', requesterUid: 'member:S. Leah', duty: 'Usher Door', department: 'Usher Sisters', svcId: '2030-10-05_morning',
    date: '2030-10-05', service: 'Morning', note: '', status: 'pending'
  };
  const church = extra => Object.assign({
    'app/settings': { schedulerName: 'E. Joseph' },
    'app/leaderConfig': { departmentLeaders: { 'Usher Sisters': ['S. Grace'] } },
    'schedule/2030-10-05_morning': service({ 'Usher Door': 'S. Leah' })
  }, accounts, tokens, extra);
  let { notifier, sent } = notifierFor(church(prefsDoc('S. Grace', { requests: false })));
  await notifier.alertRequestCreated('r1', request);
  assert.deepEqual(recipients(sent), ['scheduler-phone'], 'the leader who turned requests off is not told');
  ({ notifier, sent } = notifierFor(church(prefsDoc('S. Leah', { requests: false }))));
  await notifier.alertRequestResolved('r1', request, Object.assign({}, request, { status: 'approved' }));
  assert.deepEqual(sent, [], 'the member who turned answers off is not told');
  ({ notifier, sent } = notifierFor(church({})));
  await notifier.alertRequestResolved('r1', request, Object.assign({}, request, { status: 'approved' }));
  assert.deepEqual(recipients(sent), ['member-phone'], 'by default the answer is sent, as before');
});

test('changes to a member\'s duties are sent only to members who chose them', async () => {
  const before = service({ 'Usher Door': 'S. Leah', 'Usher Front': 'S. Grace' });
  const after = service({ 'Usher Door': 'S. Naomi', 'Usher Front': 'S. Grace' }, { time: '11:00' });
  let { notifier, sent } = notifierFor(Object.assign({}, tokens));
  await notifier.alertScheduleWrite(before, after, true);
  assert.deepEqual(sent, [], 'off by default: nothing new is sent until a member chooses it');
  ({ notifier, sent } = notifierFor(Object.assign({}, tokens, prefsDoc('S. Leah', { dutyChanges: true }), prefsDoc('S. Grace', { dutyChanges: true }))));
  await notifier.alertScheduleWrite(before, after, true);
  assert.deepEqual(recipients(sent), ['leader-phone', 'member-phone']);
  const body = who => sent.find(message => message.tokens.includes(who)).data.body;
  assert.equal(sent[0].data.title, 'Your duty changed');
  assert.match(body('member-phone'), /^No longer on: Usher Door · Sabbath Day Morning · Saturday, October 5 at 10:00 AM$/);
  assert.match(body('leader-phone'), /^New time: Usher Front · .* at 11:00 AM$/);
});

/* ---- reminder timing ---- */

const reminderDocs = extra => Object.assign({ 'schedule/2030-10-05_morning': service({ 'Usher Door': 'S. Leah', 'Usher Front': 'S. Grace' }) }, tokens, extra);
const at = clock => () => pacificTime(clock.slice(0, 10), clock.slice(11));

test('"Day before" reminds in the 24 hours before; "Morning of" waits until 7:00 AM on the day', async () => {
  const docs = reminderDocs(prefsDoc('S. Leah', { reminderTime: 'morningOf' }));
  // The afternoon before: S. Grace (Day before, the default) is reminded, S. Leah is not yet.
  let { notifier, sent } = notifierFor(docs, at('2030-10-04T14:00'));
  await notifier.sendReminders();
  assert.deepEqual(recipients(sent), ['leader-phone']);
  // 6:00 AM on the day: still not.
  ({ notifier, sent } = notifierFor(docs, at('2030-10-05T06:00')));
  await notifier.sendReminders();
  assert.deepEqual(sent, []);
  // 7:00 AM on the day: S. Leah now, once; S. Grace was reminded already.
  ({ notifier, sent } = notifierFor(docs, at('2030-10-05T07:00')));
  await notifier.sendReminders();
  await notifier.sendReminders();
  assert.deepEqual(recipients(sent), ['member-phone']);
  assert.equal(sent[0].data.title, 'A little reminder');
  const ttl = Number(sent[0].webpush.headers.TTL);
  assert.equal(ttl, 3 * 3600, 'expires when the service starts');
});

test('"Morning of" for a service before 9:00 AM reminds the day before, never in the night', () => {
  const early = pacificTime('2030-10-05', '05:00');
  assert.equal(reminderDueAt('2030-10-05', early, 'morningOf'), early - 24 * 3600 * 1000);
  const morning = pacificTime('2030-10-05', '10:00');
  assert.equal(reminderDueAt('2030-10-05', morning, 'morningOf'), pacificTime('2030-10-05', '07:00'));
  assert.equal(reminderDueAt('2030-10-05', morning, 'dayBefore'), morning - 24 * 3600 * 1000);
});

test('a member who turned reminders off is not reminded', async () => {
  const { notifier, sent } = notifierFor(reminderDocs(prefsDoc('S. Leah', { reminder: false })), at('2030-10-04T14:00'));
  await notifier.sendReminders();
  assert.deepEqual(recipients(sent), ['leader-phone']);
});

/* ---- song reminders ---- */

test('a Presider who chose song reminders hears once when their list is not confirmed; a confirmed list sends nothing', async () => {
  const presided = extra => Object.assign({ 'schedule/2030-10-05_morning': service({ Presider: 'B. Caleb' }) }, tokens, extra);
  // Off by default.
  let { notifier, sent } = notifierFor(presided({}), at('2030-10-03T12:00'));
  await notifier.sendReminders();
  assert.deepEqual(sent, []);
  // On: two days ahead, no list yet.
  ({ notifier, sent } = notifierFor(presided(prefsDoc('B. Caleb', { songs: true })), at('2030-10-03T12:00')));
  await notifier.sendReminders();
  await notifier.sendReminders();
  assert.deepEqual(recipients(sent), ['presider-phone']);
  assert.equal(sent[0].data.title, 'Choose your songs');
  assert.match(sent[0].data.body, /not confirmed yet · Presider · Sabbath Day Morning · Saturday, October 5/);
  // A confirmed list.
  ({ notifier, sent } = notifierFor(presided(Object.assign(prefsDoc('B. Caleb', { songs: true }),
    { 'setlists/2030-10-05_morning': { songs: ['s1'], confirmedAt: 5, updatedAt: 5 } })), at('2030-10-03T12:00')));
  await notifier.sendReminders();
  assert.deepEqual(sent, []);
  // Turned off in Manage, Features (the song planner).
  ({ notifier, sent } = notifierFor(presided(Object.assign(prefsDoc('B. Caleb', { songs: true }),
    { 'app/settings': { features: { songPicker: false } } })), at('2030-10-03T12:00')));
  await notifier.sendReminders();
  assert.deepEqual(sent, []);
});
