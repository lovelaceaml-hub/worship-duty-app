/* The first-run welcome: three full-screen cards with Little, shown the
   first time a member signs in on this device. It shows their real next
   duty, what Little's colour means, and where to mark days they cannot
   serve. Done or Skip (or Escape) ends it for good on this device for that
   member; Settings has a row to see it again.
   The device keeps who has seen it under wds-welcome-seen, a map of member
   to time. "*" there means everyone on this device (the browser tests set
   it, so the welcome does not cover the screens they check). */
import { html } from '../html.js';
import { defineActions } from '../actions.js';
import { data, ui, loaded, readJSON, writeJSON } from '../store.js';
import { goTo } from '../render.js';
import { dutyName } from '../config/duties.js';
import { dutiesOf, serviceClock } from '../lib/services.js';
import { longDate } from '../lib/dates.js';
import { viewingAs } from '../services/view-as.js';
import { isCurrent } from './components.js';

const KEY = 'wds-welcome-seen';
const SHEEP = 'assets/sheep/white.webp?v=DEV';
const COUNT = 3;

let dialog = null, at = 0, member = '', again = false;

function seen(name) {
  const map = readJSON(KEY, {});
  return !!(map && (map['*'] || map[name]));
}

function markSeen(name) {
  const map = readJSON(KEY, {}) || {};
  map[name] = Date.now();
  writeJSON(KEY, map);
}

function nextDuty() {
  const [first] = dutiesOf(member, data.services.filter(isCurrent));
  if (!first) {
    return loaded.schedule || data.services.length
      ? html`<p class="welcome-duty-empty">No duties yet</p><p class="welcome-duty-note">They show up in My Duties as soon as one is assigned to you.</p>`
      : html`<p class="welcome-duty-empty">Looking for your next duty…</p>`;
  }
  const { service, duty } = first;
  return html`<p class="welcome-duty-name">${dutyName(duty)}</p>
    <p class="welcome-duty-when">${longDate(service.date)}</p>
    <p class="welcome-duty-note">${[service.worship, service.service, serviceClock(service)].filter(Boolean).join(' · ')}</p>`;
}

function markup() {
  return html`<div class="welcome-top">
      <button type="button" class="welcome-skip" data-act="welcome-skip">Skip</button>
    </div>
    <div class="welcome-viewport">
      <div class="welcome-track">
        <section class="welcome-card" aria-labelledby="welcome-title-0">
          <img class="welcome-sheep" src="${SHEEP}" alt="" width="112" height="112">
          <h2 id="welcome-title-0" class="welcome-title">Here's your next duty</h2>
          <div class="welcome-duty" data-welcome-duty>${nextDuty()}</div>
        </section>
        <section class="welcome-card" aria-labelledby="welcome-title-1">
          <span class="welcome-little" aria-hidden="true"><span class="welcome-ring"></span><img class="welcome-sheep" src="${SHEEP}" alt="" width="112" height="112"></span>
          <h2 id="welcome-title-1" class="welcome-title">Tap Little when it changes colour</h2>
          <p class="welcome-copy">Little is the sheep floating at the bottom right, just above the tabs. Drag it anywhere that suits you. When something needs you, it turns a colour. Tap it to see what is waiting, or to ask a question.</p>
        </section>
        <section class="welcome-card" aria-labelledby="welcome-title-2">
          <img class="welcome-sheep" src="${SHEEP}" alt="" width="112" height="112">
          <h2 id="welcome-title-2" class="welcome-title">Mark days you can't serve</h2>
          <p class="welcome-copy">Your leader plans around the days you mark, so you are not given a duty you cannot make.</p>
          <button type="button" class="ghost welcome-availability" data-act="welcome-availability">Open Availability</button>
        </section>
      </div>
    </div>
    <div class="welcome-foot">
      <div class="welcome-dots" aria-hidden="true">${Array.from({ length: COUNT }, (_, index) => html`<span class="welcome-dot"></span>`)}</div>
      <p class="sr-only" data-welcome-step aria-live="polite"></p>
      <button type="button" class="primary welcome-next" data-act="welcome-next">Next</button>
    </div>`;
}

function show(index) {
  if (!dialog) return;
  at = Math.max(0, Math.min(COUNT - 1, index));
  dialog.style.setProperty('--at', at);
  dialog.dataset.step = String(at);
  dialog.setAttribute('aria-labelledby', 'welcome-title-' + at);
  dialog.querySelectorAll('.welcome-card').forEach((card, index) => {
    card.inert = index !== at;
    card.classList.toggle('is-current', index === at);
  });
  dialog.querySelectorAll('.welcome-dot').forEach((dot, index) => dot.classList.toggle('is-on', index === at));
  dialog.querySelector('[data-welcome-step]').textContent = 'Card ' + (at + 1) + ' of ' + COUNT;
  const next = dialog.querySelector('.welcome-next');
  const last = at === COUNT - 1;
  next.textContent = last ? 'Done' : 'Next';
}

/* A quick sideways swipe moves one card. */
function watchSwipe(area) {
  let start = null;
  area.addEventListener('pointerdown', event => { start = { x: event.clientX, y: event.clientY, at: Date.now() }; });
  area.addEventListener('pointercancel', () => { start = null; });
  area.addEventListener('pointerup', event => {
    if (!start) return;
    const dx = event.clientX - start.x, dy = event.clientY - start.y, quick = Date.now() - start.at < 800;
    start = null;
    if (!quick || Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy) * 1.3) return;
    show(at + (dx < 0 ? 1 : -1));
  });
}

function open() {
  member = ui.me;
  dialog = document.createElement('dialog');
  dialog.className = 'welcome';
  dialog.innerHTML = String(markup());
  dialog.addEventListener('cancel', event => { event.preventDefault(); finish(); });
  document.body.append(dialog);
  watchSwipe(dialog.querySelector('.welcome-viewport'));
  show(0);
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
  dialog.querySelector('.welcome-next').focus();
}

function close() {
  if (!dialog) return;
  if (dialog.open && typeof dialog.close === 'function') dialog.close();
  dialog.remove();
  dialog = null;
  again = false;
}

function finish() {
  if (member) markSeen(member);
  close();
}

/* Called after every draw. `active`: a verified member is in the app. */
export function syncWelcome(active) {
  if (!active || !ui.me || viewingAs()) { if (dialog) close(); return; }
  if (dialog) {
    if (member !== ui.me) close();
    else {
      const slot = dialog.querySelector('[data-welcome-duty]');
      const markupNow = String(nextDuty());
      if (slot && slot.innerHTML !== markupNow) slot.innerHTML = markupNow;
    }
    return;
  }
  if (again || !seen(ui.me)) open();
}

/* The Settings row that shows the welcome again. */
export function welcomeRow() {
  return html`<section class="settings-group"><h3 class="settings-label">Getting started</h3>
    <div class="settings-card">
      <button type="button" class="settings-row is-link" data-act="welcome-again">
        <span class="icon-tile" aria-hidden="true"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM10 8.5l5 3.5-5 3.5z"/></svg></span>
        <span class="row-text"><span class="row-name">Show the welcome again</span><span class="row-detail">A quick tour with Little</span></span>
        <svg class="row-chevron" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>
      </button>
    </div>
  </section>`;
}

defineActions({
  'welcome-next': () => (at === COUNT - 1 ? finish() : show(at + 1)),
  'welcome-skip': () => finish(),
  'welcome-availability': () => { finish(); goTo('my', { account: 'availability' }); },
  'welcome-again': () => { if (dialog) return; again = true; open(); }
});
