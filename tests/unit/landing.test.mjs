/* Where the app opens (app/lib/landing.js), given the date and time, the
   member's duties and roles, and what waits in Manage. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { openingTab, scheduleOpening, servingToday, presidingSoon, PRESIDER_DAYS, TABS } from '../../app/lib/landing.js';
import { pacificNow } from '../../app/lib/dates.js';

// 2026-12-12 is a Saturday in Pacific standard time (UTC minus 8).
const at = (date, time) => pacificNow(new Date(date + 'T' + time + ':00-08:00'));
const SAT = '2026-12-12';
const services = [
  { date: SAT, time: '09:00', service: 'Morning', assignments: { Presider: 'Paul Kim', Sermon: 'Ana Lee' } },
  { date: SAT, time: '15:00', service: 'Afternoon', assignments: { Presider: 'Ana Lee', 'Closing Prayer': 'Paul Kim' } },
  { date: '2026-12-15', time: '19:30', service: 'Evening', assignments: { Presider: 'Dan Cho', Sermon: 'Eve Park' } },
  { date: '2026-12-19', time: '09:00', service: 'Morning', assignments: { Presider: 'Eve Park' } }
];
const rule = (member, now, extra = {}) => openingTab(Object.assign({ member, services, now: now.wall, today: now.today }, extra));

test('serving today, before the service: My Duties', () => {
  const now = at(SAT, '07:00');
  assert.deepEqual(rule('Ana Lee', now, { songs: true, manager: true, waiting: 4, lastTab: 'manage' }),
    { tab: 'my', service: SAT + '_morning', reason: 'serving-today' });
});

test('serving today, during the service (within three hours): still My Duties', () => {
  assert.equal(rule('Ana Lee', at(SAT, '10:30')).tab, 'my');
  assert.equal(servingToday('Ana Lee', services, at(SAT, '10:30').wall, SAT).service, 'Morning');
});

test('after today\'s last duty has ended, the next rules apply', () => {
  const now = at(SAT, '18:30'); // Afternoon started 15:00, ended 18:00
  assert.equal(servingToday('Paul Kim', services, now.wall, SAT), null);
  assert.equal(rule('Paul Kim', now, { lastTab: 'schedule' }).tab, 'schedule');
});

test('a Presider within three days with songs not confirmed: Presider, on that service', () => {
  const now = at(SAT, '20:00');
  assert.deepEqual(rule('Dan Cho', now, { songs: true }), { tab: 'songs', service: '2026-12-15_evening', reason: 'songs-to-confirm' });
});

test('confirmed songs, no Presider tab, or more than three days away: not Presider', () => {
  const now = at(SAT, '20:00');
  assert.equal(rule('Dan Cho', now, { songs: true, confirmed: id => id === '2026-12-15_evening' }).tab, 'my');
  assert.equal(rule('Dan Cho', now, { songs: false }).tab, 'my');
  assert.equal(presidingSoon('Eve Park', services, now.wall, SAT), null, '7 days ahead');
  assert.equal(PRESIDER_DAYS, 3);
  assert.equal(presidingSoon('Eve Park', services, at('2026-12-16', '08:00').wall, '2026-12-16').date, '2026-12-19');
});

test('a leader with items waiting: Manage; with none: their last tab', () => {
  const now = at('2026-12-14', '12:00');
  assert.deepEqual(rule('Zed Ray', now, { manager: true, waiting: 2 }), { tab: 'manage', service: '', reason: 'needs-you' });
  assert.equal(rule('Zed Ray', now, { manager: true, waiting: 0, lastTab: 'schedule' }).tab, 'schedule');
  assert.equal(rule('Zed Ray', now, { manager: false, waiting: 2 }).tab, 'my', 'waiting items count only for leaders');
});

test('the last tab, when it is still open to them, else My Duties', () => {
  const now = at('2026-12-14', '12:00');
  assert.equal(rule('Zed Ray', now, { lastTab: 'schedule' }).reason, 'last-tab');
  assert.equal(rule('Zed Ray', now, { lastTab: '' }).tab, 'my');
  assert.equal(rule('Zed Ray', now, { lastTab: 'manage', manager: false }).tab, 'my');
  assert.equal(rule('Zed Ray', now, { lastTab: 'songs', songs: false }).tab, 'my');
  assert.equal(rule('Zed Ray', now, { lastTab: 'nonsense' }).tab, 'my');
  assert.deepEqual(TABS, ['schedule', 'my', 'songs', 'manage']);
});

test('the rules go in order: today, then songs, then Manage', () => {
  // Dan presides Tuesday and serves nothing today; with items waiting in Manage too.
  assert.equal(rule('Dan Cho', at(SAT, '20:00'), { songs: true, manager: true, waiting: 5 }).tab, 'songs');
  assert.equal(rule('Dan Cho', at(SAT, '20:00'), { songs: true, confirmed: () => true, manager: true, waiting: 5 }).tab, 'manage');
});

test('Schedule on a service day opens on today', () => {
  assert.deepEqual(scheduleOpening(services, at(SAT, '07:00').wall, SAT), { date: SAT, service: SAT + '_morning', serviceDay: true, started: false });
  // Morning under way ("Now", first 20 minutes).
  assert.equal(scheduleOpening(services, at(SAT, '09:10').wall, SAT).service, SAT + '_morning');
  // Morning past its 20 minutes: the Afternoon, still today.
  assert.equal(scheduleOpening(services, at(SAT, '10:00').wall, SAT).service, SAT + '_afternoon');
  // Afternoon in progress, nothing later today: still today, marked started.
  assert.deepEqual(scheduleOpening(services, at(SAT, '16:00').wall, SAT), { date: SAT, service: SAT + '_afternoon', serviceDay: true, started: true });
});

test('Schedule on other days opens on the next service', () => {
  assert.deepEqual(scheduleOpening(services, at('2026-12-14', '12:00').wall, '2026-12-14'), { date: '2026-12-15', service: '2026-12-15_evening', serviceDay: false, started: false });
  assert.deepEqual(scheduleOpening(services, at(SAT, '19:00').wall, SAT).date, '2026-12-15', 'today\'s services ended');
  assert.equal(scheduleOpening([], at(SAT, '12:00').wall, SAT).service, '');
});
