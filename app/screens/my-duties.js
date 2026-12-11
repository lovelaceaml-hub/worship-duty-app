import { draftOnly } from '../preview.js';
/* My Duties, shown as the Schedule's My Duty view (dutyView below; the
   tab of its own is gone): the signed-in member's duties. The next one
   leads in its own card, with who serves beside them and a way to say they
   cannot make it. Under it, every duty to come as a row that opens to show
   the team, and (where the app shows past services) the duties already
   served. A duty stays upcoming until 20
   minutes after its service starts, shown as "Now" meanwhile.
   "Can't make it" opens a bottom sheet (ui/sheet.js) that sends a change
   request; the member stays on the duty until a leader answers and can
   withdraw the request while it waits. Requests, the changes since the last
   visit, recent updates and the availability link follow the list. */
import { html, raw, plural } from '../html.js';
import { defineActions } from '../actions.js';
import { data, session, ui, feature, canonical, loaded, nameOf, onMemberChange } from '../store.js';
import { render as redraw, renderSoon, goTo } from '../render.js';
import { banner } from '../ui/banners.js';
import { syncSheet } from '../ui/sheet.js';
import { dutyGroups, statusChip, empty, isCurrent, nowTag } from '../ui/components.js';
import { dutiesOf, serviceId, serviceClock, isUpcoming, isNow } from '../lib/services.js';
import { longDate, dayOfMonth, weekdayShort, shortDate, monthName, addDays, todayISO, daysUntil } from '../lib/dates.js';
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
import { littleHint } from '../ui/little-hint.js'; // Little's inline hints above the duty list
import { todayCard } from '../ui/today.js';
import { icon } from '../ui/icons.js';
import { scheduleAt } from './schedule/index.js';

const phone = matchMedia('(max-width: 640px)');
phone.addEventListener('change', renderSoon);
let visit = null;

/* Which list shows under the tiles, and what changed since the last draw:
   a row opened or closed (its chevron turns and its details rise), or the
   list switched (its rows rise in). Each mark lasts one draw. */
let list = 'upcoming';
let turned = '', switched = '';

/* Where focus goes after the next draw, when the control that had it is
   gone (a row's details opening). */
let focusNext = '';

onMemberChange(() => { list = 'upcoming'; turned = ''; switched = ''; syncSheet(''); });

const NOTE_ICON = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M9 17.5V6l10-2.5v11.5M9 17.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM19 15a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z"/></svg>';
const CHEVRON = String(icon('chevron-down', { className: 'duty-chevron' }));

/* ---- calendar link (the full controls live in Settings) ---- */

function calendarUrl(scheme) {
  return scheme + '//' + location.host + '/ics/' + encodeURIComponent(canonical(ui.me));
}

function calendarButton() {
  if (draftOnly || !feature('calendarExport')) return '';
  const act = /Android/i.test(navigator.userAgent) ? 'calendar-copy' : 'calendar-subscribe';
  return html`<button type="button" class="duty-button is-ink" data-act="${act}">Add to calendar</button>`;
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

function songLink(item, className = 'duty-link') {
  if (!presides(item)) return '';
  const id = serviceId(item.service);
  return html`<button type="button" class="${className}" data-act="open-songs" data-service="${id}" data-from="card">${songLabel(id)}</button>`;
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

function cantMakeIt(item, className) {
  if (!canAsk(item)) return '';
  return html`<button type="button" class="${className}" data-act="request-open" data-key="${requestKey(item)}"
    aria-label="Can't make it: ${dutyName(item.duty)}, ${shortDate(item.service.date)}, ${serviceClock(item.service)}">Can't make it</button>`;
}

/* What happens with a duty the member asked about or cannot make. */
function dutyState(item) {
  const request = pending(item);
  if (request) {
    return html`<p class="duty-state">Asked. You stay on this duty until your leader answers.
      <button type="button" class="link" data-act="request-withdraw" data-id="${request.id}">Withdraw</button></p>`;
  }
  return flagged(item) ? html`<p class="duty-state">Your leader was told you cannot make it.</p>` : '';
}

/* The duty a draft is for, while it is still this member's and still to
   come. */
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
  const mine = data.requests.filter(request => request.name === ui.me && String(request.date || '') >= since)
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

function availabilityLink() {
  return html`<p class="duty-availability">Can't make a date? <button type="button" class="link" data-act="account" data-view="availability">Set your availability</button></p>`;
}

/* ---- the team: the same service and department ---- */

/* Who else serves in the member's department at this service. */
function teammates(item) {
  if (!item.department || !feature('whoElse')) return [];
  const assignments = item.service.assignments || {};
  return [...new Set(item.department.duties.map(duty => assignments[duty]).filter(name => name && name !== ui.me))];
}

/* "L" for S. Leah: the first letter of the name after the title. */
function initial(name) {
  const words = nameOf(name).split(/\s+/).filter(Boolean);
  return (words[words.length - 1] || '?').charAt(0).toUpperCase();
}

function withLine(item) {
  const names = teammates(item);
  if (!names.length) return '';
  const shown = names.slice(0, 4);
  const listed = names.map(nameOf);
  const all = listed.length > 1 ? listed.slice(0, -1).join(', ') + ' and ' + listed[listed.length - 1] : listed[0];
  return html`<div class="duty-with">
    <span class="duty-faces" aria-hidden="true">${shown.map((name, index) => html`<span class="duty-face" data-tint="${index + 1}">${initial(name)}</span>`)}</span>
    <span class="duty-with-text" aria-hidden="true">With ${nameOf(names[0])}${names.length > 1 ? ' +' + (names.length - 1) : ''}</span>
    <span class="sr-only">Serving with ${all}</span>
  </div>`;
}

function teamList(item) {
  if (!item.department || !feature('whoElse')) return '';
  return html`<div class="duty-team">${dutyGroups(item.service, { only: item.department.name })}</div>`;
}

/* ---- the next duty ---- */

function whenLine(service) {
  return service.service + ' · ' + serviceClock(service);
}

/* The label holds the visible text whole, so voice control can name it. */
function serviceLink(service, text) {
  return html`<button type="button" class="duty-service-link" data-act="duty-change-service" data-service="${serviceId(service)}"
    aria-label="View ${longDate(service.date)}: ${text}, ${service.worship || service.service}, on Schedule">${text}</button>`;
}

function untilText(service) {
  const days = daysUntil(service.date);
  if (days <= 0) return 'today';
  if (days === 1) return 'tomorrow';
  return 'in ' + plural(days, 'day');
}

/* The member's other duties that day, on one muted line: "Also Media
   Booth #1 here · Closing Prayer at 3:00 PM". */
function sameDay(item, duties) {
  const others = duties.filter(other => other !== item && other.service.date === item.service.date);
  if (!others.length) return '';
  return html`<p class="duty-also">Also ${others.map((other, index) => html`${index ? ' · ' : ''}<span><strong>${dutyName(other.duty)}</strong> ${other.service === item.service ? 'here' : 'at ' + serviceClock(other.service)}</span>`)}</p>`;
}

function nextCard(item, duties) {
  const service = item.service;
  const request = pending(item);
  const actions = [calendarButton(), cantMakeIt(item, 'duty-button'), swapButton(item, 'duty-button')].filter(Boolean);
  return html`<section class="card duty-next" aria-labelledby="duty-next-title" style="--i: 0">
    <p class="duty-next-status"><span class="duty-dot${request ? ' is-waiting' : ''}" aria-hidden="true"></span>${isNow(service)
      ? nowTag(service) : 'Next up · ' + untilText(service)}</p>
    ${request ? html`<span class="duty-chip is-waiting">Waiting for approval</span>` : ''}
    <h3 class="duty-title duty-next-title" id="duty-next-title">${dutyName(item.duty)}</h3>
    ${serviceLink(service, shortDate(service.date) + ' · ' + whenLine(service))}
    ${songRow(item)}
    ${presides(item) ? html`<p class="duty-songs-state"><span class="duty-chip">${songStatus(serviceId(service))}</span>${songLink(item)}</p>` : ''}
    ${withLine(item)}
    ${sameDay(item, duties)}
    ${dutyState(item)}
    ${actions.length ? html`<div class="duty-actions">${actions}</div>` : ''}
  </section>`;
}

/* ---- the list ---- */

function weekday(iso) { return new Date(iso + 'T12:00:00').getDay(); }

/* "This week", then the rest of this month, then each later month. Past
   duties run the other way: this week, earlier this month, then by month. */
function groupName(date, past) {
  const today = todayISO();
  const month = date.slice(0, 7), thisMonth = today.slice(0, 7);
  const monthOnly = name => date.slice(0, 4) === today.slice(0, 4) ? name.replace(/ \d{4}$/, '') : name;
  if (past) {
    if (date >= addDays(today, -weekday(today))) return 'This week';
    return month === thisMonth ? 'Earlier in ' + monthOnly(monthName(month)) : monthOnly(monthName(month));
  }
  if (date <= addDays(today, 6 - weekday(today))) return 'This week';
  return month === thisMonth ? 'Later in ' + monthOnly(monthName(month)) : monthOnly(monthName(month));
}

function rowChip(item, past) {
  if (past) return html`<span class="duty-chip">Served</span>`;
  if (isNow(item.service)) return nowTag(item.service);
  if (pending(item)) return html`<span class="duty-chip is-waiting">Waiting</span>`;
  if (flagged(item)) return html`<span class="duty-chip">Leader told</span>`;
  if (presides(item)) return html`<span class="duty-chip">${songStatus(serviceId(item.service))}</span>`;
  return '';
}

function rowActions(item) {
  const request = pending(item);
  if (request) {
    return html`<span class="duty-pill is-done">Request sent</span>
      <button type="button" class="duty-pill" data-act="request-withdraw" data-id="${request.id}">Withdraw</button>`;
  }
  return html`${cantMakeIt(item, 'duty-pill')}${swapButton(item, 'duty-pill')}`;
}

/* An opened row's chips, all one style: Service details, Plan your songs
   (a Presider), then Can't make it or the request already sent. */
function rowChips(item, past) {
  const canOpen = isCurrent(item.service) || feature('pastServices');
  const chips = [
    canOpen ? html`<button type="button" class="duty-pill" data-act="duty-change-service" data-service="${serviceId(item.service)}" data-duty="${item.duty}">Service details</button>` : '',
    past ? '' : songLink(item, 'duty-pill'),
    past ? '' : rowActions(item)
  ].filter(Boolean);
  return chips.length ? html`<div class="duty-row-actions">${chips}</div>` : '';
}

function dutyRow(item, past, index) {
  const key = requestKey(item);
  const open = !!ui.expanded['duty:' + key];
  const id = 'duty-' + key.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  // This week's duties get an ink date tile; later ones a grey one.
  const soon = !past && groupName(item.service.date, false) === 'This week';
  // A swipe left on a phone offers Can't make it (ui/gestures.js), opening the same sheet.
  const swipe = !past && canAsk(item) ? html` data-swipe-actions="request-open:Can't make it" data-key="${key}"` : '';
  return html`<article class="card duty-item${open ? ' is-open' : ''}${soon ? ' is-soon' : ''}${turned === key ? ' is-turning' : ''}" style="--i: ${Math.min(index, 10)}"${swipe}>
    <button type="button" class="duty-item-head" data-act="duty-row" data-key="${key}" aria-expanded="${open}" aria-controls="${id}">
      <span class="duty-day" aria-hidden="true"><small>${weekdayShort(item.service.date)}</small><b>${dayOfMonth(item.service.date)}</b></span>
      <span class="duty-item-text"><span class="duty-title">${dutyName(item.duty)}</span><span class="duty-time">${whenLine(item.service)}</span><span class="sr-only">, ${longDate(item.service.date)}</span></span>
      ${rowChip(item, past)}
      ${raw(CHEVRON)}
    </button>
    ${open ? html`<div class="duty-item-body" id="${id}">
      ${songRow(item)}
      ${teamList(item)}
      ${past ? '' : html`${flagged(item) ? html`<p class="duty-note">Your leader was told you cannot make it.</p>` : ''}
        ${pending(item) ? html`<p class="duty-note">You stay on this duty until your leader answers.</p>` : ''}`}
      ${rowChips(item, past)}
    </div>` : ''}
  </article>`;
}

function dutyList(duties, past) {
  if (!duties.length) {
    return past ? html`<p class="duty-empty">No past duties yet.</p>`
      : loaded.schedule ? empty('You have no upcoming duties. They show up here as soon as one is assigned to you.')
        : empty('Loading the schedule…');
  }
  const groups = [];
  duties.forEach(item => {
    const name = groupName(item.service.date, past);
    if (!groups.length || groups[groups.length - 1].name !== name) groups.push({ name, items: [] });
    groups[groups.length - 1].items.push(item);
  });
  let index = 2;
  return groups.map(group => html`<section class="duty-group" aria-label="${group.name}">
    <h3 class="duty-group-head">${group.name}</h3>
    ${group.items.map(item => dutyRow(item, past, index++))}
  </section>`);
}

function listSwitch(upcomingCount, pastCount) {
  if (!feature('pastServices')) return html`<h3 class="duty-list-title">Upcoming <span>${upcomingCount}</span></h3>`;
  const button = (name, label, count) => html`<button type="button" data-act="duty-list" data-list="${name}" aria-pressed="${list === name}">${label} <span>${count}</span></button>`;
  return html`<div class="segmented duty-switch${list === 'past' ? ' is-past' : ''}${switched ? ' is-sliding' : ''}" role="group" aria-label="Which duties">
    ${button('upcoming', 'Upcoming', upcomingCount)}${button('past', 'Past', pastCount)}
  </div>`;
}

/* The Upcoming / Past switch and the duty list under it. `none` replaces
   the empty text for duties to come. */
function lists(upcomingDuties, pastDuties, none = '') {
  if (!feature('pastServices')) list = 'upcoming';
  const past = list === 'past';
  const shown = past ? pastDuties : upcomingDuties;
  return html`<div class="duty-lists${switched ? ' is-switching' : ''}">
    ${upcomingDuties.length || pastDuties.length ? listSwitch(upcomingDuties.length, pastDuties.length) : ''}
    ${!shown.length && !past && none ? html`<p class="duty-empty">${none}</p>` : dutyList(shown, past)}
  </div>`;
}

const mineIn = (current, within) => dutiesOf(ui.me, data.services.filter(service => isCurrent(service) === current && within(service)));

/* The Schedule's My Duty view (schedule/calendar.js), which took the My
   Duties tab's place, within the dates from..to: on the week or month that
   holds today, the cover asks, swaps and the Today or next-duty card; the
   duty list (Upcoming and Past); then the member's change requests, the
   changes since their last visit, recent updates, Add to calendar and the
   availability link. `empty` stands in for a list with no duties. */
export function dutyView({ from = '', to = '', current = true, none: noneLeft = '', empty: nothing = '', entering = false } = {}) {
  if (!ui.me) return empty('Sign in to see your duties.');
  if (entering) list = 'upcoming';
  const within = service => (!from || service.date >= from) && (!to || service.date <= to);
  const upcomingDuties = mineIn(true, within);
  const pastDuties = feature('pastServices') ? mineIn(false, within).reverse() : [];
  const allUpcoming = mineIn(true, () => true);
  // On a day the member serves, the Today card takes the next-duty card's place.
  const today = current ? todayCard() : '';
  const next = current && !today && allUpcoming[0] ? nextCard(allUpcoming[0], allUpcoming) : '';
  const calendar = next ? '' : calendarButton();
  // Nothing at all yet: the schedule still loading, or no duty to come.
  const none = !upcomingDuties.length && !pastDuties.length;
  if (none && current && !allUpcoming.length) {
    nothing = loaded.schedule ? empty('You have no upcoming duties. They show up here as soon as one is assigned to you.') : empty('Loading the schedule…');
  }
  return html`
    ${current ? html`${coverCards()}${swapInbox()}${today || next}${littleHint('duties')}` : ''}
    ${none ? nothing : lists(upcomingDuties, pastDuties, noneLeft)}
    ${myRequests()}
    ${dutyChanges(allUpcoming[0]?.service, entering)}
    ${recent()}
    ${calendar ? html`<div class="duty-actions duty-calendar">${calendar}</div>` : ''}
    ${draftOnly ? '' : availabilityLink()}`;
}

/* After a draw of the My Duty view: the visit recorded, the Can't make it
   sheet, and focus back on the row that was opened or closed. */
export function mountDutyList(view) {
  if (visit?.through && view.querySelector('.duty-changes')) recordDutyVisit(visit.through);
  turned = '';
  switched = '';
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
      ui.expanded['duty:' + key] = !ui.expanded['duty:' + key];
      turned = key;
      focusNext = '[data-act="duty-row"][data-key="' + CSS.escape(key) + '"]';
      redraw();
    }
  },
  'duty-list': {
    public: true,
    allowed: () => !!ui.me,
    run: el => {
      const next = el.dataset.list === 'past' && feature('pastServices') ? 'past' : 'upcoming';
      if (next === list) return;
      list = next;
      switched = next;
      focusNext = '[data-act="duty-list"][data-list="' + next + '"]';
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
