/* The side menu's views, shown inside My Duties: Availability, Settings,
   How the app works (screens/help.js) and View as for an administrator
   (screens/view-as.js).
   Availability: a month calendar where a tap marks a whole day the member
   can't serve, the weekly pattern as switches, and part-day exceptions behind
   "Only part of a day?". It is saved to every department the member belongs
   to. Nothing is stored until Save: a bar says so meanwhile, and leaving the
   view asks first. Duties the member can no longer make are flagged for
   their leader to fill.
   Settings: notifications, the calendar link, help, and the PIN. A What's
   new row opens the What's new page (screens/whats-new-page.js). */
import { html, raw } from '../html.js';
import { defineActions } from '../actions.js';
import { data, ui, feature, nameOf } from '../store.js';
import { draftOnly } from '../preview.js';
import { initials } from '../lib/names.js';
import { notificationsOn } from '../services/notifications.js';
import { littlePlacement, setLittlePlacement } from '../ui/little-spot.js';
import { render as notifySettings } from '../ui/notify-settings.js';
import { render as redraw, setLeaveGuard } from '../render.js';
import { empty } from '../ui/components.js';
import { accountView, ACCOUNT_VIEWS, memberLine } from '../ui/header.js';
import * as viewAs from './view-as.js';
import * as help from './help.js';
import * as serving from './serving.js';
import * as whatsNew from './whats-new-page.js';
import * as tasks from './tasks.js';
import { viewingAs, canViewAs } from '../services/view-as.js';
import { planAssistantAvailable } from './manage/plan-assistant.js';
import { pinForm } from './lock.js';
import { welcomeRow } from '../ui/welcome.js';
import { SERVICE_LABELS } from '../config/duties.js';
import { departments, loadOwnProfiles } from '../services/rosters.js';
import { saveOwnAvailability } from '../services/departments.js';
import { normalizeAvailability, timeKey, timeLabel } from '../lib/availability.js';
import { longDate, todayISO, addMonths, addDays, monthName, monthsBetween, dayOfWeek } from '../lib/dates.js';
import { monthChanger } from '../ui/month-changer.js';
import { icon } from '../ui/icons.js';
import { memberPastel, chosenPastel, choosePastel } from '../ui/pastel.js';
import { PASTELS } from '../lib/pastel.js';
import { isDuoApp, screenReport } from '../ui/full-width.js';

/* The regular services behind each weekly row (functions/service-year.js
   adds them for the year). The other times are held on feast days and
   special occasions only. Availability is stored by time of day, so a row
   also covers that time on a feast day. */
const WEEKLY = { Morning: 'Saturdays', Afternoon: 'Saturdays', Evening: 'Saturdays and Tuesdays' };

function listText(items) {
  return items.length < 2 ? items.join('') : items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
}

/* ---- availability ---- */

/* The member's availability as shown, with any changes not saved yet.
   Unchanged, it follows the saved record. Changes belong to the member who
   made them: a draft left on this device by someone else is dropped, never
   shown or saved. */
function draft() {
  const held = ui.availabilityDraft;
  if (!held || held.owner !== ui.me || !ui.availabilityChanged) {
    const first = (departments.own || [])[0];
    ui.availabilityDraft = { owner: ui.me, availability: normalizeAvailability(first && first.availability) };
    ui.availabilityChanged = false;
  }
  return ui.availabilityDraft.availability;
}

function unsaved() {
  return !!ui.availabilityChanged && !!ui.availabilityDraft && ui.availabilityDraft.owner === ui.me;
}

function discard() {
  ui.availabilityDraft = null;
  ui.availabilityChanged = false;
}

/* Departments whose saved times differ from the first one's, which is what
   the page starts from. */
function differing() {
  const own = departments.own || [];
  const text = profile => JSON.stringify(normalizeAvailability(profile.availability));
  return own.filter(profile => text(profile) !== text(own[0])).map(profile => profile.departmentId);
}

/* A weekly row: on means available. */
function weekRow(current, label) {
  const key = timeKey(label);
  const on = current.recurring[key] !== 'unavailable';
  return html`<label class="availability-row settings-row"><span class="availability-label row-text"><span class="row-name">${label}</span>${WEEKLY[label] ? html`<small class="row-detail">${WEEKLY[label]}</small>` : ''}</span>
    <input type="checkbox" role="switch" class="availability-switch" data-change="availability-week" data-key="${key}" aria-label="${label}${WEEKLY[label] ? ', ' + WEEKLY[label] : ''}"${on ? ' checked' : ''}></label>`;
}

/* ---- the month calendar ---- */

let shownMonth = '';   // 'YYYY-MM' the calendar shows; this month until moved
let savedUntil = 0;    // the save bar says "Saved" until then
let savedTimer = 0;
const MONTHS_AHEAD = 12;

const thisMonth = () => todayISO().slice(0, 7);
function calendarMonth() {
  const first = thisMonth(), last = addMonths(first, MONTHS_AHEAD);
  if (!shownMonth || shownMonth < first || shownMonth > last) shownMonth = first;
  return shownMonth;
}

const dayOff = (current, date) => (current.exceptions[date] || {})['*'] === 'unavailable';

/* Days of `month` laid out from Sunday, with blanks before the 1st. */
function monthDays(month) {
  const first = month + '-01';
  const lead = dayOfWeek(first);
  const out = Array.from({ length: lead }, () => '');
  for (let date = first; date.startsWith(month); date = addDays(date, 1)) out.push(date);
  return out;
}

function calendar(current) {
  const month = calendarMonth();
  const today = todayISO();
  const serviceDays = new Set(data.services.filter(service => String(service.date || '').startsWith(month)).map(service => service.date));
  const days = monthDays(month);
  const off = days.filter(date => date && date >= today && dayOff(current, date)).length;
  return html`<section class="avail-calendar" aria-labelledby="avail-month">
    ${monthChanger({
      act: html`data-act="availability-month"`, id: 'avail-month', level: 3, label: monthName(month), offset: monthsBetween(thisMonth(), month),
      sub: html`<span class="avail-off-count" role="status">${off ? off + (off === 1 ? ' day off' : ' days off') : 'No days off'}</span>`,
      canBack: month > thisMonth(), canForward: month < addMonths(thisMonth(), MONTHS_AHEAD), className: 'avail-month'
    })}
    <div class="avail-weekdays" aria-hidden="true"><span>S</span><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span></div>
    <div class="avail-days">
      ${days.map((date, index) => {
        if (!date) return html`<span class="avail-blank"></span>`;
        const past = date < today, isOff = !past && dayOff(current, date), service = serviceDays.has(date);
        const label = longDate(date) + (service ? ', service day' : '') + (isOff ? ", can't serve" : '');
        return html`<button type="button" class="avail-day${isOff ? ' is-off' : ''}${service ? ' is-service' : ''}${past ? ' is-past' : ''}${date === today ? ' is-today' : ''}" style="--i:${index}"
          data-act="availability-day" data-date="${date}" aria-pressed="${isOff ? 'true' : 'false'}" aria-label="${label}"${past ? ' disabled' : ''}>${Number(date.slice(8))}</button>`;
      })}
    </div>
    <div class="avail-legend" aria-hidden="true"><span><i class="is-off"></i>Can't serve</span><span><i class="is-service"></i>Service day</span></div>
  </section>`;
}

/* Exceptions the calendar does not show: part of a day, or a day marked
   available against the weekly pattern. */
function partDays(current) {
  const today = todayISO();
  return Object.keys(current.exceptions).sort().filter(date => date >= today).flatMap(date =>
    Object.entries(current.exceptions[date]).filter(([key, status]) => !(key === '*' && status === 'unavailable')).map(([key, status]) => ({ date, key, status })));
}

function partDayCard(current) {
  const open = !!ui.expanded['availability-part'];
  const items = partDays(current);
  return html`<div class="settings-card avail-part">
    ${items.length ? html`<div class="exceptions">${items.map(({ date, key, status }) => html`
      <div class="exception settings-row"><span class="row-text"><strong class="row-name">${longDate(date)}</strong><span class="row-detail">${dayLabel(key)}</span></span>
        <span class="exception-status is-${status}"><span class="status-dot" aria-hidden="true"></span>${status === 'available' ? 'Available' : 'Not available'}</span>
        <button type="button" class="link danger" data-act="availability-remove" data-date="${date}" data-key="${key}">Remove</button></div>`)}</div>` : ''}
    <button type="button" class="settings-row is-link is-disclosure" data-act="expand" data-key="availability-part" aria-expanded="${open ? 'true' : 'false'}" aria-controls="availability-part">
      ${rowText('Only part of a day?', 'Mark one service time on a date')}${CHEVRON}</button>
    ${open ? html`<div id="availability-part">
      <p class="settings-note">A date here overrides the weekly pattern for that time.</p>
      <form class="inline-form exception-form" data-act="availability-add">
        <input type="date" name="date" min="${todayISO()}" required aria-label="Date">
        <select name="key" aria-label="Service time"><option value="*">All day</option>
          ${SERVICE_LABELS.map(label => html`<option value="${timeKey(label)}">${label}</option>`)}</select>
        <select name="status" aria-label="Available or not"><option value="unavailable">Not available</option><option value="available">Available</option></select>
        <button type="submit" class="ghost">Add day</button>
      </form>
    </div>` : ''}
  </div>`;
}

/* The save bar: while there are changes, and for a moment after saving. */
function saveBar() {
  if (unsaved()) {
    return html`<div class="sticky-actions availability-bar availability-unsaved">
      <p class="availability-unsaved-text">Unsaved changes. Save them to tell your leaders.</p>
      <button type="button" class="primary avail-save" data-act="availability-save">Save availability</button>
      <button type="button" class="link avail-discard" data-act="availability-discard">Discard changes</button>
    </div>`;
  }
  if (Date.now() < savedUntil) {
    return html`<div class="sticky-actions availability-bar is-saved" role="status">
      <span class="primary avail-save">${icon('check')}Saved</span>
    </div>`;
  }
  return '';
}

const dayLabel = key => key === '*' ? 'All day' : timeLabel(key);

function availabilityGroup(title, note, body) {
  return html`<section class="settings-group"><h3 class="settings-label card-subtitle">${title}</h3>${body}${note ? html`<p class="hint settings-foot">${note}</p>` : ''}</section>`;
}

function availability() {
  // Availability belongs to the member's own sign-in, which View as does not have.
  if (viewingAs()) return html`<section class="card"><p class="hint">A member's availability is not shown while you view as them. Open it from Manage, Departments.</p></section>`;
  if (!departments.own && !departments.ownLoading) loadOwnProfiles();
  if (!departments.own) {
    return departments.ownError
      ? html`<section class="card"><p class="form-error">${departments.ownError}</p><button type="button" class="primary" data-act="availability-retry">Try again</button></section>`
      : empty('Loading your availability…');
  }
  if (!departments.own.length) {
    return html`<section class="card"><p class="hint">You are not on a department roster yet, so there is nothing to set. Your department leader adds you.</p></section>`;
  }
  const current = draft();
  const names = departments.own.map(profile => profile.departmentId);
  const others = differing();
  return html`<div class="availability">
    <p class="account-lede">Tap the days you can't serve. Leaders see this before they fill the schedule.</p>
    <p class="hint avail-applies">Applies to ${listText(names)}.</p>
    ${others.length ? html`<p class="hint warn">This page shows your times for ${names[0]}. ${listText(others)} ${others.length === 1 ? 'has' : 'have'} different times saved. Saving uses these times for all your departments.</p>` : ''}
    <div class="settings-group avail-days-group">${calendar(current)}${partDayCard(current)}</div>
    ${availabilityGroup('Every week', "Turn off a time you can never serve. It keeps you off that time on feast days too. To miss one date, tap it in the calendar.",
      html`<div class="settings-card availability-grid">${SERVICE_LABELS.filter(label => WEEKLY[label]).map(label => weekRow(current, label))}</div>`)}
    ${availabilityGroup('Feast days and special services', '',
      html`<div class="settings-card availability-grid">${SERVICE_LABELS.filter(label => !WEEKLY[label]).map(label => weekRow(current, label))}</div>`)}
    ${saveBar()}
  </div>`;
}

/* ---- settings ---- */

const CHEVRON = icon('chevron-right', { className: 'row-chevron' });
const ICON = {
  calendar: 'M5 6h14v14H5zM5 10h14M9 3.5v4M15 3.5v4',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  chat: 'M5 5h14v10H9l-4 4z',
  help: 'M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM9.6 9.5a2.5 2.5 0 0 1 4.8.8c0 1.6-2.4 2-2.4 3.5M12 16.8h.01',
  guide: 'M4 5.5A1.5 1.5 0 0 1 5.5 4H10a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4zM20 5.5A1.5 1.5 0 0 0 18.5 4H14a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6z',
  lock: 'M6.5 11h11v9h-11zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  phone: 'M7 3.5h10v17H7zM11 17.5h2',
  bell: 'M6.5 16v-5a5.5 5.5 0 0 1 11 0v5l1.5 2h-14zM10 20.5h4'
};
const tile = name => raw(`<span class="icon-tile" aria-hidden="true"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${ICON[name]}"/></svg></span>`);

function rowText(name, detail) {
  return html`<span class="row-text"><span class="row-name">${name}</span>${detail ? html`<span class="row-detail">${detail}</span>` : ''}</span>`;
}

/* A row that does something when tapped: icon tile, name and detail, chevron. */
function linkRow(icon, name, detail, attrs) {
  return html`<button type="button" class="settings-row is-link" ${raw(attrs)}>${tile(icon)}${rowText(name, detail)}${CHEVRON}</button>`;
}

function group(title, body, extra = '') {
  return html`<section class="settings-group${extra}"><h3 class="settings-label">${title}</h3>${body}</section>`;
}

function profileCard() {
  const name = nameOf(ui.me);
  return html`<div class="settings-profile">
    <span class="profile-initials" data-pastel="${memberPastel(ui.me)}" aria-hidden="true">${initials(name)}</span>
    <span class="row-text"><strong class="row-name">${name}</strong><span class="row-detail">${memberLine()}</span></span>
  </div>`;
}

/* Notifications: one black switch (the device's notifications, which carry
   new duties and the day-before reminder). */
function notificationGroup() {
  if (draftOnly) return '';
  const canNotify = 'Notification' in window && (feature('notifications') || feature('reminders'));
  if (!canNotify) return '';
  const body = Notification.permission === 'denied'
    ? html`<div class="settings-row">${tile('bell')}${rowText('Notifications are blocked', 'Allow them for this site in your browser settings to hear about new duties.')}</div>`
    : html`<label class="settings-row switch-row">${rowText('Notifications', 'New duties, and a little reminder before each duty')}
        <input type="checkbox" role="switch" class="switch" data-change="notify-switch"${notificationsOn() ? ' checked' : ''}></label>`;
  return group('Notifications', html`<div class="settings-card">${body}</div>${notifySettings()}`);
}

function calendarGroup() {
  const calendar = !draftOnly && feature('calendarExport');
  const android = /Android/i.test(navigator.userAgent);
  const open = !!ui.expanded['calendar-help'];
  const rows = [];
  if (calendar) {
    rows.push(android
      ? linkRow('calendar', 'Add duties to my calendar', 'Copy the link for Google Calendar', 'data-act="calendar-copy"')
      : linkRow('calendar', 'Add duties to my calendar', 'Apple, Google or Outlook', 'data-act="calendar-subscribe"'));
    if (!android) rows.push(linkRow('link', 'Copy calendar link', 'For Google Calendar on Android or a computer', 'data-act="calendar-copy"'));
  }
  if (calendar) {
    rows.push(html`<button type="button" class="settings-row is-link is-disclosure" data-act="expand" data-key="calendar-help" aria-expanded="${open ? 'true' : 'false'}" aria-controls="calendar-help">${tile('help')}${rowText('How the calendar link works', 'Your calendar follows the schedule')}${CHEVRON}</button>
      ${open ? html`<div class="settings-note" id="calendar-help">
        <p>Your phone calendar follows the schedule, so a moved service updates by itself.</p>
        <p>On Android, copy the link and add it in Google Calendar under Other calendars, From URL.</p>
      </div>` : ''}`);
  }
  if (calendar === false) rows.push(html`<p class="settings-note">The calendar link is turned off for everyone right now.</p>`);
  if (planAssistantAvailable()) {
    rows.push(linkRow('chat', 'Little Assistant', 'Questions, changes and feedback', 'data-act="ask-little"'));
    rows.push(html`<label class="settings-row little-placement-row">
      ${rowText('Assistant position', 'On this device')}
      <select data-little-placement data-change="little-placement" aria-label="Assistant position">
        ${[['floating','Floating'],['bar','Navigation bar'],['hidden','Hidden']].map(([value,label]) => html`<option value="${value}" ${raw(littlePlacement() === value ? 'selected' : '')}>${label}</option>`)}
      </select></label>`);
  }
  rows.push(linkRow('guide', 'How the app works', 'Short guide with pictures', 'data-act="account" data-view="help"'));
  if (isDuoApp()) {
    const open = !!ui.expanded['screen-check'];
    rows.push(html`<button type="button" class="settings-row is-link is-disclosure" data-act="expand" data-key="screen-check" aria-expanded="${open ? 'true' : 'false'}" aria-controls="screen-check">${tile('phone')}${rowText('Screen check', 'The sizes this phone gives the app')}${CHEVRON}</button>
      ${open ? html`<div class="settings-note" id="screen-check"><p style="white-space:pre-line">${screenReport()}</p><p>Take a screenshot of this if the layout looks wrong.</p></div>` : ''}`);
  }
  return group('Calendar and help', html`<div class="settings-card">${rows}</div>`);
}

/* Your color: the soft pastel next to your name. The one from your name is
   first picked; any other is kept on this device. */
function colorGroup() {
  const current = memberPastel(ui.me);
  return group('Your color', html`<div class="settings-card">
    <div class="pastel-swatches" role="radiogroup" aria-label="Your color">
      ${PASTELS.map(color => html`<button type="button" class="pastel-swatch" data-pastel="${color}" data-act="pastel-pick" data-color="${color}" role="radio" aria-checked="${color === current}" aria-label="${color[0].toUpperCase() + color.slice(1)}"></button>`)}
    </div>
    <p class="settings-note">It colors your initials in the menu and here.${chosenPastel(ui.me) ? ' Others see the color picked from your name.' : ''}</p>
  </div>`);
}

function pinGroup() {
  const open = !!ui.expanded['change-pin'];
  return group('Security', html`<div class="settings-card account-pin">
    ${open
      ? html`<div class="settings-row is-open">${tile('lock')}${rowText('Change your PIN', 'Pick 4 to 6 digits that only you know.')}</div>
        <div class="settings-form">${pinForm(html`<button type="button" class="ghost" data-act="pin-cancel">Cancel</button>`)}</div>`
      : linkRow('lock', 'Change your PIN', 'If you still use the PIN you were first given', 'data-act="pin-open"')}
    <p class="settings-note">Forgot your PIN? Your department leader or an administrator can return your account to PIN setup. You then choose a new one when you sign in.</p>
  </div>`);
}

function settings() {
  return html`<div class="settings">
    ${profileCard()}
    ${colorGroup()}
    ${notificationGroup()}
    ${calendarGroup()}
    ${pinGroup()}
    ${welcomeRow()}
    <button type="button" class="settings-sign-out" data-act="sign-out">Sign out</button>
  </div>`;
}

const TITLES = { availability: 'My availability', 'view-as': 'View as someone', help: 'How the app works' };

export function render() {
  const view = accountView();
  const title = TITLES[view] || ACCOUNT_VIEWS[view] || 'Settings';
  const body = view === 'availability' ? availability() : view === 'view-as' && canViewAs() ? viewAs.render()
    : view === 'help' ? help.render() : view === 'serving' ? serving.render() : view === 'whats-new' ? whatsNew.render() : view === 'tasks' ? tasks.render() : settings();
  return html`<div class="account-view is-${view === 'view-as' && !canViewAs() ? 'settings' : view || 'settings'}">
    <div class="account-head">${view === 'tasks' ? html`<button type="button" class="account-back" data-act="account-back" data-swipe-back aria-label="Back">${icon('chevron-left')}</button>` : ''}<h2 class="screen-title" tabindex="-1">${title}</h2></div>
    ${body}
  </div>`;
}

export function mounted() {
  if (accountView() === 'help') help.fit();
  if (accountView() === 'serving') serving.mounted();
  if (accountView() === 'tasks') tasks.mounted();
}

function change(update) {
  const current = draft();
  update(current);
  ui.availabilityChanged = true;
  redraw();
}

/* Leaving Availability with changes not saved asks first (tabs, swipes,
   the logo, the account menu, signing out); leaving anyway drops them. A
   reload or closing the app asks through the browser. */
setLeaveGuard((_tab, options = {}) => {
  if (!unsaved() || accountView() !== 'availability' || options.account === 'availability') return true;
  if (!confirm('Your availability changes are not saved. Leave without saving them?')) return false;
  discard();
  return true;
});
window.addEventListener('beforeunload', event => {
  if (!unsaved()) return;
  event.preventDefault();
  event.returnValue = '';
});

defineActions({
  'little-placement': {
    allowed: () => planAssistantAvailable(),
    run: el => setLittlePlacement(el.value)
  },
  'pastel-pick': el => { choosePastel(ui.me, el.dataset.color); redraw(); },
  'availability-week': el => change(current => { current.recurring[el.dataset.key] = el.checked ? 'available' : 'unavailable'; }),
  'availability-day': el => {
    const date = el.dataset.date;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < todayISO()) return;
    change(current => {
      // A whole day off replaces that day's time-specific entries: a time
      // marked available would otherwise still win over it (availabilityOn,
      // the server's effectiveAvailability).
      let day = Object.assign({}, current.exceptions[date]);
      if (day['*'] === 'unavailable') delete day['*']; else day = { '*': 'unavailable' };
      if (Object.keys(day).length) current.exceptions[date] = day; else delete current.exceptions[date];
    });
  },
  'availability-month': el => { shownMonth = addMonths(calendarMonth(), Number(el.dataset.step) || 0); redraw(); },
  'availability-add': form => {
    const values = new FormData(form);
    const date = String(values.get('date') || ''), key = String(values.get('key') || '*'), status = String(values.get('status'));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    change(current => { current.exceptions[date] = Object.assign({}, current.exceptions[date], { [key]: status }); });
  },
  'availability-remove': el => change(current => {
    const day = current.exceptions[el.dataset.date];
    if (!day) return;
    delete day[el.dataset.key];
    if (!Object.keys(day).length) delete current.exceptions[el.dataset.date];
  }),
  'availability-save': async () => {
    if (!await saveOwnAvailability(draft())) return;
    discard();
    savedUntil = Date.now() + 2000;
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => { savedUntil = 0; if (accountView() === 'availability') redraw(); }, 2050);
    redraw();
  },
  'availability-discard': () => { discard(); redraw(); },
  'availability-retry': () => { departments.ownError = ''; loadOwnProfiles(true); },
  'pin-open': () => { ui.expanded['change-pin'] = true; ui.signIn.error = ''; redraw(); },
  'pin-cancel': () => { ui.expanded['change-pin'] = false; ui.signIn.error = ''; redraw(); }
});
