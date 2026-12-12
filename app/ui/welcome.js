/* What's new: one card, shown once to each member on this device after
   sign-in, that sums up the new look and features in a few lines. "Learn
   more" opens the What's new page (screens/whats-new-page.js); "Got it"
   (or Escape, or a tap outside) closes it for good. Settings has a row to
   see the page again.
   The device keeps who has seen it under wds-welcome-seen, a map of member
   to the version they saw. "*" there means everyone on this device (the
   browser tests set it, so the card does not cover the screens they
   check). Raise VERSION when the card's news changes. */
import { html } from '../html.js';
import { defineActions } from '../actions.js';
import { ui, readJSON, writeJSON } from '../store.js';
import { goTo } from '../render.js';
import { viewingAs } from '../services/view-as.js';
import { icon } from './icons.js';

const KEY = 'wds-welcome-seen';
const VERSION = '2026-12';
const SHEEP = 'assets/sheep/white.webp?v=DEV';

/* The card's summary: a few short lines, each with a soft color. */
const HIGHLIGHTS = [
  ['lavender', 'A calmer, cleaner look across the app'],
  ['peach', 'My Duty as a timeline, with a color for each service'],
  ['mint', 'Your own color, and Little the sheep to help'],
  ['sky', 'Swipe from the left to open the menu anywhere']
];

let dialog = null, member = '';

function seen(name) {
  const map = readJSON(KEY, {});
  return !!(map && (map['*'] || map[name] === VERSION));
}

function markSeen(name) {
  const map = readJSON(KEY, {}) || {};
  map[name] = VERSION;
  writeJSON(KEY, map);
}

function markup() {
  return html`<div class="wn-card">
    <div class="wn-hero" aria-hidden="true">
      <span class="wn-glow"></span>
      <span class="wn-sparkles"><i></i><i></i><i></i><i></i><i></i><i></i></span>
      <span class="wn-bounce"><img class="wn-sheep" src="${SHEEP}" alt="" width="84" height="84"></span>
      <span class="wn-shadow"></span>
      <span class="wn-hi">Hi!</span>
    </div>
    <h2 id="wn-title" class="wn-title">What's new</h2>
    <ul class="wn-list">${HIGHLIGHTS.map(([color, text]) => html`<li><span class="wn-dot" data-pastel="${color}" aria-hidden="true"></span>${text}</li>`)}</ul>
    <div class="wn-actions">
      <button type="button" class="wn-more" data-act="welcome-more">Learn more ${icon('chevron-right')}</button>
      <button type="button" class="primary wn-done" data-act="welcome-done">Got it</button>
    </div>
  </div>`;
}

function open() {
  member = ui.me;
  dialog = document.createElement('dialog');
  dialog.className = 'welcome wn';
  dialog.setAttribute('aria-labelledby', 'wn-title');
  dialog.innerHTML = String(markup());
  dialog.addEventListener('cancel', event => { event.preventDefault(); finish(); });
  // A tap on the dim area around the card closes it too.
  dialog.addEventListener('click', event => { if (event.target === dialog) finish(); });
  document.body.append(dialog);
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
  dialog.querySelector('.wn-done').focus();
}

function close() {
  if (!dialog) return;
  if (dialog.open && typeof dialog.close === 'function') dialog.close();
  dialog.remove();
  dialog = null;
}

function finish() {
  if (member) markSeen(member);
  close();
}

/* Called after every draw. `active`: a verified member is in the app. */
export function syncWelcome(active) {
  if (!active || !ui.me || viewingAs()) { if (dialog) close(); return; }
  if (dialog) { if (member !== ui.me) close(); return; }
  if (!seen(ui.me)) open();
}

/* The Settings row that opens the What's new page. */
export function welcomeRow() {
  return html`<section class="settings-group"><h3 class="settings-label">Getting started</h3>
    <div class="settings-card">
      <button type="button" class="settings-row is-link" data-act="account" data-view="whats-new">
        <span class="icon-tile" aria-hidden="true"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l2.2 5.3L20 9l-4.4 3.8L17 18.5 12 15.6 7 18.5l1.4-5.7L4 9l5.8-.7z"/></svg></span>
        <span class="row-text"><span class="row-name">What's new</span><span class="row-detail">The new look and features</span></span>
        ${icon('chevron-right', { className: 'row-chevron' })}
      </button>
    </div>
  </section>`;
}

defineActions({
  'welcome-done': () => finish(),
  'welcome-more': () => { finish(); goTo('my', { account: 'whats-new' }); }
});
