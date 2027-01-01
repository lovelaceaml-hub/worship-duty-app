/* Alerts about a member's own duties.
   - Duty changes: when the schedule gains a duty for this member since they
     last looked, or a duty they held goes to someone else, it is added to
     "Recent updates" on the My Duty tab, which gets a dot.
   - Reminder: once, in the 24 hours before each duty.
   With notifications turned on, both also show as phone notifications. When
   the server can reach the phone by push, it sends them instead, so they are
   not shown twice. */
import { fb, ensureMessaging } from '../firebase.js';
import { data, loaded, session, ui, feature, memberSignal, canonical, readJSON, writeJSON, readText, writeText, onMyDuties } from '../store.js';
import { endSession } from './session.js';
import { renderSoon } from '../render.js';
import { notice, banner, dismiss } from '../ui/banners.js';
import { dutiesOf, upcoming, serviceId, startsAt, serviceClock, isUpcoming } from '../lib/services.js';
import { shortDate, pacificNow } from '../lib/dates.js';
import { dutyName } from '../config/duties.js';
import { viewingAs } from './view-as.js';
import { wantsNotification, currentPrefs, prefsKnown, onPrefsLoaded } from './notify-prefs.js';
import { reminderDueAt } from '../lib/notify-prefs.js';

let scheduleConfirmed = false;
let pushGeneration = 0;

function notificationsAllowed() { return 'Notification' in window && Notification.permission === 'granted'; }
export function notificationsOn() { return notificationsAllowed() && readText('wds-notify') === '1'; }
// An existing token receives server push even before this page loads Messaging.
function pushActive() { return !!readText('wds-fcm-token'); }

function describe(duty, service) {
  return dutyName(duty) + ' · ' + [service.worship, service.service].filter(Boolean).join(' ') + ' · ' +
    shortDate(service.date) + ', ' + serviceClock(service);
}

async function showNotification(title, body) {
  if (!notificationsOn() || viewingAs()) return;
  const signal = memberSignal();
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    if (signal.aborted || !notificationsOn()) return;
    if (registration) { await registration.showNotification(title, { body, icon: 'icon.svg' }); return; }
  } catch (_error) { /* fall back to a page notification */ }
  if (signal.aborted || !notificationsOn()) return;
  try { new Notification(title, { body }); } catch (_error) { /* not supported */ }
}

export function recentUpdates() {
  if (viewingAs()) return [];
  const updates = readJSON('wds-alerts-' + ui.me, []);
  return Array.isArray(updates) ? updates : [];
}
export function lastDutyVisit() { return Number(readText('wds-duty-visit-' + ui.me, '0')) || 0; }
export function recordDutyVisit(through) {
  if (ui.me && !viewingAs() && through > lastDutyVisit()) writeText('wds-duty-visit-' + ui.me, String(through));
}
export function clearRecentUpdates() {
  if (viewingAs()) return;
  writeText('wds-alerts-' + ui.me, null);
  writeText('wds-unread-' + ui.me, '0');
}
export function hasNewDuties() { return !viewingAs() && Number(readText('wds-unread-' + ui.me, '0')) > 0; }
export function markDutiesSeen() {
  if (viewingAs()) return;
  writeText('wds-unread-' + ui.me, '0');
  dismiss('duties');
}

/* What a member who signs out leaves on the device about their duties. */
export function forgetDutyAlerts(name) {
  if (!name) return;
  ['wds-alerts-', 'wds-unread-', 'wds-seen-', 'wds-duty-visit-', 'wds-approved-seen-', 'wds-little-seen-', 'wds-little-cleared-'].forEach(prefix => writeText(prefix + name, null));
  const reminded = readJSON('wds-reminded', {});
  Object.keys(reminded).forEach(id => { if (id.startsWith(name + '|')) delete reminded[id]; });
  writeJSON('wds-reminded', reminded);
}

function checkNewDuties() {
  if (!ui.me || session.status !== 'verified' || viewingAs() || !scheduleConfirmed || !loaded.settings) return;
  // The member's name was fixed while they were signed in: their duties now
  // carry the new spelling, so none of this is news, and the server has
  // ended the session. They sign in again under the new name.
  if (canonical(ui.me) !== ui.me) { endSession(); return; }
  const seenKey = 'wds-seen-' + ui.me;
  const current = {};
  dutiesOf(ui.me, upcoming(data.services)).forEach(item => { current[serviceId(item.service) + '|' + item.duty] = item; });
  const seen = readJSON(seenKey, null);
  if (!Array.isArray(seen) || !feature('notifications')) {
    // First look on this device, a fresh sign-in, or alerts turned off:
    // remember what is there now without announcing it.
    writeJSON(seenKey, Object.keys(current));
    return;
  }
  const fresh = Object.keys(current).filter(id => !seen.includes(id));
  // A duty that left the list because its service started is not news; one
  // that went to someone else in a service still ahead is.
  const services = new Map(data.services.map(service => [serviceId(service), service]));
  const gone = seen.filter(id => {
    if (current[id]) return false;
    const [svc, duty] = id.split('|');
    const service = services.get(svc);
    return !!service && isUpcoming(service) && (service.assignments || {})[duty] !== ui.me;
  });
  writeJSON(seenKey, Object.keys(current));
  if (!fresh.length && !gone.length) return;
  const updates = recentUpdates();
  // Several snapshots can arrive in the same millisecond. Keep the local
  // cursor advancing even when the device clock moves backwards.
  const t = Math.max(Date.now(), (Number(updates[0]?.t) || 0) + 1, lastDutyVisit() + 1);
  fresh.forEach(id => {
    const text = describe(current[id].duty, current[id].service);
    updates.unshift({ t, serviceId: serviceId(current[id].service), dutyId: current[id].duty, change: 'added', txt: 'New duty: ' + text });
    if (!pushActive() && wantsNotification('newDuty')) showNotification('New duty for you', text);
  });
  gone.forEach(id => {
    const [svc, duty] = id.split('|');
    updates.unshift({ t, serviceId: svc, dutyId: duty, change: 'removed', txt: 'No longer on: ' + describe(duty, services.get(svc)) });
  });
  writeJSON('wds-alerts-' + ui.me, updates.slice(0, 30));
  if (!onMyDuties()) {
    writeText('wds-unread-' + ui.me, String(Number(readText('wds-unread-' + ui.me, '0')) + fresh.length + gone.length));
    // The sheep turns blue (alerts.js) and the Schedule tab shows a dot; no banner.
  }
  renderSoon();
}

export function checkReminders() {
  if (!ui.me || viewingAs() || !feature('reminders')) return;
  const now = pacificNow().wall;
  const reminded = readJSON('wds-reminded', {});
  // Week-old entries go first, so the list shrinks on days with no reminder too.
  const before = Object.keys(reminded).length;
  Object.keys(reminded).forEach(id => { if (Date.now() - reminded[id] > 7 * 24 * 3600 * 1000) delete reminded[id]; });
  const pruned = Object.keys(reminded).length < before;
  // The member's reminder time (Settings) applies here too, so a "Morning
  // of" reminder is not shown, and marked done, the day before.
  // Until the choices are read it waits; their arrival checks again.
  const reminderTime = currentPrefs().reminderTime;
  if (!prefsKnown()) return;
  const due = dutiesOf(ui.me, upcoming(data.services, now)).filter(item => {
    const id = ui.me + '|' + serviceId(item.service) + '|' + item.duty;
    const start = startsAt(item.service);
    if (reminded[id] || !(start > now && now > reminderDueAt(item.service.date, start, reminderTime))) return false;
    reminded[id] = Date.now();
    return true;
  });
  if (!due.length) { if (pruned) writeJSON('wds-reminded', reminded); return; }
  // The member's own choice (Settings) also governs this device's own alerts.
  if (wantsNotification('reminder')) due.forEach(item => { if (!pushActive()) showNotification('A little reminder', describe(item.duty, item.service)); });
  banner(due.length === 1 ? 'A little reminder: ' + describe(due[0].duty, due[0].service) : 'A little reminder: you have ' + due.length + ' duties in the next 24 hours.',
    { id: 'reminder', months: [...new Set(due.map(item => item.service.date.slice(0, 7)))] });
  writeJSON('wds-reminded', reminded);
}

onPrefsLoaded(() => checkReminders());

export function afterSignIn() {
  checkNewDuties();
  checkReminders();
  if (notificationsOn()) registerPush();
}

export function afterScheduleChange(confirmed) {
  scheduleConfirmed = confirmed;
  checkNewDuties();
  checkReminders();
}

// A restored auth session and the schedule can arrive before settings.
export function afterDutySettings() { checkNewDuties(); }

/* ---- phone push (Firebase Cloud Messaging) ---- */

export async function turnOn() {
  if (viewingAs()) return;
  const signal = memberSignal(), generation = pushGeneration;
  const current = () => !signal.aborted && generation === pushGeneration;
  const permission = await Notification.requestPermission();
  if (!current()) return;
  if (permission !== 'granted') {
    notice('Notifications are blocked for this site. Allow them in your browser settings, then try again.', true);
    renderSoon();
    return;
  }
  writeText('wds-notify', '1');
  showNotification('Notifications are on', 'You will hear about new duties and get reminders.');
  if (!await registerPush() && current()) {
    notice('Alerts show while the app is open. This device could not be set up to get them while the app is closed.', true);
  }
  renderSoon();
}

export async function turnOff() {
  writeText('wds-notify', '0');
  await unregisterPush();
  renderSoon();
}

/* True when this device can get alerts while the app is closed. The token
   document is written at every start (lastSeenAt), so one the server
   removed after a delivery problem comes back while the token still works. */
async function registerPush() {
  try {
    if (!window.FCM_VAPID_KEY || !notificationsOn() || !ui.me || viewingAs()) return false;
    const signal = memberSignal();
    const name = ui.me, uid = fb.auth.currentUser?.uid, generation = pushGeneration;
    const stillCurrent = () => !signal.aborted && generation === pushGeneration && notificationsOn() && ui.me === name && fb.auth.currentUser?.uid === uid;
    if (!await ensureMessaging() || !stillCurrent()) return false;
    const registration = await navigator.serviceWorker.ready;
    if (!stillCurrent()) return false;
    const token = await fb.getToken(fb.messaging, { vapidKey: window.FCM_VAPID_KEY, serviceWorkerRegistration: registration });
    if (!token || !stillCurrent()) return false;
    const previous = readText('wds-fcm-token');
    if (previous && previous !== token) await fb.deleteDoc(fb.doc(fb.db, 'tokens', previous)).catch(() => {});
    if (!stillCurrent()) return false;
    const now = Date.now();
    await fb.setDoc(fb.doc(fb.db, 'tokens', token), { name, updatedAt: now, lastSeenAt: now });
    if (!stillCurrent()) return false;
    writeText('wds-fcm-token', token);
    return true;
  } catch (error) {
    console.warn('Push registration failed:', error);
    return false;
  }
}

/* This device stops getting the member's alerts: on turning them off, and
   on sign-out (while the session can still delete the token). Failures are
   ignored. */
export async function unregisterPush(timeoutMs = 4000) {
  const generation = ++pushGeneration;
  const token = readText('wds-fcm-token');
  // Start both cleanups while signed in. Offline Firestore writes and
  // messaging initialization may wait indefinitely on a shared device.
  const removeRecord = token && fb.db ? fb.deleteDoc(fb.doc(fb.db, 'tokens', token)) : null;
  const stopMessaging = async () => {
    if (token && !fb.messaging) await ensureMessaging();
    if (generation === pushGeneration && fb.messaging && fb.deleteToken) await fb.deleteToken(fb.messaging);
  };
  let timer;
  try {
    const cleanup = Promise.allSettled([removeRecord, stopMessaging()]);
    const timeout = new Promise(resolve => { timer = setTimeout(resolve, timeoutMs); });
    await Promise.race([cleanup, timeout]);
  } finally {
    clearTimeout(timer);
    if (generation === pushGeneration) {
      pushGeneration++;
      writeText('wds-fcm-token', null);
      writeText('wds-fcm-name', null); // kept by earlier versions
    }
  }
}
