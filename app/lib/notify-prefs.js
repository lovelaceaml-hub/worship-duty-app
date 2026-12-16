/* Notification choices, without the app around them: the kinds, their
   defaults (how alerts worked before the choices existed: the two new kinds
   off) and which kinds apply to a member. functions/notify-prefs.js keeps
   the same names and defaults; a unit test keeps the two the same. */
export const NOTIFY_TYPES = ['newDuty', 'reminder', 'dutyChanges', 'requests', 'songs'];
export const REMINDER_TIMES = ['dayBefore', 'morningOf'];
export const DEFAULT_PREFS = Object.freeze({
  newDuty: true, reminder: true, dutyChanges: false, requests: true, songs: false, reminderTime: 'dayBefore'
});

/* Saved choices with the defaults filled in. */
export function normalizePrefs(saved) {
  const source = saved && typeof saved === 'object' ? saved : {};
  const prefs = {};
  NOTIFY_TYPES.forEach(type => { prefs[type] = typeof source[type] === 'boolean' ? source[type] : DEFAULT_PREFS[type]; });
  prefs.reminderTime = REMINDER_TIMES.includes(source.reminderTime) ? source.reminderTime : DEFAULT_PREFS.reminderTime;
  return prefs;
}

/* Build the complete rules-checked document from the latest saved choices. */
export function preferenceRecord(saved, change, name, updatedAt = Date.now()) {
  return { ...normalizePrefs({ ...saved, ...change }), name, updatedAt };
}

/* When a duty's reminder is due, in the app's Pacific wall-clock ms (as
   pacificNow().wall and startsAt), for a service on `date` starting at
   `start`. Same rule as functions/notify-prefs.js reminderDueAt: "Morning
   of" is 7:00 AM on the day, unless the service starts less than two hours
   after that, which keeps the day-before reminder. */
export function reminderDueAt(date, start, reminderTime) {
  if (reminderTime === 'morningOf') {
    const morning = Date.parse(date + 'T07:00:00Z');
    if (start - morning >= 2 * 3600 * 1000) return morning;
  }
  return start - 24 * 3600 * 1000;
}

/* The kinds that apply to a member: everyone hears about their own duties;
   reminders and requests while those features are on; song reminders for
   Presiders while the song planner is on. */
export function typesFor({ presider = false, requests = true, reminders = true, songs = true } = {}) {
  return NOTIFY_TYPES.filter(type => (type !== 'reminder' || reminders) && (type !== 'requests' || requests) &&
    (type !== 'songs' || (songs && presider)));
}
