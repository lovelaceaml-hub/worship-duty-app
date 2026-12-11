/* Where the app opens: the rules alone, without the screen, so they can be
   checked outside a browser. app/services/landing.js applies them.

   A service "has not ended" while it is still to start or in progress (three
   hours from its start, the same window the song planner uses). `now` is a
   Pacific wall time (pacificNow().wall) and `today` its Pacific date. */
import { isUpcoming, isInProgress, isNow, serviceId, byStart, startsAt } from './services.js';
import { addDays } from './dates.js';

/* How many days ahead a Presider is sent to plan songs they have not
   confirmed. */
export const PRESIDER_DAYS = 3;

/* The tabs a member can be left on. */
export const TABS = ['schedule', 'my', 'songs', 'manage'];

const notEnded = (service, now) => isUpcoming(service, now) || isInProgress(service, now);
const serves = (member, service) => !!member && Object.values(service.assignments || {}).includes(member);
const valid = services => (services || []).filter(service => Number.isFinite(startsAt(service))).sort(byStart);

/* The member's first service today that has not ended, or null. */
export function servingToday(member, services, now, today) {
  return valid(services).find(service => service.date === today && serves(member, service) && notEnded(service, now)) || null;
}

/* The member's next Presider service within PRESIDER_DAYS days that has not
   ended, or null. */
export function presidingSoon(member, services, now, today) {
  if (!member) return null;
  const last = addDays(today, PRESIDER_DAYS);
  return valid(services).find(service => service.date >= today && service.date <= last &&
    (service.assignments || {}).Presider === member && notEnded(service, now)) || null;
}

/* The opening tab, by the first rule that holds:
   1. the member serves today and that service has not ended: My Duties;
   2. they preside within three days and the songs are not confirmed: Presider
      (and that service's song list opens);
   3. they lead and something waits for them in Manage: Manage;
   4. else the tab they last used on this device, or My Duties.
   `songs` says the Presider tab is on for them (signed in, song planner
   on); `confirmed(id)` whether a service's songs are confirmed; `manager`
   whether they may open Manage, and `waiting` how many items wait there;
   `lastTab` the device's last tab. Returns { tab, service, reason }. */
export function openingTab({ member, services = [], now, today, songs = false, confirmed = () => false, manager = false, waiting = 0, lastTab = '' }) {
  const serving = servingToday(member, services, now, today);
  if (serving) return { tab: 'my', service: serviceId(serving), reason: 'serving-today' };
  const presiding = songs ? presidingSoon(member, services, now, today) : null;
  if (presiding && !confirmed(serviceId(presiding))) return { tab: 'songs', service: serviceId(presiding), reason: 'songs-to-confirm' };
  if (manager && waiting > 0) return { tab: 'manage', service: '', reason: 'needs-you' };
  const usable = TABS.includes(lastTab) && (lastTab !== 'manage' || manager) && (lastTab !== 'songs' || songs);
  return { tab: usable ? lastTab : 'my', service: '', reason: usable ? 'last-tab' : 'default' };
}

/* Where the Schedule opens. On a service day (a service today that has not
   ended) it opens on today: the service under way or next today, else the
   one still in progress. Otherwise on the next service. Returns
   { date, service, serviceDay, started } where `started` says the service
   is past its first 20 minutes, which the Schedule lists only with past
   services shown. */
export function scheduleOpening(services, now, today) {
  const list = valid(services);
  const todays = list.filter(service => service.date === today && notEnded(service, now));
  if (todays.length) {
    const pick = todays.filter(service => isNow(service, now)).pop() || todays.find(service => isUpcoming(service, now)) || todays[todays.length - 1];
    return { date: today, service: serviceId(pick), serviceDay: true, started: !isUpcoming(pick, now) && !isNow(pick, now) };
  }
  const next = list.find(service => isUpcoming(service, now));
  return next ? { date: next.date, service: serviceId(next), serviceDay: false, started: false } : { date: '', service: '', serviceDay: false, started: false };
}
