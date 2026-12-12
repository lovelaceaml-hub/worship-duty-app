/* Two tabs drawn here (calendar.js draws them, detail.js a service's own
   page): My Duty (the member's own duties) and the Schedule (a calendar
   of the member's departments' services with the chosen day's card under
   it). The View options button in the header opens a small popover with
   Week or Month (Month unless the member chose Week) and, on the Schedule,
   a checklist of departments. The choices are kept on this device.

   Week or Month is paged by the month changer (ui/month-changer.js). Until
   the member pages, both follow the next service: the one under way (for
   20 minutes after it starts, shown as "Now"), else the next to start. */
import { html, plural } from '../../html.js';
import { defineActions } from '../../actions.js';
import { data, ui, feature, readText, writeText } from '../../store.js';
import { render as redraw, goTo } from '../../render.js';
import { DEPARTMENTS } from '../../config/duties.js';
import { serviceId, byStart, startsAt, isUpcoming, isNow, departmentHasAssignments, dutiesOf } from '../../lib/services.js';
import { addDays, addMonths, monthsBetween, monthName, monthShort, dayOfMonth, todayISO } from '../../lib/dates.js';
import { canManageAnyDepartment, onlyDepartment, memberDepartments } from '../../services/access.js';
import { markDutiesSeen } from '../../services/notifications.js';
import { draftOnly } from '../../preview.js';
import { canOpenServiceFromSchedule, openServiceFromSchedule, scheduleManageDepartment } from '../manage/services.js';
import { isCurrent } from '../../ui/components.js';
import { sheepEmpty, poseFor } from '../../ui/sheep-art.js';
import { mountDutyList } from '../my-duties.js';
import * as calendar from './calendar.js';
import { watchPinned } from '../../ui/motion.js';

const MODES = ['week', 'month'];
const ALL = DEPARTMENTS.map(department => department.name);
const VIEW_KEY = 'wds-schedule-view';

export function render({ entering = false } = {}) {
  if (entering) ui.schedule.filters = false;   // View options does not stay open across tabs
  return calendar.render({ entering });
}

/* ---- the member's choices ---- */

/* Week or Month, as the member left it on this device; Month at first. */
export function mode() {
  const value = ui.schedule.mode || readText(VIEW_KEY, 'month');
  return value === 'week' ? 'week' : 'month';
}

/* The departments the member is in (just the separate one, for a member
   who may see only that). */
export function myDepartments() {
  const only = onlyDepartment();
  return only ? [only] : ui.me ? memberDepartments() : [];
}

/* 'mine' on the My Duty tab, else 'department' (the Schedule tab). */
export function scope() {
  return ui.me && ui.tab === 'my' ? 'mine' : 'department';
}

/* The departments the Schedule tab shows: the member's own until they
   pick others in View options (every one for a member in none). */
const defaultDepartments = () => myDepartments().length ? myDepartments() : ALL;
export function departments() {
  const only = onlyDepartment();
  if (only) return [only];
  const picked = ui.schedule.departments;
  return Array.isArray(picked) ? ALL.filter(name => picked.includes(name)) : defaultDepartments();
}
const everyDepartment = list => list.length === ALL.length;
export function picksChanged() {
  const shown = departments(), usual = defaultDepartments();
  return shown.length !== usual.length || shown.some(name => !usual.includes(name));
}

/* The one department shown, else 'All' (for "Edit assignments" and the
   plan assistant). */
export function shownDepartment() {
  if (scope() === 'mine') return 'All';
  const list = departments();
  return list.length === 1 ? list[0] : 'All';
}

/* The departments a service's page lists: all of them (the separate one
   alone for a member who may see only that). */
export function pageDepartments() {
  return onlyDepartment() ? [onlyDepartment()] : ALL;
}

/* ---- what is on the schedule ---- */

function inScope(service, where = scope()) {
  if (where === 'mine') return dutiesOf(ui.me, [service]).length > 0;
  const list = departments();
  return everyDepartment(list) || list.some(name => departmentHasAssignments(service, name));
}

/* The departments a day card lists, in order, each with its filled
   duties: those shown on the Schedule tab that have any. */
export function departmentDuties(service) {
  const assignments = service.assignments || {};
  const shown = departments();
  return DEPARTMENTS.filter(department => shown.includes(department.name))
    .map(department => ({ department, duties: department.duties.filter(duty => assignments[duty]) }))
    .filter(group => group.duties.length);
}

/* Services in the view, oldest first: those still to come or under way,
   and those already held where the app shows past services. */
function shownServices() {
  return data.services.filter(service => Number.isFinite(startsAt(service)) && (isCurrent(service) || feature('pastServices')) && inScope(service)).sort(byStart);
}

/* Of services in start order: the one under way (the later one if two
   overlap), else the next to start, else none. */
function nowOrNext(services) {
  return services.filter(service => isNow(service)).pop() || services.find(service => isUpcoming(service)) || null;
}

export const weekday = iso => new Date(iso + 'T12:00:00').getDay();
export const weekOf = iso => addDays(iso, -weekday(iso));
const weeksBetween = (from, to) => Math.round((new Date(to + 'T12:00:00') - new Date(from + 'T12:00:00')) / (7 * 864e5));

/* "Dec 7 – 13", or "Dec 28 – Jan 3" */
export function weekRange(start) {
  const end = addDays(start, 6);
  return monthShort(start) + ' ' + dayOfMonth(start) + ' – ' + (end.slice(0, 7) === start.slice(0, 7) ? '' : monthShort(end) + ' ') + dayOfMonth(end);
}

/* What the view shows: the week or month (following the next service until
   the member pages), its services, those to come and those held, the next
   service, the chosen day (the next service's, else the last held) and the
   chosen service that day (a time tab, else the next, else the first). */
export function selection() {
  const all = shownServices();
  const next = nowOrNext(all);
  const today = todayISO();
  const anchor = next ? next.date : today;
  const view = mode();
  let from, to, offset;
  if (view === 'week') {
    from = ui.schedule.week || weekOf(anchor);
    to = addDays(from, 6);
    offset = weeksBetween(weekOf(today), from);
  } else {
    const month = ui.schedule.month || anchor.slice(0, 7);
    from = month + '-01';
    to = addDays(addMonths(month, 1) + '-01', -1);
    offset = monthsBetween(today.slice(0, 7), month);
  }
  const items = all.filter(service => service.date >= from && service.date <= to);
  const upcoming = items.filter(isCurrent);
  const held = items.filter(service => !isCurrent(service));
  const days = [...new Set(items.map(service => service.date))];
  const first = upcoming[0];
  const picked = ui.schedule.date && ui.schedule.date >= from && ui.schedule.date <= to ? ui.schedule.date : '';
  const date = picked || (first ? first.date : days[days.length - 1] || '');
  const onDay = items.filter(service => service.date === date);
  const service = onDay.find(item => serviceId(item) === ui.schedule.time) || onDay.find(isCurrent) || onDay[0] || null;
  return { mode: view, from, to, offset, items, upcoming, held, next: first || null, date, days, onDay, service };
}

/* "2 served · 6 to go", from the member's own duties in the services
   held and to come in the view; without any, how many services. */
export function tally(sel) {
  const where = data.services.filter(service => service.date >= sel.from && service.date <= sel.to && Number.isFinite(startsAt(service)));
  const mine = dutiesOf(ui.me, where);
  if (!mine.length) return sel.items.length ? plural(sel.items.length, 'service') : '';
  const served = mine.filter(item => !isCurrent(item.service)).length;
  return served + ' served · ' + (mine.length - served) + ' to go';
}

/* The service whose page is open. */
export function detailService() {
  const id = ui.schedule.detail;
  return id ? data.services.find(service => serviceId(service) === id) || null : null;
}

/* Another screen (search, My Duty) shows one service: the Schedule tab
   at its week or month, its day and its time picked, with the
   member's own departments there added to those shown. */
export function scheduleAt(service) {
  const id = serviceId(service);
  Object.assign(ui.schedule, { month: service.date.slice(0, 7), week: weekOf(service.date), date: service.date, time: id, detail: '', filters: false });
  // The member's own duties there show, and the service is in view.
  const theirs = dutiesOf(ui.me, [service]).map(item => item.department.name);
  if (theirs.some(name => !departments().includes(name))) ui.schedule.departments = ALL.filter(name => departments().includes(name) || theirs.includes(name));
  if (!inScope(service, 'department')) ui.schedule.departments = ALL.slice();
  ui.scheduleFocus = id;
}

/* ---- shared pieces ---- */

export function editLink(service) {
  const department = scheduleManageDepartment(shownDepartment());
  if (!canManageAnyDepartment() || !canOpenServiceFromSchedule(serviceId(service), department)) return '';
  const label = !draftOnly && isUpcoming(service) ? 'Edit assignments' : 'Review assignments';
  return html`<button type="button" class="link edit-link" data-act="schedule-edit" data-service="${serviceId(service)}">${label}</button>`;
}

/* An empty view, with a way out when the departments picked caused it. */
export function noServices(sel) {
  const where = sel.mode === 'week' ? 'this week' : 'in ' + monthName(sel.from.slice(0, 7));
  const mine = scope() === 'mine';
  const text = mine ? (ui.me ? 'No duties for you ' + where + '.' : 'Sign in to see your duties.')
    : !departments().length ? 'Choose a department in View options.' : 'No services ' + where + '.';
  const action = !mine && !onlyDepartment() ? html`<button type="button" class="link" data-act="schedule-filters">View options</button>` : '';
  return sheepEmpty({ pose: poseFor(text), title: text, className: 'schedule-empty sch-empty', action });
}

/* ---- motion between redraws (styles/board-schedule.css) ----
   A new day, time or month draws the page anew, so what moves is staged:
   before the redraw a copy of the day card (and for a month, the grid) is
   kept; after it, the copy goes out one way over the new card coming in
   from the other, and the ink circle slides from the day it was on. Under
   Reduce Motion the new card only fades in. */
const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
let outgoing = null;

function stage(kind, dir) {
  const view = document.getElementById('view');
  if (!view || !dir) { outgoing = null; return; }
  const copy = selector => {
    const el = reduced() ? null : view.querySelector(selector);
    if (!el) return null;
    const clone = el.cloneNode(true);
    // A copy that nothing can find, focus or read.
    [clone, ...clone.querySelectorAll('*')].forEach(node => {
      node.removeAttribute('id');
      Array.from(node.attributes).forEach(attribute => { if (attribute.name.startsWith('data-') || attribute.name.startsWith('aria-')) node.removeAttribute(attribute.name); });
    });
    return clone;
  };
  outgoing = { kind, dir, card: copy('.sch-daycard'), grid: kind === 'month' ? copy('.sch-grid') : null, at: Date.now() };
}

function overlay(host, clone, className) {
  if (!host || !clone) return;
  const out = document.createElement('div');
  out.className = className;
  out.setAttribute('aria-hidden', 'true');
  out.inert = true;
  out.append(...clone.childNodes);
  if (className === 'sch-grid-out') {
    out.classList.add('sch-grid');
    out.style.setProperty('--rows', clone.style.getPropertyValue('--rows'));
    out.style.top = host.querySelector('.sch-grid').offsetTop + 'px';
    out.querySelectorAll('.cal-sel').forEach(el => el.remove());
  }
  host.append(out);
  const done = () => out.remove();
  out.addEventListener('animationend', done, { once: true });
  setTimeout(done, 400);
}

function playStaged(view) {
  // The circle slides from where it was to the chosen day.
  const circle = view.querySelector('.cal-sel[data-to]');
  if (circle) {
    void circle.offsetWidth;
    circle.setAttribute('style', circle.dataset.to);
    circle.removeAttribute('data-to');
    view.querySelectorAll('.sch-cell[data-arriving]').forEach(cell => cell.removeAttribute('data-arriving'));
  }
  const was = outgoing;
  outgoing = null;
  if (!was || Date.now() - was.at > 600) return;
  const root = view.querySelector('.schedule-calendar');
  if (!root) return;
  root.style.setProperty('--dir', String(was.dir));
  const card = view.querySelector('.sch-daycard');
  if (was.kind === 'month') {
    root.classList.add('is-paging');
    const month = view.querySelector('.sch-month');
    if (month) month.classList.add('is-paging');
    overlay(month, was.grid, 'sch-grid-out');
  } else if (card) {
    card.classList.add('is-changing');
    overlay(card, was.card, 'sch-daycard-out');
  }
}

/* ---- after a redraw ---- */

/* The control a member came back to (from editing a service, from a
   service's page, a day or a time picked, or the View options). */
let focusAfter = '';
export function mounted(view) {
  mountDutyList(view);
  playStaged(view);
  watchPinned(view.querySelectorAll('.sch-daycard-title'));
  if (focusAfter) {
    const target = view.querySelector(focusAfter) || document.querySelector(focusAfter);
    focusAfter = '';
    if (target) target.focus({ preventScroll: true });
    return;
  }
  const id = ui.scheduleFocus;
  ui.scheduleFocus = '';
  if (id) {
    const key = '[data-service="' + CSS.escape(id) + '"]';
    const box = view.querySelector('.sch-detail' + key + ', .sch-card' + key);
    const target = box && (box.querySelector('[data-act="schedule-edit"]') || box.querySelector('.sch-card-head'));
    if (!target) return;
    target.focus({ preventScroll: true });
    if (box.matches('.sch-detail')) return;
    const top = box.closest('.sch-daycard').getBoundingClientRect().top;
    const head = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--label-top')) || 0;
    if (top < head || top > innerHeight * 0.6) window.scrollTo({ top: Math.max(0, scrollY + top - head - 10), behavior: 'instant' });
  }
}

/* ---- actions ---- */

function closeFilters() {
  if (!ui.schedule.filters) return false;
  ui.schedule.filters = false;
  return true;
}

defineActions({
  /* Week or Month, in View options (which stays open). */
  'schedule-mode': {
    public: true,
    run: el => {
      const value = MODES.includes(el.dataset.mode) ? el.dataset.mode : 'month';
      ui.schedule.mode = value;
      writeText(VIEW_KEY, value);
      Object.assign(ui.schedule, { week: '', month: '', date: '', time: '' });
      focusAfter = '[data-act="schedule-mode"][data-mode="' + value + '"]';
      redraw();
    }
  },
  /* The month changer: a week or a month back or on. */
  'schedule-step': {
    public: true,
    run: el => {
      const step = Number(el.dataset.step) || 0;
      const sel = selection();
      stage('month', Math.sign(step));
      if (sel.mode === 'week') ui.schedule.week = addDays(sel.from, 7 * step);
      else ui.schedule.month = addMonths(sel.from.slice(0, 7), step);
      Object.assign(ui.schedule, { date: '', time: '' });
      redraw();
    }
  },
  /* A day in the calendar: its card shows under it. */
  'schedule-day': {
    public: true,
    run: el => {
      const was = selection().date;
      stage('day', was && el.dataset.date !== was ? (el.dataset.date > was ? 1 : -1) : 0);
      ui.schedule.date = el.dataset.date;
      ui.schedule.time = '';
      focusAfter = '.sch-cell[data-date="' + CSS.escape(el.dataset.date) + '"]';
      redraw();
    }
  },
  /* A time tab on the day card. */
  'schedule-time': {
    public: true,
    run: el => {
      const ids = selection().onDay.map(serviceId);
      const from = ids.indexOf(serviceId(selection().service || {})), to = ids.indexOf(el.dataset.service);
      stage('day', from >= 0 && to >= 0 && from !== to ? Math.sign(to - from) : 0);
      ui.schedule.time = el.dataset.service;
      focusAfter = '.sch-time[data-service="' + CSS.escape(el.dataset.service) + '"]';
      redraw();
    }
  },
  /* View options: the header button (My Duty and Schedule) opens or closes it. */
  'schedule-filters': {
    public: true,
    run: () => {
      ui.schedule.filters = !ui.schedule.filters;
      focusAfter = ui.schedule.filters ? '.sch-pop [aria-pressed="true"]' : '.header [data-act="schedule-filters"]';
      redraw();
    }
  },
  /* One department in the Filter, on or off at once. */
  'schedule-department': {
    public: true,
    run: el => {
      const name = el.dataset.department;
      const now = departments();
      ui.schedule.departments = now.includes(name) ? now.filter(item => item !== name) : ALL.filter(item => item === name || now.includes(item));
      focusAfter = '#' + el.id;
      redraw();
    }
  },
  /* The Filter's shortcuts: every department, or the member's own. */
  'schedule-departments': {
    public: true,
    run: el => {
      ui.schedule.departments = el.dataset.set === 'mine' ? myDepartments().slice() : ALL.slice();
      focusAfter = '#' + el.id;
      redraw();
    }
  },
  /* A service's own page. */
  'schedule-service': {
    public: true,
    run: el => {
      const service = data.services.find(item => serviceId(item) === el.dataset.service);
      if (!service) return;
      ui.schedule.detail = el.dataset.service;
      ui.schedule.filters = false;
      redraw();
      window.scrollTo({ top: 0 });
      document.getElementById('schedule-detail-title')?.focus({ preventScroll: true });
    }
  },
  'schedule-back': {
    public: true,
    run: el => {
      ui.schedule.detail = '';
      ui.schedule.cantPick = '';
      const id = CSS.escape(el.dataset.service || '');
      focusAfter = '.sch-card[data-service="' + id + '"] .sch-card-head';
      redraw();
    }
  },
  /* "Can't make it" writes the change request on My Duties. */
  'schedule-cant-make': {
    allowed: el => {
      const service = data.services.find(item => serviceId(item) === el.dataset.service);
      return !!service && (service.assignments || {})[el.dataset.duty] === ui.me;
    },
    /* My Duties opens its "Can't make it" sheet for this duty. */
    run: el => {
      ui.requestDraft = { owner: ui.me, key: el.dataset.service + ':' + el.dataset.duty, note: '', reason: '', busy: false };
      ui.schedule.cantPick = '';
      if (!goTo('my')) { ui.requestDraft = null; return; }
      markDutiesSeen();
    }
  },
  /* "Can't make it" on a service where the member has more than one duty:
     show or hide the choice of which. */
  'schedule-cant-pick': {
    allowed: el => dutiesOf(ui.me, data.services.filter(item => serviceId(item) === el.dataset.service)).length > 1,
    run: el => {
      const id = el.dataset.service;
      ui.schedule.cantPick = ui.schedule.cantPick === id ? '' : id;
      focusAfter = ui.schedule.cantPick ? '#sch-cant-which .sch-cant-duty' : '[data-act="schedule-cant-pick"]';
      redraw();
    }
  },
  'schedule-edit': {
    allowed: () => canManageAnyDepartment(),
    run: el => {
      const id = el.dataset.service;
      const service = data.services.find(item => serviceId(item) === id);
      if (!service) return;
      const department = scheduleManageDepartment(shownDepartment());
      const schedule = structuredClone(ui.schedule);
      Object.assign(schedule, { filters: false });
      openServiceFromSchedule(id, { serviceId: id, schedule, tab: ui.tab === 'my' ? 'my' : 'schedule', department, planMonth: service.date.slice(0, 7) }, department);
    }
  }
});

/* My Duty or the Schedule is in front (not an account view under 'my'). */
const onScheduleTabs = () => ui.tab === 'schedule' || (ui.tab === 'my' && !ui.account);

/* View options closes on a tap outside it, or Escape. */
document.addEventListener('pointerdown', event => {
  if (!ui.schedule.filters || !onScheduleTabs()) return;
  if (!event.target.closest || event.target.closest('.sch-pop, .header [data-act="schedule-filters"]')) return;
  // A tap on another control redraws anyway, with the Filter closed.
  if (closeFilters() && !event.target.closest('[data-act], [data-change]')) redraw();
}, true);
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !ui.schedule.filters || !onScheduleTabs()) return;
  closeFilters();
  focusAfter = '.header [data-act="schedule-filters"]';
  redraw();
});
