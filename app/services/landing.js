/* Opening on the most useful thing. When the app opens (not at every tab
   change) it picks the tab by the rules in lib/landing.js, then puts the
   member where it matters on that tab:
   - Schedule: today on a service day (Week and Month; Month selects today),
     else the next service, scrolled just below the header;
   - Manage: the "Needs you" section, or the first item that waits;
   - My Duties: the next duty, never past a Today card at the top;
   - Presider: the song list of the service within three days.
   It never takes over: a deep link (an address with a #fragment or ?tab=)
   keeps its own place, and once the member taps, types, swipes or scrolls,
   nothing moves by itself until the app is opened again (or someone signs
   in again). The last tab is kept per device.

   render.js calls openingTab(inApp) before choosing the screen and landed(view)
   after drawing it. */
import { data, session, ui, loaded, feature, readText, writeText } from '../store.js';
import { renderSoon } from '../render.js';
import { pacificNow } from '../lib/dates.js';
import { openingTab as choose, scheduleOpening, presidingSoon, TABS } from '../lib/landing.js';
import { serviceId } from '../lib/services.js';
import { canManageAnyDepartment } from './access.js';
import { attentionCounts } from './attention.js';
import { getSetlist, isConfirmed } from '../presider/data.js';

const LAST_TAB = 'wds-last-tab';
/* How long the choice may wait for the song lists, when a Presider's songs
   decide it. */
const SONGS_WAIT = 1500;

/* A link to a tab (?tab=schedule) opens that tab; any other deep link
   (#join=…) keeps the usual first tab, for its own screen to act on. */
const linkTab = (() => {
  try { return new URLSearchParams(location.search).get('tab') || ''; } catch (_error) { return ''; }
})();
const deepLink = !!linkTab || (() => { try { return !!location.hash; } catch (_error) { return false; } })();

let decided = false, linked = deepLink, touched = false, place = null, readySince = 0, recorded = readText(LAST_TAB, '');

/* Any tap, key, wheel or swipe inside the app (the tabs show) counts as the
   member taking over. The sign-in and passcode screens do not count. */
function inApp() {
  const nav = document.querySelector('nav.tabs');
  return !!nav && !nav.hidden;
}
['pointerdown', 'keydown', 'wheel', 'touchmove'].forEach(type => document.addEventListener(type, () => {
  if (!inApp()) return;
  touched = true;
  place = null;
}, { capture: true, passive: true }));

function ready() {
  if (!ui.me) return false;
  if (session.status === 'offline') return true;
  return session.status === 'verified' && loaded.schedule && loaded.settings;
}

/* Before the screen is chosen: pick the opening tab once. */
export function openingTab(shown) {
  // Signing out and in again is opening the app afresh (a ?tab= link
  // still holds; an invite link has done its work).
  if (session.status === 'signedOut') { decided = false; linked = linked || !!linkTab; touched = false; place = null; readySince = 0; return; }
  if (decided || !shown) return;
  if (touched || linked) {
    if (linked && TABS.includes(linkTab)) ui.tab = linkTab;
    decided = true;
    linked = false;
    return;
  }
  const now = pacificNow();
  const services = data.services;
  const verified = session.status === 'verified';
  // While a saved member's schedule shows and the app connects, only "you
  // serve today" can be decided; the rest waits for the sign-in.
  if (!ready()) {
    if (session.status !== 'loading' || !ui.me || !services.length) return;
    const early = choose({ member: ui.me, services, now: now.wall, today: now.today });
    if (early.reason === 'serving-today') apply(early, now);
    return;
  }
  const songs = verified && feature('songPicker');
  const presiding = songs ? presidingSoon(ui.me, services, now.wall, now.today) : null;
  if (presiding && !getSetlist(serviceId(presiding))) {
    readySince = readySince || Date.now();
    const left = SONGS_WAIT - (Date.now() - readySince);
    if (left > 0) { setTimeout(renderSoon, left + 20); return; }
  }
  const manager = verified && canManageAnyDepartment();
  apply(choose({
    member: ui.me, services, now: now.wall, today: now.today, songs,
    confirmed: id => isConfirmed(getSetlist(id)),
    manager, waiting: manager ? attentionCounts().total : 0,
    lastTab: readText(LAST_TAB, '')
  }), now);
}

/* A returning member's first paint waits for the choice: until the sign-in
   and the schedule have arrived (or HOLD_MAX passed), render.js draws a
   quiet "Opening" state instead of whatever tab happens to be set, so the
   Schedule does not flash before My Duties. */
const HOLD_MAX = 3000;
let holdSince = 0;
export function holding() {
  if (decided || touched || linked || !ui.me) return false;
  if (session.status !== 'loading' && session.status !== 'verified') return false;
  holdSince = holdSince || Date.now();
  const left = HOLD_MAX - (Date.now() - holdSince);
  if (left <= 0) return false;
  setTimeout(renderSoon, left + 20);
  return true;
}

function apply(choice, now) {
  decided = true;
  ui.tab = choice.tab;
  ui.account = '';
  place = { tab: choice.tab, service: choice.service };
  if (choice.tab === 'songs') { ui.songService = choice.service; ui.songNav = true; }
  if (choice.tab === 'schedule') {
    const opening = scheduleOpening(data.services, now.wall, now.today);
    place.service = opening.service;
    // A service today past its first 20 minutes is listed with past
    // services only: show those, and pick today, so Month still opens there.
    if (opening.serviceDay && opening.started) {
      ui.showPast = true;
      Object.assign(ui.schedule, { chosen: true, month: opening.date.slice(0, 7), date: opening.date, service: opening.service });
    }
  }
}

/* The height the sticky header and tab bar cover at the top. */
function topInset() {
  let inset = 0;
  document.querySelectorAll('.header, nav.tabs').forEach(el => {
    const style = getComputedStyle(el);
    if (el.hidden || !['sticky', 'fixed'].includes(style.position)) return;
    const box = el.getBoundingClientRect();
    if (box.top <= 1 && box.bottom < innerHeight / 2) inset = Math.max(inset, box.bottom);
  });
  return inset;
}

/* Scroll so `el` sits just below the header, at once, and only when it is
   not already in the upper part of the screen. `keep` (the Schedule's
   Week/Month switch) stays on screen: the page never scrolls past it. */
function bringUp(el, keep = null) {
  if (!el) return;
  const inset = topInset();
  const top = el.getBoundingClientRect().top;
  if (top >= inset && top <= innerHeight * 0.55) return;
  let by = top - inset - 12;
  if (keep) by = Math.min(by, keep.getBoundingClientRect().top - inset - 8);
  if (by <= 0 && top >= inset) return;
  window.scrollTo({ top: Math.max(0, scrollY + by), behavior: 'instant' });
}

function target(view, tab, service) {
  const q = selector => view.querySelector(selector);
  if (tab === 'schedule') {
    const id = service ? CSS.escape(service) : '';
    return (id && q('.sch-card[data-service="' + id + '"]')) || q('.sch-day-panel') || q('[data-act="schedule-date"][aria-pressed="true"]');
  }
  if (tab === 'manage') {
    if (!(attentionCounts().total > 0)) return null;
    const section = q('[data-needs-you], .manage-queue, .manage-feature');
    if (section) return section;
    const item = q('.department-pill.is-danger, .department-pill.is-warn, [data-attention]');
    return item ? item.closest('.department-row, .card, section') || item : null;
  }
  if (tab === 'my') {
    // A Today card at the top is where My Duties opens: stay on it.
    if (q('.today-card, [data-today-card], [data-today]')) return null;
    return q('.duty-next') || q('.duty-item');
  }
  return null;
}

/* After the screen is drawn: remember the tab, and put the opening tab in
   place once. */
export function landed(view) {
  if (!decided) return;
  const tab = ui.account ? 'my' : ui.tab;
  if (tab !== recorded) { recorded = tab; writeText(LAST_TAB, tab); }
  if (!place) return;
  const { tab: where, service } = place;
  if (tab !== where || touched) { place = null; return; }
  place = null;
  // After the entrance frame, so the layout is final.
  requestAnimationFrame(() => {
    if (touched || ui.tab !== where) return;
    bringUp(target(view, where, service), where === 'schedule' ? view.querySelector('.sch-switch') : null);
  });
}
