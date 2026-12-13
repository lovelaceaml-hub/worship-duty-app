/* My Duties, shown as the My Duty tab (dutyView below, drawn by
   schedule/calendar.js): the signed-in member's duties. It opens straight
   on the duty cards, "This week" then later in the month, each one opening
   in place to show the team, Add to calendar, Can't make it, Swap and (for
   a Presider) the song plan. Cover asks, swap offers and requests still
   waiting sit above them as compact rows, only while something waits. The
   duties already served (where the app shows past services) follow under
   "Earlier" as grey rows. A duty stays upcoming until 20 minutes after its
   service starts, shown as "Now" meanwhile.
   "Can't make it" opens a bottom sheet (ui/sheet.js) that sends a change
   request; the member stays on the duty until a leader answers and can
   withdraw the request while it waits. Past requests, the changes since the
   last visit, recent updates and the availability link follow the list. */
import { html, raw, plural } from '../html.js';
import { defineActions } from '../actions.js';
import { data, session, ui, feature, canonical, loaded, onMemberChange } from '../store.js';
import { render as redraw, renderSoon, goTo } from '../render.js';
import { banner } from '../ui/banners.js';
import { syncSheet } from '../ui/sheet.js';
import { dutyGroups, statusChip, empty, isCurrent, nowTag } from '../ui/components.js';
import { dutiesOf, serviceId, serviceClock, isUpcoming, isNow, isSpotlit, startsAt, startTime } from '../lib/services.js';
import { longDate, dayOfMonth, weekdayShort, shortDate, monthName, addDays, todayISO } from '../lib/dates.js';
import { openRequestFor, shownStatus } from '../lib/requests.js';
import { sendRequest, withdrawRequest } from '../services/requests.js';
import { recentUpdates, clearRecentUpdates, lastDutyVisit, recordDutyVisit, turnOn, turnOff } from '../services/notifications.js';
import { canEditSongsFor, onlyDepartment } from '../services/access.js';
import { dutyName } from '../config/duties.js';
import { viewingAs } from '../services/view-as.js';
import { getSetlist, isDraftSetlist } from '../presider/data.js';
import { songLine } from '../presider/catalog.js';
import { swapInbox, swapButton } from '../ui/swap-inbox.js';
import { coverCards } from '../ui/cover-card.js';
import { icon } from '../ui/icons.js';
import { reducedMotion } from '../ui/transitions.js';
import { scheduleAt } from './schedule/index.js';
import { servicePastel } from '../lib/pastel.js';
import { isFeast } from '../lib/worship.js';

const phone = matchMedia('(max-width: 640px)');
phone.addEventListener('change', renderSoon);
let visit = null;

/* The row opened or closed in the last draw (its chevron turns and its
   details rise). The mark lasts one draw. */
let turned = '';

/* Where focus goes after the next draw, when the control that had it is
   gone (a row's details opening). */
let focusNext = '';

onMemberChange(() => { turned = ''; syncSheet(''); });

const NOTE_ICON = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 17.5V6l10-2.5v11.5M9 17.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM19 15a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z"/></svg>';
const CHEVRON = String(icon('chevron-down', { className: 'duty-chevron' }));
const PAST_CHEVRON = String(icon('chevron-right', { className: 'duty-chevron' }));

/* ---- calendar link (the full controls live in Settings) ---- */

function calendarUrl(scheme) {
  return scheme + '//' + location.host + '/ics/' + encodeURIComponent(canonical(ui.me));
}

/* ---- songs ---- */

function songState(id) {
  const setlist = getSetlist(id);
  if (!setlist) return null;
  const count = (setlist.songs || []).length;
  const confirmedAt = setlist.confirmedAt || 0, updatedAt = setlist.updatedAt || 0;
  return { count, confirmed: !!(count && confirmedAt && confirmedAt >= updatedAt), changed: !!(count && confirmedAt && confirmedAt < updatedAt) };
}

/* The one name for opening the song planner from My Duties. */
function songLabel(id) {
  const state = songState(id);
  return state && state.confirmed && !isDraftSetlist(id) ? 'See your songs' : 'Plan your songs';
}

/* Where a Presider's songs stand, for the chip on their duty. */
function songStatus(id) {
  const state = songState(id);
  if (!state || !state.count) return 'No songs yet';
  const songs = plural(state.count, 'song');
  if (isDraftSetlist(id)) return songs + ' · draft';
  if (state.confirmed) return 'Songs confirmed';
  return songs + (state.changed ? ', confirm again' : ', not confirmed');
}

function presides(item) {
  return item.duty === 'Presider' && feature('songPicker');
}

/* The songs of a service, from its real setlist: the presider sees theirs
   as they stand, everyone else only once confirmed. Otherwise the choir
   song, where the member may see it. */
function songText(item) {
  const id = serviceId(item.service);
  const setlist = getSetlist(id);
  const state = songState(id);
  if (setlist && state && state.count && (presides(item) || (state.confirmed && !isDraftSetlist(id)))) {
    const titles = setlist.songs.map(songLine).filter(Boolean);
    // Until the song list has loaded, the Presider's chip says how many.
    if (titles.length) return titles.join(', ');
  }
  const only = onlyDepartment();
  if (feature('choirSong') && item.service.choirSong && (!only || only === 'Worship')) return 'Choir · ' + item.service.choirSong;
  return '';
}

function songRow(item) {
  const text = songText(item);
  return text ? html`<p class="duty-song">${raw(NOTE_ICON)}<span>${text}</span></p>` : '';
}

/* ---- change requests ---- */

function requestKey(item) { return serviceId(item.service) + ':' + item.duty; }

/* The request being written for this duty, if it is this member's. A draft
   left by someone else on this device is never shown. */
function draftFor(key) {
  const draft = ui.requestDraft;
  return draft && draft.owner === ui.me && draft.key === key ? draft : null;
}

function openRequest(item) {
  return openRequestFor(data.requests, data.services, serviceId(item.service), item.duty, ui.me);
}

function pending(item) {
  return feature('changeRequests') ? openRequest(item) : null;
}

/* A duty flagged for the member's leader after they marked the day off. */
function flagged(item) {
  const flag = (item.service.needsReplacement || {})[item.duty];
  if (!flag) return false;
  return canonical(flag.memberName) === ui.me || (!!flag.memberUid && !!session.user && flag.memberUid === session.user.uid);
}

function canAsk(item) {
  return feature('changeRequests') && isUpcoming(item.service) && !openRequest(item) && !flagged(item);
}

/* The duty a draft is for, while it is still this member's and still to
   come. */
function cantMakeIt(item) {
  if (!canAsk(item)) return '';
  return html`<button type="button" class="duty-pill duty-ask" data-act="request-open" data-key="${requestKey(item)}"
    aria-label="Can't make it: ${dutyName(item.duty)}, ${shortDate(item.service.date)}, ${serviceClock(item.service)}">Can't make it</button>`;
}

function draftItem() {
  const draft = ui.requestDraft;
  if (!draft || draft.owner !== ui.me || !feature('changeRequests')) return null;
  const item = dutiesOf(ui.me, data.services.filter(isUpcoming)).find(entry => requestKey(entry) === draft.key);
  return item && (draft.busy || canAsk(item)) ? item : null;
}

/* Each reason chip writes a short line at the start of the note, which the
   member can keep, change or add to. "Other" leaves the note to them. */
const REASONS = [
  ['Traveling', 'I will be traveling.'],
  ['Work', 'I have work at that time.'],
  ['Not feeling well', 'I am not feeling well.'],
  ['Other', '']
];

function withReason(note, reason) {
  let rest = String(note || '');
  REASONS.forEach(([, line]) => { if (line && rest.startsWith(line)) rest = rest.slice(line.length).trimStart(); });
  const line = (REASONS.find(([name]) => name === reason) || [])[1] || '';
  return line ? line + (rest ? ' ' + rest : '') : rest;
}

function sheetMarkup(item, draft) {
  const key = requestKey(item);
  const department = item.department ? item.department.name : 'your department';
  return html`<form class="request-sheet" data-act="request-send" data-key="${key}" data-service="${serviceId(item.service)}" data-duty="${item.duty}">
    <span class="sheet-grabber" aria-hidden="true"></span>
    <h2 class="sheet-title" id="request-sheet-title">Can't make ${dutyName(item.duty)}?</h2>
    <p class="sheet-sub">${longDate(item.service.date)} · ${item.service.service} · ${serviceClock(item.service)}</p>
    <p class="sheet-label" id="request-reason-label">Reason</p>
    <div class="reason-chips" role="group" aria-labelledby="request-reason-label">
      ${REASONS.map(([name]) => html`<button type="button" class="reason-chip" data-act="request-reason" data-reason="${name}" aria-pressed="${draft.reason === name}">${name}</button>`)}
    </div>
    <label class="sr-only" for="request-note">Add a note for your leader (optional)</label>
    <textarea id="request-note" class="sheet-note" data-input="request-note" rows="3" maxlength="500" placeholder="Add a note for your leader (optional)">${draft.note}</textarea>
    <p class="sheet-hint">${department} leaders find someone else. You stay on this duty until they answer.</p>
    <button type="submit" class="sheet-send"${draft.busy ? ' disabled' : ''}>${draft.busy ? 'Sending…' : 'Send request'}</button>
    <button type="button" class="sheet-cancel" data-act="request-cancel" data-key="${key}">Cancel</button>
  </form>`;
}

function closeDraft() {
  ui.requestDraft = null;
  redraw();
}

function drawSheet() {
  const item = draftItem();
  if (!item) {
    if (ui.requestDraft && ui.requestDraft.owner === ui.me && !ui.requestDraft.busy) ui.requestDraft = null;
    syncSheet('');
    return;
  }
  const key = requestKey(item);
  syncSheet(sheetMarkup(item, ui.requestDraft), {
    label: 'request-sheet-title',
    focus: '.reason-chip',
    dismiss: () => { if (!ui.requestDraft?.busy) closeDraft(); },
    returnFocus: () => document.querySelector('#view [data-act="request-open"][data-key="' + CSS.escape(key) + '"]')
  });
}

/* The member's requests for services still to come or in the last 30 days,
   newest first. */
function myRequests() {
  const since = addDays(todayISO(), -30);
  // The ones still waiting show at the top (waiting below).
  const mine = data.requests.filter(request => request.name === ui.me && String(request.date || '') >= since &&
    shownStatus(request, data.services, canonical) !== 'pending')
    .sort((a, b) => b.createdAt - a.createdAt).slice(0, 6);
  if (!mine.length) return '';
  return html`<section class="card duty-requests">
    <h2 class="card-title">Your change requests</h2>
    ${mine.map(request => html`<div class="list-item">
      <div class="list-item-head"><span>${dutyName(request.duty)} · ${shortDate(request.date)} ${request.service}</span>${statusChip(shownStatus(request, data.services, canonical))}</div>
      ${request.note ? html`<p class="hint">${request.note}</p>` : ''}
    </div>`)}
  </section>`;
}

/* ---- below the list ---- */

function recent() {
  const updates = recentUpdates();
  if (!updates.length) return '';
  return html`<section class="card">
    <div class="card-title-row"><h2 class="card-title">Recent updates</h2><button type="button" class="link" data-act="clear-updates">Clear</button></div>
    ${updates.slice(0, 6).map(update => html`<p class="update"><span class="update-date">${new Date(update.t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</span> ${update.txt}</p>`)}
  </section>`;
}

// Freeze the previous visit's cursor while this screen is open, so a live
// redraw can add a change without losing the ones already on screen.
function dutyChanges(next, entering) {
  if (!phone.matches || session.status !== 'verified' || viewingAs() || !feature('notifications')) {
    visit = null;
    return '';
  }
  if (entering || visit?.member !== ui.me) visit = { member: ui.me, since: lastDutyVisit(), through: 0, expanded: false };
  const changes = recentUpdates().filter(entry =>
    entry?.t > visit.since && entry.serviceId && entry.dutyId && ['added', 'removed'].includes(entry.change)
  );
  visit.through = changes.reduce((through, entry) => Math.max(through, entry.t), 0);
  if (!changes.length) return '';
  const visible = visit.expanded ? changes : changes.slice(0, 2);
  const services = new Map(data.services.map(service => [serviceId(service), service]));
  return html`<section class="duty-changes" aria-labelledby="duty-changes-title">
    <div class="duty-changes-head">
      <h3 id="duty-changes-title">Since your last visit</h3>
      <span>${plural(changes.length, 'change', 'changes')}</span>
    </div>
    ${next ? html`<p class="duty-changes-next"><strong>Next service</strong> ${shortDate(next.date)} · ${serviceClock(next)}</p>` : ''}
    <ul id="duty-change-list">${visible.map(entry => {
      const service = services.get(entry.serviceId);
      const added = entry.change === 'added';
      const label = dutyName(entry.dutyId);
      const inner = html`<span class="duty-change-symbol" data-change-kind="${entry.change}">
        <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="${added ? 'M5 10h10m-5-5v10' : 'M5 10h10'}"/></svg>
      </span><span class="duty-change-copy"><strong>${added ? 'Added' : 'Removed'} · ${label}</strong>
        ${service ? html`<small>${shortDate(service.date)} · ${serviceClock(service)}</small>` : html`<small>${entry.txt}</small>`}
      </span>`;
      const canOpen = service && (isCurrent(service) || feature('pastServices'));
      return html`<li>${canOpen ? html`<button type="button" class="duty-change-row" data-act="duty-change-service" data-service="${entry.serviceId}" data-duty="${entry.dutyId}">
        ${inner}<svg class="duty-change-arrow" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="m8 5 5 5-5 5"/></svg>
      </button>` : html`<div class="duty-change-row">${inner}</div>`}</li>`;
    })}</ul>
    ${changes.length > 2 ? html`<button class="duty-changes-more link" type="button" data-act="duty-changes-more" aria-expanded="${visit.expanded}" aria-controls="duty-change-list">
      ${visit.expanded ? 'Show fewer' : 'Show all ' + changes.length + ' changes'}
    </button>` : ''}
  </section>`;
}

/* ---- the team: the same service and department ---- */

function teamList(item, all = false) {
  if (!feature('whoElse')) return '';
  /* Every duty, unless this member may only see their own department. */
  const only = onlyDepartment();
  if (all) return html`<div class="duty-team is-all">${dutyGroups(item.service, only ? { only } : undefined)}</div>`;
  if (!item.department) return '';
  return html`<div class="duty-team">${dutyGroups(item.service, { only: item.department.name })}</div>`;
}

/* The small note after "Presider": grey until the songs are planned
   (confirmed), blue once they are; it opens the Presider tab. */
function songNote(item, past) {
  if (past || !presides(item)) return '';
  const id = serviceId(item.service);
  const state = songState(id);
  const planned = !!(state && state.confirmed && !isDraftSetlist(id));
  return html`<button type="button" class="duty-note-button${planned ? ' is-planned' : ''}" data-act="open-songs" data-service="${id}" data-from="card" aria-label="${songLabel(id)}" title="${songStatus(id)}">${raw(NOTE_ICON)}</button>`;
}

function whenLine(service) {
  return service.service + ' · ' + serviceClock(service);
}

/* ---- the list ---- */

function weekday(iso) { return new Date(iso + 'T12:00:00').getDay(); }

/* "This week", then the rest of this month, then each later month. */
function groupName(date) {
  const today = todayISO();
  const month = date.slice(0, 7), thisMonth = today.slice(0, 7);
  const monthOnly = name => date.slice(0, 4) === today.slice(0, 4) ? name.replace(/ \d{4}$/, '') : name;
  if (date <= addDays(today, 6 - weekday(today))) return 'This week';
  return month === thisMonth ? 'Later in ' + monthOnly(monthName(month)) : monthOnly(monthName(month));
}

function rowChip(item) {
  if (isNow(item.service)) return nowTag(item.service);
  if (pending(item)) return html`<span class="duty-chip is-waiting">Waiting</span>`;
  if (flagged(item)) return html`<span class="duty-chip">Leader told</span>`;
  return '';
}

/* An opened row's actions: only a request already sent and its Withdraw. */
function rowChips(item, past) {
  // Round 7 (Anthony, 2026-12-12): no Add to calendar, Can't make it or +
  // in the card. Can't make it stays on a swipe left; a request already
  // sent keeps its Withdraw.
  if (past) return '';
  const request = pending(item);
  if (!request) {
    // Can't make it shows only where there is no touch to swipe with
    // (a computer); on a phone it is the swipe left (styles/ux-round7.css).
    const chips = [cantMakeIt(item), swapButton(item, 'duty-pill')].filter(Boolean);
    return chips.length ? html`<div class="duty-row-actions">${chips}</div>` : '';
  }
  return html`<div class="duty-row-actions"><span class="duty-pill is-done">Request sent</span>
      <button type="button" class="duty-pill" data-act="request-withdraw" data-id="${request.id}">Withdraw</button></div>`;
}

/* A duty card: the date tile (ink this week), the duty and its time, a chip
   and a chevron. A past duty is a grey row of date, duty and ›. Either
   opens in place. */
function dutyRow(item, past, index) {
  const key = requestKey(item);
  const open = isOpen(key);
  const id = 'duty-' + key.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  const soon = !past && groupName(item.service.date) === 'This week';
  // A swipe left on a phone offers Can't make it (ui/gestures.js), opening the same sheet.
  const swipe = !past && canAsk(item) ? html` data-swipe-actions="request-open:Can't make it" data-key="${key}"` : '';
  const head = past
    ? html`<span class="duty-past-date">${shortDate(item.service.date)}</span>
      <span class="duty-item-text"><span class="duty-title">${dutyName(item.duty)}</span><span class="sr-only">, ${whenLine(item.service)}, served</span></span>
      ${raw(PAST_CHEVRON)}`
    : html`<span class="duty-item-text is-line"><span class="duty-time">${serviceClock(item.service)}</span><span class="duty-item-what"><span class="duty-day-label${item.service.date === todayISO() ? ' is-today' : ''}" aria-hidden="true">${dayLabel(item.service.date)}</span><span class="duty-title">${dutyName(item.duty)}</span></span><span class="sr-only">, ${item.service.service}, ${longDate(item.service.date)}</span></span>
      ${rowChip(item)}
      ${raw(CHEVRON)}`;
  const level = past ? (open ? 1 : 0) : openLevel(key);
  const step = ['Show your department', 'Show every duty', 'Close'][level];
  // A card just opened or closed is drawn as it was and turns after the
  // draw (mountDutyList), so its rows open or close and its chevron turns.
  // Under Reduce Motion a closed card just closes, an opened one fades in.
  const turning = turned === key && (open || !reducedMotion());
  const shownOpen = turning ? !open : open;
  return html`<article class="${past ? 'duty-item is-past' : 'card duty-item'}${shownOpen ? ' is-open' : ''}${level === 2 ? ' is-all' : ''}${soon ? ' is-soon' : ''}${!past && key === nextKey ? ' is-next' : ''}" data-pastel="${tint(item.service)}"${turning ? raw(' data-turn') : ''} style="--i: ${Math.min(index, 10)}"${swipe}>
    ${!past && key === nextKey ? raw('<span class="duty-sparkles" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>') : ''}
    <button type="button" class="duty-item-head" data-act="duty-row" data-key="${key}" aria-expanded="${open}" aria-controls="${id}">${head}${past ? '' : html`<span class="sr-only">. ${step}</span>`}</button>
    ${songNote(item, past)}
    ${open || turning ? html`<div class="expand"><div class="expand-inner"><div class="duty-item-body" id="${id}">
      ${past ? html`<p class="duty-time">${whenLine(item.service)}</p>` : ''}
      ${songRow(item)}
      ${teamList(item, level === 2)}
      ${past ? '' : html`${flagged(item) ? html`<p class="duty-note">Your leader was told you cannot make it.</p>` : ''}
        ${pending(item) ? html`<p class="duty-note">You stay on this duty until your leader answers.</p>` : ''}`}
      ${rowChips(item, past)}
    </div></div></div>` : ''}
  </article>`;
}

/* While the schedule loads: Little looking, then grey duty cards in the
   real cards' shape, which shimmer as one (styles/motion.css .skeleton).
   They show only after 250ms, so a fast load never flashes. */
function loadingDuties() {
  const card = html`<div class="skeleton-card"><span class="skeleton"></span><span><span class="skeleton"></span><span class="skeleton is-short"></span></span></div>`;
  return html`${empty('Loading the schedule…')}<div class="duty-skeletons" aria-hidden="true">${card}${card}${card}</div>`;
}

const tint = service => servicePastel(service, startTime(service));

/* The day a duty card is for, on the card itself (Anthony, 2026-12-13), so
   a card is never read as the date box above it: "Today · Sat, Dec 12",
   "Tomorrow · Sun, Dec 13" or "Sat, Dec 19". */
function dayLabel(date) {
  const today = todayISO();
  const when = shortDate(date);
  if (date === today) return 'Today · ' + when;
  if (date === addDays(today, 1)) return 'Tomorrow · ' + when;
  return when;
}

/* The next duty to come opens by itself (Anthony, 2026-12-12) until the
   member closes it, but only from 24 hours before its service (Anthony,
   2026-12-13); any other opens when tapped. */
let nextKey = '';
// The days fade in only when My Duty is first drawn, not on every redraw
// (a card opening or closing redraws the page).
let enteringNow = false;
/* A card's three steps (Anthony, 2026-12-12): closed, the member's own
   department, every duty of the service; the arrow moves to the next. */
function openLevel(key) {
  const saved = ui.expanded['duty:' + key];
  if (saved === undefined) return key === nextKey ? 1 : 0;
  return saved === true ? 1 : Number(saved) || 0;
}
function isOpen(key) { return openLevel(key) > 0; }

/* How far a day sits from the one before (styles/ux-pastel.css): close for
   a week of prayer, wider after a Saturday, widest around a feast. */
const kindOf = services => services.some(service => isFeast(service.worship)) ? 'feast'
  : services.length && services.every(service => /^(prayer|preaching) week$/i.test(String(service.worship || '').trim())) ? 'light' : '';
function gapBefore(day, previous) {
  if (!previous) return 'none';
  if (day.kind === 'feast' || previous.kind === 'feast') return 'wide';
  if (day.kind === 'light' && previous.kind === 'light') return 'small';
  return weekday(previous.date) === 6 ? 'wide' : 'mid';
}

/* The month as one timeline, as in Manage: every service date in range,
   the member's duty cards beside theirs and the other dates light, joined
   by one line. The day's box takes the soft color of its first service
   (filled this week); a feast day is colored. Days already past stay on
   the line, smaller and quieter, with the member's served duties as grey
   rows (Anthony, 2026-12-13). The next duty opens and shines from 24 hours
   before its service until 15 minutes after it starts; then the one after
   takes over once it too is a day away. Today's date box says Today. */
function timeline(upcomingDuties, pastDuties, within) {
  const days = new Map();
  const dayOf = date => days.get(date) || days.set(date, { date, items: [], services: [] }).get(date);
  // Past dates only while Manage keeps Past services on.
  const showPast = feature('pastServices');
  data.services.filter(service => within(service) && (showPast || isCurrent(service))).forEach(service => dayOf(service.date).services.push(service));
  pastDuties.concat(upcomingDuties).forEach(item => {
    const day = dayOf(item.service.date);
    day.items.push(item);
    if (!day.services.includes(item.service)) day.services.push(item.service);
  });
  const list = [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
  list.forEach(day => {
    day.kind = kindOf(day.services);
    day.past = day.services.every(service => !isCurrent(service));
    day.items.sort((a, b) => startsAt(a.service) - startsAt(b.service));
  });
  const spotlit = upcomingDuties.find(item => isSpotlit(item.service));
  nextKey = spotlit ? requestKey(spotlit) : '';
  const weekEnd = addDays(todayISO(), 6 - weekday(todayISO()));
  let index = 0;
  return html`<section class="duty-group" aria-label="This month">
    <div class="duty-timeline${enteringNow ? ' is-entering' : ''}">${list.map((day, at) => {
      const first = day.items[0] ? day.items[0].service : day.services[0];
      const classes = ['duty-tl-day', 'gap-' + gapBefore(day, list[at - 1])];
      if (day.past) classes.push('is-past');
      else if (day.date <= weekEnd) classes.push('is-soon');
      if (day.kind) classes.push('is-' + day.kind);
      if (!day.items.length) classes.push('is-free');
      return html`<div class="${classes.join(' ')}" style="--d: ${at}">
        <div class="duty-tl-date" aria-hidden="true"><span class="duty-tl-box${day.date === todayISO() ? ' is-today' : ''}" data-pastel="${tint(first)}"><b>${dayOfMonth(day.date)}</b><span>${day.date === todayISO() ? 'Today' : weekdayShort(day.date)}</span></span><span class="duty-tl-rail"></span></div>
        <div class="duty-tl-cards">${day.items.length
          ? day.items.map(item => {
            const past = !isCurrent(item.service);
            return html`<div class="duty-tl-row">${dutyRow(item, past, index++)}</div>`;
          })
          : html`<p class="duty-tl-free"><span class="sr-only">${longDate(day.date)}: </span>${[...new Set(day.services.map(service => service.worship || 'Sabbath Day'))].join(' · ')}${day.past ? html`<span class="sr-only">, already held</span>` : html`<span class="duty-tl-free-note">· No duty for you</span>`}</p>`}</div>
      </div>`;
    })}</div>
  </section>`;
}

/* The month's timeline, past days included, or `none` when no duty is
   left to come. */
function lists(upcomingDuties, pastDuties, none = '', within = () => true) {
  const any = upcomingDuties.length || pastDuties.length;
  const rest = upcomingDuties.length ? ''
    : none ? html`<p class="duty-empty">${none}</p>`
      : loaded.schedule ? empty('You have no upcoming duties. They show up here as soon as one is assigned to you.')
        : loadingDuties();
  return html`<div class="duty-lists">
    ${any ? timeline(upcomingDuties, pastDuties, within) : ''}
    ${rest}
  </div>`;
}

/* ---- waiting: cover asks, swaps and requests ---- */

/* The member's change requests still waiting, one compact row each. */
function askedRows(duties) {
  const asked = duties.map(item => [item, pending(item)]).filter(([, request]) => request);
  if (!asked.length) return '';
  return html`<section class="duty-asked" aria-label="Waiting for your leader">${asked.map(([item, request]) => html`<div class="duty-asked-row">
    <span class="duty-chip is-waiting">Waiting</span>
    <span class="duty-asked-text"><strong>${dutyName(item.duty)}</strong> · ${shortDate(item.service.date)}<span class="sr-only">: you asked for a change; you stay on until your leader answers</span></span>
    <button type="button" class="link" data-act="request-withdraw" data-id="${request.id}">Withdraw</button>
  </div>`)}</section>`;
}

/* Everything that waits on the member or their leader, or nothing. */
function waiting(duties) {
  const parts = [coverCards(), swapInbox(), askedRows(duties)].map(String).filter(part => part.trim());
  return parts.length ? html`<div class="duty-waiting">${parts.map(raw)}</div>` : '';
}

const mineIn = (current, within) => dutiesOf(ui.me, data.services.filter(service => isCurrent(service) === current && within(service)));

/* The My Duty tab (schedule/calendar.js), within the dates from..to: on the week or month that
   holds today, what is waiting; the duty cards, then the ones served; then
   the member's past change requests, the changes since their last visit,
   recent updates and the availability link. `empty` stands in for a list
   with no duties. */
export function dutyView({ from = '', to = '', current = true, none: noneLeft = '', empty: nothing = '', entering = false } = {}) {
  enteringNow = entering;
  if (!ui.me) return empty('Sign in to see your duties.');
  const within = service => (!from || service.date >= from) && (!to || service.date <= to);
  const upcomingDuties = mineIn(true, within);
  const pastDuties = feature('pastServices') ? mineIn(false, within).reverse() : [];
  const allUpcoming = mineIn(true, () => true);
  // Nothing at all yet: the schedule still loading, or no duty to come.
  const none = !upcomingDuties.length && !pastDuties.length;
  if (none && current && !allUpcoming.length) {
    nothing = loaded.schedule ? empty('You have no upcoming duties. They show up here as soon as one is assigned to you.') : loadingDuties();
  }
  return html`
    ${current ? waiting(allUpcoming) : ''}
    ${none ? nothing : lists(upcomingDuties, pastDuties, noneLeft, within)}
    ${myRequests()}
    ${dutyChanges(allUpcoming[0]?.service, entering)}
    ${recent()}`;
}

/* After a draw of the My Duty view: the visit recorded, the Can't make it
   sheet, and focus back on the row that was opened or closed. */
export function mountDutyList(view) {
  if (visit?.through && view.querySelector('.duty-changes')) recordDutyVisit(visit.through);
  turned = '';
  // Looping effects keep their place across a redraw instead of restarting.
  view.style.setProperty('--loop-at', -(Date.now() % 3600000) + 'ms');
  // The Presider's note sits right after the word Presider, over the head.
  view.querySelectorAll('.duty-item > .duty-note-button').forEach(note => {
    const title = note.parentElement.querySelector('.duty-item-head .duty-title');
    if (!title) return;
    const words = document.createRange();
    words.selectNodeContents(title);
    const x = words.getBoundingClientRect().right - note.parentElement.getBoundingClientRect().left;
    note.style.setProperty('--note-x', Math.round(x) + 'px');
  });
  view.querySelectorAll('.duty-item[data-turn]').forEach(card => {
    card.removeAttribute('data-turn');
    void card.offsetWidth;
    const open = card.querySelector('.duty-item-head').getAttribute('aria-expanded') === 'true';
    card.classList.toggle('is-open', open);
    const rows = card.querySelector(':scope > .expand');
    if (rows && !open) { rows.inert = true; rows.setAttribute('aria-hidden', 'true'); }
  });
  drawSheet();
  if (!focusNext) return;
  const target = view.querySelector(focusNext);
  focusNext = '';
  if (target) target.focus();
}

defineActions({
  'notify-switch': el => (el.checked ? turnOn() : turnOff()),
  'calendar-subscribe': () => { location.href = calendarUrl('webcal:'); },
  'calendar-copy': () => {
    const url = calendarUrl('https:');
    const done = () => banner('Calendar link copied. In Google Calendar, add it under Other calendars, From URL.');
    if (navigator.clipboard) navigator.clipboard.writeText(url).then(done, () => banner('Your calendar link: ' + url));
    else banner('Your calendar link: ' + url);
  },
  'clear-updates': () => { clearRecentUpdates(); redraw(); },
  'duty-changes-more': () => { if (visit) { visit.expanded = !visit.expanded; redraw(); } },
  'duty-row': {
    public: true,
    allowed: () => !!ui.me,
    run: el => {
      const key = el.dataset.key;
      const past = !!el.closest('.duty-item.is-past');
      const was = openLevel(key);
      const next = past ? (was ? 0 : 1) : (was + 1) % 3;
      ui.expanded['duty:' + key] = next;
      // Only opening or closing turns the card; a step to all duties just grows.
      if (!was !== !next) turned = key;
      focusNext = '[data-act="duty-row"][data-key="' + CSS.escape(key) + '"]';
      redraw();
    }
  },
  'duty-change-service': {
    // This only changes the local view. My Duties and Schedule are already
    // visible in the verified, cached, and View As shells.
    public: true,
    allowed: () => !!ui.me && ['offline', 'loading', 'verified'].includes(session.status),
    run: el => {
      const service = data.services.find(item => serviceId(item) === el.dataset.service);
      if (!service || (!isCurrent(service) && !feature('pastServices'))) return;
      scheduleAt(service);
      goTo('schedule');
    }
  },
  'open-songs': {
    allowed: el => !!data.services.find(service => serviceId(service) === el.dataset.service) || canEditSongsFor({}),
    run: el => goTo('songs', { service: el.dataset.service })
  },
  'request-open': el => {
    ui.requestDraft = { owner: ui.me, key: el.dataset.key, note: '', reason: '', busy: false };
    redraw();
  },
  'request-cancel': () => { if (!ui.requestDraft?.busy) closeDraft(); },
  'request-reason': el => {
    const draft = ui.requestDraft;
    if (!draft || draft.busy) return;
    draft.reason = draft.reason === el.dataset.reason ? '' : el.dataset.reason;
    draft.note = withReason(draft.note, draft.reason);
    redraw();
    if (draft.reason === 'Other') document.getElementById('request-note')?.focus();
  },
  'request-note': el => { if (ui.requestDraft) ui.requestDraft.note = el.value; },
  'request-send': {
    allowed: form => {
      const service = data.services.find(item => serviceId(item) === form.dataset.service);
      return !!service && (service.assignments || {})[form.dataset.duty] === ui.me;
    },
    // The note stays in the sheet until the request is stored, so a failed
    // send can be tried again.
    run: async form => {
      const draft = draftFor(form.dataset.key);
      if (!draft || draft.busy) return;
      const service = data.services.find(item => serviceId(item) === form.dataset.service);
      draft.busy = true;
      redraw();
      const sent = await sendRequest(service, form.dataset.duty, draft.note);
      if (ui.requestDraft === draft) {
        if (sent) ui.requestDraft = null;
        else draft.busy = false;
      }
      redraw();
    }
  },
  'request-withdraw': {
    allowed: el => data.requests.some(request => request.id === el.dataset.id && request.name === ui.me),
    run: el => withdrawRequest(data.requests.find(request => request.id === el.dataset.id))
  }
});
