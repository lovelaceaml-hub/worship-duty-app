/* A member's serving, read only from the schedule and their own requests
   and swaps: the numbers, the year's days and the small insights on the
   Your serving page (screens/serving.js). Nothing is made up: a number the
   data cannot give is left out.
   Streaks count weeks (Sunday to Saturday) with at least one duty served.
   A week with no services in the schedule at all does not break a streak,
   and the week in progress only adds to the current streak once its duty
   is served. */
import { dutiesOf, startsAt, startTime } from './services.js';
import { addDays, shortDate } from './dates.js';
import { dutyName } from '../config/duties.js';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const dayOfWeek = iso => new Date(iso + 'T12:00:00Z').getUTCDay();
/* The Sunday that starts the week of `iso`. */
export const weekOf = iso => addDays(iso, -dayOfWeek(iso));

function partOfDay(service) {
  const hour = Number(startTime(service).slice(0, 2));
  return hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : 'Evening';
}

/* The most common value and its share: ['Usher Door', 0.4]. */
function top(values) {
  const counts = new Map();
  values.forEach(value => counts.set(value, (counts.get(value) || 0) + 1));
  let best = null, most = 0;
  counts.forEach((count, value) => { if (count > most) { best = value; most = count; } });
  return best == null ? null : [best, most / values.length, most];
}

const percent = share => Math.round(share * 100) + '%';

/* Weeks served in a row, newest first: the longest run, and the run that
   reaches the current week (or the week before, while this week's duty is
   still to come). */
function streaks(servedWeeks, serviceWeeks, thisWeek) {
  const served = new Set(servedWeeks);
  const anyService = new Set(serviceWeeks);
  const weeks = Array.from(new Set(servedWeeks.concat(serviceWeeks))).sort();
  let longest = 0, run = 0;
  weeks.forEach(week => {
    if (served.has(week)) longest = Math.max(longest, ++run);
    else if (anyService.has(week) && week < thisWeek) run = 0;
  });
  let current = 0;
  let week = served.has(thisWeek) ? thisWeek : addDays(thisWeek, -7);
  const first = weeks[0] || thisWeek;
  while (week >= first) {
    if (served.has(week)) current++;
    else if (anyService.has(week)) break;
    week = addDays(week, -7);
  }
  return { longest, current };
}

/* Everything the page shows for `member`, as of `today` (a Pacific date)
   and `wall` (pacificNow().wall). */
export function servingStats({ member, services = [], requests = [], swaps = [], today, wall }) {
  const year = today.slice(0, 4);
  const mine = dutiesOf(member, services);
  const done = mine.filter(item => startsAt(item.service) <= wall);
  const thisYear = done.filter(item => item.service.date.slice(0, 4) === year);
  const ahead = mine.filter(item => startsAt(item.service) > wall);

  const days = {};
  const day = date => (days[date] = days[date] || { count: 0, duties: [], asked: false, swapped: false });
  thisYear.forEach(item => {
    const cell = day(item.service.date);
    cell.count++;
    cell.duties.push(dutyName(item.duty) + ', ' + item.service.service);
  });
  const own = list => list.filter(item => item && (item.name === member || item.partnerName === member));
  const inYear = item => String(item.date || '').slice(0, 4) === year && String(item.date) <= today;
  const asked = own(requests).filter(item => item.name === member && item.type !== 'swap' && inYear(item));
  asked.filter(item => item.status === 'approved' || item.status === 'completed').forEach(item => { day(item.date).asked = true; });
  const swapped = own(swaps).filter(item => item.status === 'approved' && inYear(item));
  swapped.forEach(item => { day(item.date).swapped = true; });

  const pastServices = services.filter(service => startsAt(service) <= wall && /^\d{4}-\d{2}-\d{2}$/.test(service.date || ''));
  const { longest, current } = streaks(done.map(item => weekOf(item.service.date)), pastServices.map(service => weekOf(service.date)), weekOf(today));
  const departments = Array.from(new Set(thisYear.map(item => item.department.name))).sort();
  const serviceCount = new Set(thisYear.map(item => item.service.date + '|' + item.service.service)).size;

  const insights = [];
  const duty = top(thisYear.map(item => dutyName(item.duty)));
  if (duty) insights.push({ label: 'Most served', value: duty[0] + ' · ' + percent(duty[1]) });
  const part = top(thisYear.map(item => partOfDay(item.service)));
  if (part) insights.push({ label: 'Favourite time of day', value: part[0] + ' · ' + percent(part[1]) });
  const weekday = top(thisYear.map(item => WEEKDAYS[dayOfWeek(item.service.date)]));
  if (weekday && thisYear.length > 1) insights.push({ label: 'Usual day', value: weekday[0] });
  const month = top(thisYear.map(item => item.service.date.slice(5, 7)));
  if (month && new Set(thisYear.map(item => item.service.date.slice(5, 7))).size > 1) {
    insights.push({ label: 'Busiest month', value: MONTHS[Number(month[0]) - 1] + ' · ' + month[2] + (month[2] === 1 ? ' duty' : ' duties') });
  }
  const next = ahead[0] || null;
  if (next) insights.push({ label: 'Next duty', value: shortDate(next.service.date) + ' · ' + dutyName(next.duty) });
  if (asked.length) insights.push({ label: 'Changes asked', value: asked.length + ' this year' });
  if (swapped.length) insights.push({ label: 'Swaps', value: swapped.length + ' this year' });

  return {
    year,
    dutyCount: thisYear.length,
    serviceCount,
    longestStreak: longest,
    currentStreak: current,
    departments,
    days,
    next: next ? { date: next.service.date, duty: dutyName(next.duty), service: next.service.service } : null,
    insights,
    hasHistory: done.length > 0
  };
}

/* The year as weeks of days, for the heatmap: [{ date, col, row }] from
   January 1 to December 31, columns starting on the Sunday of January 1. */
export function yearGrid(year) {
  const first = year + '-01-01';
  const start = weekOf(first);
  const out = [];
  for (let date = first; date.slice(0, 4) === year; date = addDays(date, 1)) {
    const offset = Math.round((Date.parse(date + 'T12:00:00Z') - Date.parse(start + 'T12:00:00Z')) / 86400000);
    out.push({ date, col: Math.floor(offset / 7), row: offset % 7 });
  }
  return out;
}

/* 0 for none, then 1 to 4 by the number of duties that day. */
export function level(count) {
  return count <= 0 ? 0 : Math.min(4, count);
}
