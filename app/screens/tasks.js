/* Tasks (the header's checklist button, top right): the one place for what
   needs the member, what waits on their leader, updates, notices and past
   requests, in sections that fold like a list of threads. On this page the
   header shows search in place of the Tasks button (ui/header.js).
   It reads only what the app already keeps: cover asks and swaps
   (ui/cover-card.js, ui/swap-inbox.js), the member's change requests,
   their duty updates (services/notifications.js) and what Little would
   flag (services/alerts.js). */
import { html } from '../html.js';
import { defineActions } from '../actions.js';
import { data, ui, canonical, feature, onMemberChange } from '../store.js';
import { draftOnly } from '../preview.js';
import { render as redraw } from '../render.js';
import { incomingAsks } from '../services/cover.js';
import { incomingSwaps, sentSwaps } from '../services/swaps.js';
import { viewingAs } from '../services/view-as.js';
import { coverCards } from '../ui/cover-card.js';
import { swapInbox } from '../ui/swap-inbox.js';
import { statusChip } from '../ui/components.js';
import { icon } from '../ui/icons.js';
import { allAlerts, followAlert } from '../services/alerts.js';
import { recentUpdates, hasNewDuties } from '../services/notifications.js';
import { canManageAnyDepartment, canResolveRequest } from '../services/access.js';
import { shownStatus } from '../lib/requests.js';
import { shortDate, addDays, todayISO } from '../lib/dates.js';
import { dutyName } from '../config/duties.js';
import { whatsNewUnread, markWhatsNewSeen } from '../ui/whats-new.js';

/* Something on the Tasks page the member has not dealt with or seen: the
   header button's dot. */
export const tasksDot = () => !!ui.me && (allAlerts().length > 0 || hasNewDuties() || whatsNewUnread() || incomingAsks().length > 0 || (feature('swaps') && incomingSwaps().length > 0));

const folded = new Set();
onMemberChange(() => folded.clear());
const byNewest = (a, b) => (b.createdAt || 0) - (a.createdAt || 0);
const when = t => new Date(Number(t)).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

function section(key, title, count, body) {
  const open = !folded.has(key);
  return html`<section class="tk-group" data-key="${key}">
    <button type="button" class="tk-head" data-act="tasks-fold" data-key="${key}" aria-expanded="${open}">
      <span>${title}${count ? html` · ${count}` : ''}</span>${icon('chevron-down', { className: 'tk-chevron' })}
    </button>
    ${open ? html`<div class="tk-body">${body}</div>` : ''}
  </section>`;
}

function requestRow(request, withName) {
  return html`<li class="tk-row"><span class="tk-copy"><strong>${withName ? request.name + ' · ' : ''}${dutyName(request.duty)}</strong>
    <small>${request.date ? shortDate(request.date) : ''}${request.service ? ' · ' + request.service : ''}${request.note ? ' · ' + request.note : ''}</small></span>
    ${statusChip(shownStatus(request, data.services, canonical))}</li>`;
}

export function render() {
  const since = addDays(todayISO(), -30);
  const status = request => shownStatus(request, data.services, canonical);
  const mine = viewingAs() ? [] : data.requests.filter(request => request.name === ui.me && String(request.date || '') >= since).sort(byNewest);
  const waiting = mine.filter(request => status(request) === 'pending');
  const past = mine.filter(request => status(request) !== 'pending');
  const toAnswer = !draftOnly && canManageAnyDepartment()
    ? data.requests.filter(request => request.name !== ui.me && status(request) === 'pending' && canResolveRequest(request)).sort(byNewest) : [];
  const covers = incomingAsks();
  const incoming = feature('swaps') ? incomingSwaps() : [];
  const sent = feature('swaps') ? sentSwaps() : [];
  const awaitingLeader = sent.filter(swap => swap.status === 'accepted');
  const awaitingPartner = sent.filter(swap => swap.status !== 'accepted');
  const alerts = allAlerts();
  const updates = recentUpdates().slice(0, 12);
  const needs = covers.length + incoming.length + toAnswer.length;

  const parts = [
    section('needs', 'Needs you', needs, needs ? html`${coverCards(covers)}${swapInbox(incoming, [])}
      ${toAnswer.length ? html`<p class="tk-label">Requests to answer</p><ul class="tk-list">${toAnswer.slice(0, 8).map(request => requestRow(request, true))}</ul>
        <button type="button" class="try-pill" data-act="tasks-follow" data-target="manage">Open Manage <span aria-hidden="true">→</span></button>` : ''}`
      : html`<p class="tk-empty">Nothing needs you right now.</p>`),
    awaitingPartner.length ? section('partner', 'Waiting on a teammate', awaitingPartner.length, swapInbox([], awaitingPartner)) : '',
    section('waiting', 'Waiting on your leader', waiting.length + awaitingLeader.length, waiting.length || awaitingLeader.length
      ? html`${swapInbox([], awaitingLeader)}<ul class="tk-list">${waiting.map(request => requestRow(request, false))}</ul>`
      : html`<p class="tk-empty">No change requests waiting.</p>`),
    section('updates', 'Updates', updates.length, updates.length
      ? html`<ul class="tk-list">${updates.map(update => html`<li class="tk-row"><span class="tk-copy"><strong>${update.txt}</strong><small>${when(update.t)}</small></span></li>`)}</ul>`
      : html`<p class="tk-empty">Changes to your duties show up here.</p>`),
    section('notices', 'Notices', alerts.length, html`<ul class="tk-list">
      ${alerts.map(alert => html`<li class="tk-row"><span class="tk-copy"><strong>${alert.text}</strong><small>${alert.label}</small></span>
        <button type="button" class="try-pill" data-act="tasks-follow" data-target="${alert.target}">${alert.action}</button></li>`)}
      <li class="tk-row"><span class="tk-copy"><strong>What's new in the app</strong><small>The December 2026 look and features</small></span>
        <button type="button" class="try-pill" data-act="account" data-view="whats-new">Open</button></li>
    </ul>`),
    section('history', 'History', past.length, past.length
      ? html`<ul class="tk-list">${past.map(request => requestRow(request, false))}</ul>`
      : html`<p class="tk-empty">Your answered requests from the last 30 days show up here.</p>`)
  ];
  return html`<div class="tasks-page">${parts}</div>`;
}

/* Opening the page counts as seeing What's new. */
export function mounted() { markWhatsNewSeen(); }

defineActions({
  'tasks-fold': {
    public: true,
    run: el => {
      const key = el.dataset.key;
      if (folded.has(key)) folded.delete(key); else folded.add(key);
      redraw();
    }
  },
  'tasks-follow': { run: el => followAlert(el.dataset.target) }
});
