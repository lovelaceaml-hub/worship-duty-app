/* The header's right-hand icons and the bottom sheet the app shares
   (index.html, .header-tools):
   - #search-open (ui/search.js), then a Settings gear that opens Settings.
     Nothing else sits in the header.
   - The sheet: "Recent activity", opened from inside Little Assistant
     (screens/manage/plan-assistant.js), with the member's duty changes,
     their change requests, for leaders the requests waiting for them, and
     What's new in the app (whats-new.js). It only reads what the app
     already keeps (notifications.js, data.requests). The same sheet shows
     "Filters" when the Schedule's Filter chip is tapped on a phone: the
     screen hands over its own filter controls (phoneFilters below). */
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

let openSheet = ''; // 'activity', 'filters' or ''
const providers = [];
let onLeave = null; // called when a row in Recent activity goes to another page

/* A screen's own phone filters: `draw` returns their markup while the
   screen shows them in this sheet, else ''. */
export function phoneFilters(draw) { providers.push(draw); }
function provided() {
  for (const draw of providers) {
    const markup = String(draw() || '');
    if (markup) return markup;
  }
  return '';
}

/* The Schedule's Filter chip opens the sheet on a phone; `focus` is a
   selector inside it to focus once it shows. */
export function openFilters(focus = '') {
  if (!inApp || !provided()) return;
  show('filters');
  const target = focus && dialog && dialog.querySelector(focus);
  if (target) target.focus();
}

/* Recent activity, from Little Assistant. `leave` runs when a row there
   goes to another page, so the assistant can close behind it. */
export function openRecentActivity({ leave = null } = {}) {
  if (!inApp) return;
  onLeave = leave;
  show('activity');
}

/* Something in Recent activity the member has not seen yet: new duty
   changes, or What's new not yet opened. */
export const activityUnseen = () => !!ui.me && (hasNewDuties() || whatsNewUnread());

let dialog = null;
let inApp = false;
let shownMarkup = '';

const all = selector => document.querySelectorAll(selector);

/* Fill the icons drawn in the static header. */
function drawIcons(root = document) {
  root.querySelectorAll('[data-icon]:empty').forEach(el => { el.outerHTML = String(icon(el.dataset.icon)); });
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
    onLeave = null;
    dialog.querySelector('.ux-sheet-body').replaceChildren();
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

function filters() {
  const own = provided();
  return own ? html`<div class="ux-options is-own">${raw(own)}</div>` : '';
}

function fill() {
  if (!openSheet || !dialog) return;
  dialog.querySelector('#ux-sheet-title').textContent = openSheet === 'activity' ? 'Recent activity' : 'Filters';
  dialog.dataset.sheet = openSheet;
  const markup = String(openSheet === 'activity' ? activity() : filters());
  if (markup === shownMarkup) return;
  shownMarkup = markup;
  replaceMarkup(dialog.querySelector('.ux-sheet-body'), markup, { keep: true });
}

let unreadAtOpen = false;

function show(name) {
  const el = sheet();
  openSheet = name;
  if (name === 'activity') { unreadAtOpen = whatsNewUnread(); markWhatsNewSeen(); }
  fill();
  if (!el.open) el.showModal();
}

/* Called with every header paint (ui/header.js). */
export function paintHeaderTools(appShown) {
  inApp = appShown && !!ui.me;
  drawIcons();
  all('[data-slot="header-settings"]').forEach(button => { button.hidden = !inApp || draftOnly; });
  if (!inApp && dialog && dialog.open) dialog.close();
  queueSync();
}

/* An open sheet follows the screen: after each redraw of #view it is
   redrawn, and the Filters sheet closes once the screen has no phone
   filters (a wider window, another page). */
let queued = 0;
function queueSync() {
  if (queued) return;
  queued = requestAnimationFrame(() => {
    queued = 0;
    if (!inApp) document.documentElement.removeAttribute('data-header-compact');
    if (openSheet === 'filters' && !provided() && dialog) dialog.close();
    else fill();
  });
}

const view = document.getElementById('view');
if (view && 'MutationObserver' in window) {
  new MutationObserver(queueSync).observe(view, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-pressed', 'selected', 'hidden'] });
}

defineActions({
  'header-sheet-close': { public: true, run: () => { if (dialog && dialog.open) dialog.close(); } }
});

/* A row that goes to another page closes the sheet, and the assistant
   behind it; "Try it" on the assistant only closes the sheet. */
document.addEventListener('click', event => {
  if (!dialog || !dialog.open) return;
  const target = event.target.closest && event.target.closest('.ux-sheet :is([data-act="tab"], [data-act="whats-new-try"])');
  if (!target) return;
  const leave = onLeave;
  dialog.close();
  if (leave && target.dataset.item !== 'assistant') leave();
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
