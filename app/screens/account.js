/* The account menu's views, shown inside My Duties: Availability,
   Settings, and View as for an administrator (screens/view-as.js).
   Availability: one weekly pattern and one list of days that are different,
   saved to every department the member belongs to. Nothing is stored until
   Save: a bar says so meanwhile, and leaving the view asks first. Duties the
   member can no longer make are flagged for their leader to fill.
   Settings: notifications, the calendar link, and the PIN. */
import { html, raw } from '../html.js';
import { defineActions } from '../actions.js';
import { data, ui, feature, nameOf } from '../store.js';
import { draftOnly } from '../preview.js';
import { initials } from '../lib/names.js';
import { isAdmin, canManageAnyDepartment } from '../services/access.js';
import { notificationsOn } from '../services/notifications.js';
import { openPlanAssistant, planAssistantAvailable } from './manage/plan-assistant.js';
import { bell, mountedWhatsNew, closeWhatsNew } from '../ui/whats-new.js';
import { render as redraw, setLeaveGuard } from '../render.js';
import { empty } from '../ui/components.js';
import { accountView, ACCOUNT_VIEWS } from '../ui/header.js';
import * as viewAs from './view-as.js';
import { viewingAs, canViewAs } from '../services/view-as.js';
import { pinForm } from './lock.js';
import { SERVICE_LABELS } from '../config/duties.js';
import { departments, loadOwnProfiles } from '../services/rosters.js';
import { saveOwnAvailability } from '../services/departments.js';
import { normalizeAvailability, timeKey, timeLabel } from '../lib/availability.js';
import { longDate, todayISO } from '../lib/dates.js';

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

function weekRow(current, label) {
  const key = timeKey(label);
  const on = current.recurring[key] !== 'unavailable';
  return html`<label class="availability-row settings-row"><span class="availability-label row-text"><span class="row-name">${label}</span>${WEEKLY[label] ? html`<small class="row-detail">${WEEKLY[label]}</small>` : ''}</span>
    <select class="pill-select ${on ? '' : 'is-off'}" data-change="availability-week" data-key="${key}">
      <option value="available"${on ? ' selected' : ''}>Available</option>
      <option value="unavailable"${on ? '' : ' selected'}>Not available</option>
    </select></label>`;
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
  const dates = Object.keys(current.exceptions).sort().filter(date => date >= todayISO());
  return html`<div class="availability">
    <p class="hint account-lede">Applies to ${listText(names)}. Your leaders see the same record.</p>
    ${others.length ? html`<p class="hint warn">This page shows your times for ${names[0]}. ${listText(others)} ${others.length === 1 ? 'has' : 'have'} different times saved. Saving uses these times for all your departments.</p>` : ''}
    ${availabilityGroup('Every week', 'Not available keeps you off every one of these services, feast days included. To miss one date, add it under Days that are different.',
      html`<div class="settings-card availability-grid">${SERVICE_LABELS.filter(label => WEEKLY[label]).map(label => weekRow(current, label))}</div>`)}
    ${availabilityGroup('Feast days and special services', '',
      html`<div class="settings-card availability-grid">${SERVICE_LABELS.filter(label => !WEEKLY[label]).map(label => weekRow(current, label))}</div>`)}
    ${availabilityGroup('Days that are different', 'A day here overrides the weekly pattern for that date.', html`<div class="settings-card">
      ${dates.length ? html`<div class="exceptions">${dates.map(date => Object.entries(current.exceptions[date]).map(([key, status]) => html`
        <div class="exception settings-row"><span class="row-text"><strong class="row-name">${longDate(date)}</strong><span class="row-detail">${dayLabel(key)}</span></span>
          <span class="exception-status is-${status}"><span class="status-dot" aria-hidden="true"></span>${status === 'available' ? 'Available' : 'Not available'}</span>
          <button type="button" class="link danger" data-act="availability-remove" data-date="${date}" data-key="${key}">Remove</button></div>`))}</div>`
        : html`<p class="settings-row availability-none">No days added.</p>`}
      <form class="inline-form exception-form" data-act="availability-add">
        <input type="date" name="date" min="${todayISO()}" required aria-label="Date">
        <select name="key" aria-label="Service time"><option value="*">All day</option>
          ${SERVICE_LABELS.map(label => html`<option value="${timeKey(label)}">${label}</option>`)}</select>
        <select name="status" aria-label="Available or not"><option value="unavailable">Not available</option><option value="available">Available</option></select>
        <button type="submit" class="ghost">Add day</button>
      </form>
    </div>`)}
    ${unsaved() ? html`<div class="sticky-actions availability-unsaved">
      <p class="availability-unsaved-text">Unsaved changes. Save them to tell your leaders.</p>
      <div class="button-row">
        <button type="button" class="primary" data-act="availability-save">Save availability</button>
        <button type="button" class="ghost" data-act="availability-discard">Discard changes</button>
      </div>
    </div>` : ''}
  </div>`;
}

/* ---- settings ---- */

const CHEVRON = raw('<svg class="row-chevron" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>');
const ICON = {
  calendar: 'M5 6h14v14H5zM5 10h14M9 3.5v4M15 3.5v4',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  chat: 'M5 5h14v10H9l-4 4z',
  help: 'M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM9.6 9.5a2.5 2.5 0 0 1 4.8.8c0 1.6-2.4 2-2.4 3.5M12 16.8h.01',
  lock: 'M6.5 11h11v9h-11zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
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
  const mine = Object.keys(data.rosters || {}).filter(department => (data.rosters[department] || []).includes(ui.me)).sort();
  const role = isAdmin() ? 'Administrator' : canManageAnyDepartment() ? 'Leader' : 'Member';
  return html`<div class="settings-profile">
    <span class="profile-initials" aria-hidden="true">${initials(name)}</span>
    <span class="row-text"><strong class="row-name">${name}</strong><span class="row-detail">${[mine.join(', '), role].filter(Boolean).join(' · ')}</span></span>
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
    : html`<label class="settings-row switch-row">${rowText('Notifications', 'New duties, and a reminder the day before')}
        <input type="checkbox" role="switch" class="switch" data-change="notify-switch"${notificationsOn() ? ' checked' : ''}></label>`;
  return group('Notifications', html`<div class="settings-card">${body}</div>`);
}

function calendarGroup() {
  const calendar = !draftOnly && feature('calendarExport');
  const android = /Android/i.test(navigator.userAgent);
  const assistant = planAssistantAvailable();
  const open = !!ui.expanded['calendar-help'];
  const rows = [];
  if (calendar) {
    rows.push(android
      ? linkRow('calendar', 'Add duties to my calendar', 'Copy the link for Google Calendar', 'data-act="calendar-copy"')
      : linkRow('calendar', 'Add duties to my calendar', 'Apple, Google or Outlook', 'data-act="calendar-subscribe"'));
    if (!android) rows.push(linkRow('link', 'Copy calendar link', 'For Google Calendar on Android or a computer', 'data-act="calendar-copy"'));
  }
  if (assistant) rows.push(linkRow('chat', 'Ask Little Assistant', 'Questions, changes and feedback', 'data-act="settings-assistant"'));
  if (calendar) {
    rows.push(html`<button type="button" class="settings-row is-link is-disclosure" data-act="expand" data-key="calendar-help" aria-expanded="${open ? 'true' : 'false'}" aria-controls="calendar-help">${tile('help')}${rowText('How the calendar link works', 'Your calendar follows the schedule')}${CHEVRON}</button>
      ${open ? html`<div class="settings-note" id="calendar-help">
        <p>Your phone calendar follows the schedule, so a moved service updates by itself.</p>
        <p>On Android, copy the link and add it in Google Calendar under Other calendars, From URL.</p>
      </div>` : ''}`);
  }
  if (!rows.length) return calendar === false && !assistant ? group('Calendar and help', html`<div class="settings-card"><p class="settings-note">The calendar link is turned off for everyone right now.</p></div>`) : '';
  return group('Calendar and help', html`<div class="settings-card">${rows}</div>`);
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
    ${notificationGroup()}
    ${calendarGroup()}
    ${pinGroup()}
    <button type="button" class="settings-sign-out" data-act="sign-out">Sign out</button>
  </div>`;
}

export function render() {
  const view = accountView();
  if (view !== 'settings') closeWhatsNew();
  const title = ACCOUNT_VIEWS[view] || 'Settings';
  return html`<div class="account-view is-${view || 'settings'}">
    ${view === 'settings'
      ? html`<div class="account-head"><h2 class="screen-title" tabindex="-1">${title}</h2>${bell()}</div>`
      : html`<h2 class="screen-title" tabindex="-1">${title}</h2>`}
    ${view === 'availability' ? availability() : view === 'view-as' && canViewAs() ? viewAs.render() : settings()}
  </div>`;
}

export function mounted(view) { mountedWhatsNew(view); }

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
  'availability-week': el => change(current => { current.recurring[el.dataset.key] = el.value === 'available' ? 'available' : 'unavailable'; }),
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
    redraw();
  },
  'availability-discard': () => { discard(); redraw(); },
  'availability-retry': () => { departments.ownError = ''; loadOwnProfiles(true); },
  'pin-open': () => { ui.expanded['change-pin'] = true; ui.signIn.error = ''; redraw(); },
  'pin-cancel': () => { ui.expanded['change-pin'] = false; ui.signIn.error = ''; redraw(); },
  'settings-assistant': { public: true, allowed: () => planAssistantAvailable(), run: () => openPlanAssistant() }
});
