'use strict';

/* Each member's notification choices, in notifyPrefs/{memberId} (written by
   the app, Settings, Notifications; app/services/notify-prefs.js keeps the
   same names and defaults, and a unit test keeps the two the same):
     name          the member's name when saved (read through app/nameMap)
     newDuty       a duty assigned to them
     reminder      the reminder before each duty
     dutyChanges   a duty taken off them, or a service of theirs moved to
                   another time
     requests      answers to their change requests; for leaders and the
                   scheduler, new requests too
     songs         Presiders: their song list is not confirmed yet
     reminderTime  'dayBefore' (in the 24 hours before) or 'morningOf'
                   (7:00 AM Pacific on the day)
   A member with no document, or a choice not saved, gets the default, which
   is how alerts worked before these choices existed: the two new kinds
   (dutyChanges, songs) are off until a member turns them on. */
const { pacificTime } = require('./time.js');
const { canonicalName } = require('./names.js');

const TYPES = Object.freeze(['newDuty', 'reminder', 'dutyChanges', 'requests', 'songs']);
const REMINDER_TIMES = Object.freeze(['dayBefore', 'morningOf']);
const DEFAULT_PREFS = Object.freeze({
  newDuty: true, reminder: true, dutyChanges: false, requests: true, songs: false, reminderTime: 'dayBefore'
});
// "Morning of" sends at this Pacific time on the service's day. A service
// that starts less than MORNING_LEAD after it (an Early Morning service) is
// reminded the day before instead, so no reminder comes in the night.
const MORNING_CLOCK = '07:00';
const MORNING_LEAD = 2 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;

/* Saved choices with the defaults filled in; anything malformed reads as
   the default. */
function normalizePrefs(saved) {
  const source = saved && typeof saved === 'object' ? saved : {};
  const prefs = {};
  TYPES.forEach(type => { prefs[type] = typeof source[type] === 'boolean' ? source[type] : DEFAULT_PREFS[type]; });
  prefs.reminderTime = REMINDER_TIMES.includes(source.reminderTime) ? source.reminderTime : DEFAULT_PREFS.reminderTime;
  return prefs;
}

/* When a duty's reminder becomes due, as epoch ms, for a service on `date`
   starting at `start`. */
function reminderDueAt(date, start, reminderTime) {
  if (reminderTime === 'morningOf') {
    const morning = pacificTime(date, MORNING_CLOCK);
    if (start - morning >= MORNING_LEAD) return morning;
  }
  return start - DAY_MS;
}

/* Every saved choice, by the member's current spelling. Two documents for
   one name (a rename) keep the one saved last. */
async function loadPrefs(db, nameMap) {
  const byName = {};
  const snapshot = await db.collection('notifyPrefs').get();
  snapshot.forEach(document => {
    const data = document.data() || {};
    const name = canonicalName(data.name, nameMap);
    if (!name) return;
    const current = byName[name];
    if (current && Number(current.updatedAt || 0) > Number(data.updatedAt || 0)) return;
    byName[name] = data;
  });
  const prefsOf = name => normalizePrefs(byName[name]);
  return { prefsOf, wants: (name, type) => prefsOf(name)[type] === true };
}

module.exports = { TYPES, REMINDER_TIMES, DEFAULT_PREFS, MORNING_CLOCK, normalizePrefs, reminderDueAt, loadPrefs };
