/* The icon group at the top right of the header (index.html, .header-tools):
   - History, "Recent activity": a sheet with the member's duty changes, the
     answers to their change requests, for leaders recent requests to
     answer, and What's new in the app (whats-new.js). It only reads what
     the app already keeps (notifications.js, data.requests).
   - Sliders, "View options": shown only while the screen has filters. On a
     phone a screen hands over its own filter controls (viewOptions below),
     so the Schedule's Filter chip and this button open one and the same
     sheet, and Manage's departments switch lives only here. Otherwise the
     sheet holds copies of the screen's filter controls (department, past
     services, Manage's departments and sort), which run the screen's own
     actions; the copies follow the screen after every redraw.
   - More (⋯): opens the side menu, as the menu button on the left does.
   #search-open goes first in the same group. */
import { html, raw } from '../html.js';
import { defineActions } from '../actions.js';
import { data, ui, canonical } from '../store.js';
import { draftOnly } from '../preview.js';
import { icon } from './icons.js';
import { statusChip } from './components.js';
import { replaceMarkup } from './replace.js';
import { recentUpdates, hasNewDuties } from '../services/notifications.js';
import { canManageAnyDepartment, canResolveRequest } from '../services/access.js';
import { shownStatus } from '../lib/requests.js';
import { shortDate, addDays, todayISO } from '../lib/dates.js';
import { dutyName } from '../config/duties.js';
import { whatsNewSection, whatsNewUnread, markWhatsNewSeen } from './whats-new.js';

/* The screen's filter controls, as the screens draw them. */
const FILTERS = [
  '#view select[data-change="department-filter"]',
  '#view [data-act="toggle-past"]',
  '#view .manage-switch',
  '#view select[data-change="department-sort"]'
];

let openSheet = ''; // 'activity', 'options' or ''
const providers = [];

/* A screen's own phone filters: `draw` returns their markup while the
   screen shows them in this sheet, else ''. */
export function viewOptions(draw) { providers.push(draw); }
function provided() {
  for (const draw of providers) {
    const markup = String(draw() || '');
    if (markup) return markup;
  }
  return '';
}

/* The Schedule's Filter chip opens the same sheet; `focus` is a selector
   inside it to focus once it shows. */
export function openViewOptions(focus = '') {
  if (!inApp) return;
  show('options');
  const target = focus && dialog && dialog.querySelector(focus);
  if (target) target.focus();
}
let dialog = null;
let inApp = false;
let shownMarkup = '';

const all = selector => document.querySelectorAll(selector);

/* Fill the icons drawn in the static header. */
function drawIcons(root = document) {
  root.querySelectorAll('[data-icon]:empty').forEach(el => { el.outerHTML = String(icon(el.dataset.icon)); });
}

function filterControls() {
  return FILTERS.map(selector => document.querySelector(selector)).filter(el => el && el.offsetParent !== null);
}

/* ---- the sheet ---- */

function sheet() {
  if (dialog) return dialog;
  dialog = document.createElement('dialog');
  dialog.className = 'ux-sheet';
  dialog.setAttribute('aria-labelledby', 'ux-sheet-title');
  dialog.innerHTML = '<div class="ux-sheet-head"><h2 id="ux-sheet-title"></h2>' +
    '<button type="button" class="header-icon ux-sheet-close" data-act="header-sheet-close" aria-label="Close"><span data-icon="close"></span></button></div>' +
    '<div class="ux-sheet-body"></div>';
  drawIcons(dialog);
  dialog.addEventListener('close', () => {
    openSheet = '';
    shownMarkup = '';
    dialog.querySelector('.ux-sheet-body').replaceChildren();
    syncButtons();
  });
  // A tap on the dimmed page around the sheet closes it.
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  document.body.append(dialog);
  return dialog;
}

function when(t) {
  return new Date(Number(t)).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function requestRow(request, withName) {
  const who = withName ? request.name + ' · ' : '';
  return html`<li class="ux-row"><span class="ux-row-copy"><strong>${who}${dutyName(request.duty)}</strong>
    <small>${request.date ? shortDate(request.date) : ''}${request.service ? ' ' + request.service : ''}</small></span>
    ${statusChip(shownStatus(request, data.services, canonical))}</li>`;
}

function activity() {
  const parts = [];
  const updates = recentUpdates().slice(0, 8);
  if (updates.length) {
    parts.push(html`<section class="ux-group" aria-labelledby="ux-duty-changes"><h3 class="ux-label" id="ux-duty-changes">Your duties</h3>
      <ul class="ux-list">${updates.map(update => html`<li class="ux-row"><span class="ux-row-copy"><strong>${update.txt}</strong><small>${when(update.t)}</small></span></li>`)}</ul></section>`);
  }
  const since = addDays(todayISO(), -30);
  const byNewest = (a, b) => (b.createdAt || 0) - (a.createdAt || 0);
  const mine = data.requests.filter(request => request.name === ui.me && String(request.date || '') >= since).sort(byNewest).slice(0, 6);
  if (mine.length) {
    parts.push(html`<section class="ux-group" aria-labelledby="ux-my-requests"><h3 class="ux-label" id="ux-my-requests">Your change requests</h3>
      <ul class="ux-list">${mine.map(request => requestRow(request, false))}</ul></section>`);
  }
  if (!draftOnly && canManageAnyDepartment()) {
    const theirs = data.requests.filter(request => request.name !== ui.me && String(request.date || '') >= since && canResolveRequest(request))
      .sort(byNewest).slice(0, 6);
    if (theirs.length) {
      parts.push(html`<section class="ux-group" aria-labelledby="ux-team-requests"><h3 class="ux-label" id="ux-team-requests">Requests to you</h3>
        <ul class="ux-list">${theirs.map(request => requestRow(request, true))}</ul>
        <button type="button" class="ux-sheet-link" data-act="tab" data-tab="manage">Open Manage</button></section>`);
    }
  }
  if (!parts.length) parts.push(html`<p class="ux-empty">Nothing new yet. Changes to your duties and answers to your requests show up here.</p>`);
  // What's new in the app sits last; it is first while unread.
  parts[unreadAtOpen ? 'unshift' : 'push'](whatsNewSection());
  return html`${parts}`;
}

function options() {
  const own = provided();
  if (own) return html`<div class="ux-options is-own">${raw(own)}</div>`;
  const controls = filterControls();
  if (!controls.length) return html`<p class="ux-empty">This page has no view options.</p>`;
  const copies = controls.map(el => {
    const copy = el.cloneNode(true);
    copy.removeAttribute('id');
    copy.querySelectorAll('[id]').forEach(child => child.removeAttribute('id'));
    if (copy.tagName === 'SELECT') {
      // The chosen option, even when the member changed it without a redraw.
      Array.from(copy.options).forEach((option, index) => { option.toggleAttribute('selected', index === el.selectedIndex); });
    }
    copy.classList.add('ux-option');
    return copy.outerHTML;
  });
  return html`<div class="ux-options">${copies.map(markup => html`<div class="ux-option-row">${raw(markup)}</div>`)}</div>`;
}

function fill() {
  if (!openSheet || !dialog) return;
  dialog.querySelector('#ux-sheet-title').textContent = openSheet === 'activity' ? 'Recent activity' : 'View options';
  dialog.dataset.sheet = openSheet;
  const markup = String(openSheet === 'activity' ? activity() : options());
  if (markup === shownMarkup) return;
  shownMarkup = markup;
  replaceMarkup(dialog.querySelector('.ux-sheet-body'), markup, { keep: true });
}

let unreadAtOpen = false;

function show(name) {
  const el = sheet();
  openSheet = name;
  if (name === 'activity') { unreadAtOpen = whatsNewUnread(); markWhatsNewSeen(); paintActivityDot(); }
  fill();
  if (!el.open) el.showModal();
  syncButtons();
}

function syncButtons() {
  all('[data-act="header-sheet"]').forEach(button => {
    button.setAttribute('aria-expanded', button.dataset.sheet === openSheet ? 'true' : 'false');
  });
}

/* History carries a dot for new duty changes, or What's new not yet seen. */
function paintActivityDot() {
  all('[data-act="header-sheet"][data-sheet="activity"]').forEach(button => {
    const fresh = inApp && (hasNewDuties() || whatsNewUnread());
    button.classList.toggle('has-dot', fresh);
    button.setAttribute('aria-label', fresh ? 'Recent activity, new' : 'Recent activity');
  });
}

/* Called with every header paint (ui/header.js). */
export function paintHeaderTools(appShown) {
  inApp = appShown && !!ui.me;
  drawIcons();
  all('[data-slot="header-tool"]:not([data-sheet="options"])').forEach(button => { button.hidden = !inApp; });
  paintActivityDot();
  if (!inApp && dialog && dialog.open) dialog.close();
  queueSync();
}

/* The View options button follows the screen: after each redraw of #view,
   it shows only when the screen has filters, and an open sheet is redrawn. */
let queued = 0;
function queueSync() {
  if (queued) return;
  queued = requestAnimationFrame(() => {
    queued = 0;
    const has = inApp && (!!provided() || filterControls().length > 0);
    if (!inApp) document.documentElement.removeAttribute('data-header-compact');
    all('[data-act="header-sheet"][data-sheet="options"]').forEach(button => { button.hidden = !has; });
    document.documentElement.toggleAttribute('data-view-options', has);
    if (openSheet === 'options' && !has && dialog) dialog.close();
    else fill();
  });
}

const view = document.getElementById('view');
if (view && 'MutationObserver' in window) {
  new MutationObserver(queueSync).observe(view, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-pressed', 'selected', 'hidden'] });
}

defineActions({
  // ui/header.js opens the side menu for More, as for the menu button.
  'header-more': { public: true, run: () => {} },
  'header-sheet': { public: true, run: el => { if (inApp) show(el.dataset.sheet === 'options' ? 'options' : 'activity'); } },
  'header-sheet-close': { public: true, run: () => { if (dialog && dialog.open) dialog.close(); } }
});

/* The sheet's own copies run the screen's actions; going to another tab
   closes it. */
document.addEventListener('click', event => {
  if (!dialog || !dialog.open) return;
  if (event.target.closest && event.target.closest('.ux-sheet :is([data-act="tab"], [data-act="whats-new-try"])')) dialog.close();
});

/* ---- compact header on scroll ----
   Past the top of the page html[data-header-compact] is set: on a phone the
   header shrinks and turns frosted (styles/ux-chrome.css), and section
   labels pin under it. Back at the top it grows again. One passive
   listener, read once per frame. */
let ticking = false;
function onScroll() {
  ticking = false;
  const y = Math.max(0, window.scrollY);
  const root = document.documentElement;
  const compact = root.hasAttribute('data-header-compact');
  // A little slack, so it does not flicker on the boundary.
  if (!compact && y > 24) root.setAttribute('data-header-compact', '');
  else if (compact && y < 8) root.removeAttribute('data-header-compact');
  root.toggleAttribute('data-scrolled', y > 40);
}
window.addEventListener('scroll', () => {
  if (ticking) return;
  ticking = true;
  requestAnimationFrame(onScroll);
}, { passive: true });
