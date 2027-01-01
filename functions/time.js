'use strict';

/* Dates and times in Pacific time, the church's time zone. */

const TIME_ZONE = 'America/Los_Angeles';
// Usual start times since 2026-09-12, as in app/config/duties.js.
const DEFAULT_TIMES = Object.freeze({ 'Early Morning': '05:00', Morning: '10:00', Afternoon: '14:30', Evening: '19:30' });
const DAY_MS = 24 * 60 * 60 * 1000;
const PACIFIC_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const LONG_DATE = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });

/* A syntactically valid string can still roll into the following month. */
function isCalendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}

/* Sheet, calendar and generated services must agree with app/lib/services.js
   and the external song ingest, including punctuation at label boundaries. */
function serviceId(date, label) {
  return date + '_' + String(label || '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

/* Today's Pacific date (or `date`'s), as YYYY-MM-DD. */
function pacificDate(date = new Date(Date.now())) {
  const parts = PACIFIC_DATE.formatToParts(date);
  const value = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}`;
}

/* A date (YYYY-MM-DD) moved by a number of days, read at noon UTC so no time zone can change the day. */
function addDays(iso, days) {
  const date = new Date(iso + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

const PACIFIC_PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit'
});

/* How far Pacific wall-clock time is from UTC at an instant, in ms. */
function pacificOffset(instant) {
  const parts = {};
  PACIFIC_PARTS.formatToParts(new Date(instant)).forEach(part => { parts[part.type] = part.value; });
  return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second) - instant;
}

/* A Pacific date and HH:MM time as epoch milliseconds, daylight saving
   included. The offset is taken at the time itself, not at the same wall
   clock in UTC: on the Sundays the clocks change, an early-morning time is
   on the other side of the change from that UTC instant. */
function pacificTime(dateIso, time) {
  const [year, month, day] = dateIso.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const wallClock = Date.UTC(year, month - 1, day, hour, minute, 0);
  const guess = wallClock - pacificOffset(wallClock);
  return wallClock - pacificOffset(guess);
}

/* A service's start time as "HH:MM": its own when it is a real clock time,
   else its label's usual time. Reminders, alerts, the calendar feed and the
   public schedule all read it this way, as the app does (app/lib/services.js
   startTime), so "9:30" or "25:00" never means one time here and another
   there. */
function startClock(service) {
  const own = typeof service?.time === 'string' ? service.time : '';
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(own) ? own : (Object.hasOwn(DEFAULT_TIMES, service?.service) ? DEFAULT_TIMES[service.service] : '12:00');
}

/* A service's start, using its label's usual time when it has none. NaN
   without a valid date. */
function serviceStart(service) {
  if (!isCalendarDate(service?.date)) return NaN;
  return pacificTime(service.date, startClock(service));
}

/* Whether a service has started by `now` (epoch milliseconds). A service
   without a valid date has not. */
function hasStarted(service, now = Date.now()) {
  const start = serviceStart(service);
  return Number.isFinite(start) && start <= now;
}

/* "Wednesday, July 1" */
function longDate(iso) {
  const date = new Date(iso + 'T12:00:00Z');
  return Number.isNaN(date.getTime()) ? 'Invalid Date' : LONG_DATE.format(date);
}

/* "9:00 AM" */
function clockTime(time) {
  if (!/^([01]?\d|2[0-3]):[0-5]\d$/.test(time)) return '';
  const [hours, minutes] = time.split(':');
  const hour = parseInt(hours, 10);
  return (hour % 12 || 12) + ':' + minutes + ' ' + (hour >= 12 ? 'PM' : 'AM');
}

module.exports = { isCalendarDate, serviceId, TIME_ZONE, DEFAULT_TIMES, DAY_MS, addDays, pacificDate, pacificTime, startClock, serviceStart, hasStarted, longDate, clockTime };
