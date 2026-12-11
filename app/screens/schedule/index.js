/* The Schedule tab (calendar.js draws it): Week, Month and All, a service's
   own page (detail.js), and the tools built here: the view switch, the
   Filter chip with search, the department filter and past services, month
   navigation, "Edit assignments" for leaders, and the list of all services,
   a page at a time. Until a member picks a day, the Schedule follows the
   service under way (for 20 minutes after it starts, shown as "Now"), else
   the next one. */
import { html, plural, raw } from '../../html.js';
import { defineActions } from '../../actions.js';
import { data, ui, feature, nameOf, readText, writeText } from '../../store.js';
import { render as redraw, goTo } from '../../render.js';
import { DEPARTMENTS, dutyName, departmentNamed } from '../../config/duties.js';
import { serviceId, byStart, startsAt, isUpcoming, isNow, departmentHasAssignments, dutiesOf } from '../../lib/services.js';
import { addMonths, monthName, longDate, shortDate, todayISO } from '../../lib/dates.js';
import { canManageAnyDepartment, onlyDepartment } from '../../services/access.js';
import { markDutiesSeen } from '../../services/notifications.js';
import { draftOnly } from '../../preview.js';
import { canOpenServiceFromSchedule, openServiceFromSchedule, scheduleManageDepartment } from '../manage/services.js';
import { serviceList, isCurrent, departmentSelect } from '../../ui/components.js';
import { toggleCard } from './cards.js';
import * as calendar from './calendar.js';
import { viewOptions, openViewOptions } from '../../ui/header-tools.js';
import { sheepEmpty, poseFor } from '../../ui/sheep-art.js';

const PAGE = 12; // services in the list before "Show more services"
const MODES = ['week', 'day', 'all'];

ui.departmentFilter = (function saved() {
  const value = readText('wds-dept', 'All');
  return value === 'All' || DEPARTMENTS.some(department => department.name === value) ? value : 'All';
})();

/* Week or Month, as the member left it. */
ui.schedule.mode = readText('wds-schedule-view', 'week') === 'day' ? 'day' : 'week';

export function render() {
  return calendar.render();
}

/* After a redraw: the control a member came back to (from editing a
   service, or from a service's page), else the search box or the day. */
let focusAfter = '';
export function mounted(view) {
  if (focusAfter) {
    const target = view.querySelector(focusAfter);
    focusAfter = '';
    if (target) {
      target.focus({ preventScroll: true });
      target.scrollIntoView?.({ block: 'center', inline: 'nearest' });
    }
    return;
  }
  const id = ui.scheduleFocus;
  ui.scheduleFocus = '';
  if (!id) return;
  const target = [...view.querySelectorAll('[data-act="schedule-edit"]')].find(item => item.dataset.service === id);
  const fallback = target || (ui.schedule.query
    ? view.querySelector('[data-input="schedule-search"]')
    : view.querySelector('[data-act="schedule-date"][aria-pressed="true"]') || view.querySelector('.day-panel-title') || view.querySelector('[data-act="schedule-edit"]') || view.querySelector('[data-input="schedule-search"]'));
  if (!fallback) return;
  fallback.scrollIntoView?.({ block: 'center', inline: 'nearest' });
  fallback.focus({ preventScroll: true });
}

/* ---- what is on the schedule ---- */

/* The department the Schedule shows: the member's only department when it
   is a separate one (see onlyDepartment), else the filter they picked. */
export function shownDepartment() {
  return onlyDepartment() || ui.departmentFilter;
}

/* Search looks at what the screen shows: duty names as members know them
   ("Opening Prayer", not the stored "Sermon"), names, dates and services. */
function matches(service, query) {
  const department = shownDepartment();
  const duties = department === 'All' ? null : departmentNamed(department).duties;
  const text = [service.worship, service.service, service.date, longDate(service.date), shortDate(service.date), feature('choirSong') && ['All', 'Worship'].includes(department) ? service.choirSong : '']
    .concat(Object.entries(service.assignments || {}).flatMap(([duty, name]) => name && (!duties || duties.includes(duty)) ? [dutyName(duty), name, nameOf(name)] : []))
    .join(' ').toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every(word => text.includes(word));
}

function fits(service) {
  const department = shownDepartment();
  return department === 'All' || departmentHasAssignments(service, department);
}

function pastShown() { return feature('pastServices') && ui.showPast; }

/* Services the member can see with the current department filter and
   search, oldest first: those still to come or under way, and the past ones
   too while "Show past services" is on. */
function shownServices({ includePast = pastShown() } = {}) {
  return data.services.filter(service => Number.isFinite(startsAt(service)) && (includePast || isCurrent(service)) &&
    fits(service) && (!ui.schedule.query || matches(service, ui.schedule.query))).sort(byStart);
}

/* Of services in start order: the one under way (the later one if two
   overlap), else the next to start, else none. */
function nowOrNext(services) {
  return services.filter(service => isNow(service)).pop() || services.find(service => isUpcoming(service)) || null;
}

/* The service a day or month opens on: under way or next, else the last. */
function openingService(services) {
  return nowOrNext(services) || services[services.length - 1] || null;
}

/* The chosen month, day and service. Without a member's choice, these
   follow the service under way or the next one to start. */
export function selection() {
  const all = shownServices();
  const pick = ui.schedule;
  let service = pick.chosen ? all.find(item => serviceId(item) === pick.service) : null;
  if (!pick.chosen) {
    service = openingService(all);
    pick.month = service ? service.date.slice(0, 7) : (pick.month || todayISO().slice(0, 7));
    pick.date = service ? service.date : '';
  }
  const month = pick.month;
  const date = service ? service.date : pick.date;
  const onDate = all.filter(item => item.date === date);
  if (!service && onDate.length) service = openingService(onDate);
  return { all, month, date, service, onDate, inMonth: all.filter(item => item.date.startsWith(month)) };
}

/* The service whose page is open: only while it is still the chosen one,
   so a link that chooses another service (My Duties) shows its day. */
export function detailService() {
  const id = ui.schedule.detail;
  if (!id || id !== ui.schedule.service) return null;
  return data.services.find(service => serviceId(service) === id) || null;
}

/* ---- shared pieces ---- */

const ARROW_LEFT = raw('<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="m12 4-6 6 6 6"/></svg>');
const ARROW_RIGHT = raw('<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="m8 4 6 6-6 6"/></svg>');
const FILTER_ICON = raw('<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M3 6h14M6 10h8M8.5 14h3"/></svg>');

export function monthNav(month) {
  return html`<div class="sch-title-row">
    <h2 class="sch-title" id="schedule-title">${monthName(month)}</h2>
    <div class="sch-arrows">
      <button type="button" class="sch-circle is-small" data-act="schedule-month" data-step="-1" aria-label="Previous month">${ARROW_LEFT}</button>
      <button type="button" class="sch-circle is-small" data-act="schedule-month" data-step="1" aria-label="Next month">${ARROW_RIGHT}</button>
    </div>
  </div>`;
}

/* Week (the opening view), Month (the calendar), and the list of all
   services. The thumb slides from the view the member left. */
let thumbFrom = -1;
export function modeToggle() {
  const mode = ui.schedule.query ? '' : ui.schedule.mode;
  const at = MODES.indexOf(mode);
  const from = thumbFrom;
  thumbFrom = at;
  const moving = from >= 0 && at >= 0 && from !== at;
  return html`<div class="sch-switch${moving ? ' is-moving' : ''}" role="group" aria-label="View" style="--at:${at};--from:${from}">
    ${at >= 0 ? html`<span class="sch-thumb" aria-hidden="true"></span>` : ''}
    <button type="button" data-act="schedule-mode" data-mode="week" aria-pressed="${mode === 'week'}">Week</button>
    <button type="button" data-act="schedule-mode" data-mode="day" aria-pressed="${mode === 'day'}">Month</button>
    <button type="button" data-act="schedule-mode" data-mode="all" aria-pressed="${mode === 'all'}" aria-label="All services">All</button>
  </div>`;
}

/* How many filters are on: a search, a department, past services. */
function filtersOn() {
  return [!!ui.schedule.query, !onlyDepartment() && ui.departmentFilter !== 'All', pastShown()].filter(Boolean).length;
}

/* On a phone the filters live in the header's View options sheet, which
   the Filter chip opens; wider screens open them in place. */
const phone = () => !!window.matchMedia && window.matchMedia('(max-width: 640px)').matches;

function filterControls() {
  return html`${searchBox()}${onlyDepartment() ? '' : departmentSelect()}${pastControl()}`;
}

viewOptions(() => ui.tab === 'schedule' && phone() && !detailService() && document.querySelector('#view .sch-top')
  ? html`<div class="sch-filters is-sheet">${filterControls()}</div>` : '');

/* Search, the department and past services wait behind one chip. */
export function filterChip() {
  const open = !!ui.schedule.filters;
  const on = filtersOn();
  const popup = phone() ? html` aria-haspopup="dialog"` : html` aria-expanded="${open}" aria-controls="schedule-filters"`;
  return html`<button type="button" class="sch-filter-chip${on ? ' is-on' : ''}" data-act="schedule-filters"${popup}>
    ${FILTER_ICON}Filter${on ? html`<span class="sch-filter-count"><span class="sr-only">, </span>${on}<span class="sr-only"> on</span></span>` : ''}
  </button>`;
}

export function filterPanel() {
  if (!ui.schedule.filters || phone()) return '';
  return html`<div class="sch-filters" id="schedule-filters">${filterControls()}</div>`;
}

function searchBox() {
  return html`<label class="search">
    <span class="sr-only">Search the schedule</span>
    <input type="search" id="schedule-search" data-input="schedule-search" value="${ui.schedule.query}" placeholder="Search names, duties, services" autocomplete="off">
    <kbd aria-hidden="true">/</kbd>
  </label>`;
}

/* Past services: one switch, the same words in every layout. */
function pastControl() {
  if (!feature('pastServices')) return '';
  return html`<button type="button" class="link schedule-past" data-act="toggle-past">${ui.showPast ? 'Hide past services' : 'Show past services'}</button>`;
}

export function editLink(service) {
  const department = scheduleManageDepartment(shownDepartment());
  if (!canManageAnyDepartment() || !canOpenServiceFromSchedule(serviceId(service), department)) return '';
  const label = !draftOnly && isUpcoming(service) ? 'Edit assignments' : 'Review assignments';
  return html`<button type="button" class="link edit-link" data-act="schedule-edit" data-service="${serviceId(service)}">${label}</button>`;
}

/* Why nothing shows, given the search and the department filter. `where`
   is "this month", "on this day" and so on. */
export function emptyText(where) {
  if (ui.schedule.query) return 'No services match your search.';
  const department = shownDepartment();
  return department === 'All' ? 'No services ' + where + '.' : 'No services for ' + department + ' ' + where + '.';
}

/* An empty view, with a way out when a department filter caused it. */
export function noServices(text) {
  return sheepEmpty({ pose: poseFor(text), title: text, className: 'schedule-empty sch-empty', action: ui.departmentFilter !== 'All' && !onlyDepartment()
    ? html`<button type="button" class="link" data-act="department-filter" data-department="All">Show all departments</button>` : '' });
}

/* Every shown service from the chosen month on, or every match while
   searching, a page at a time. */
export function allServicesList(sel) {
  const query = ui.schedule.query;
  const from = query ? '' : sel.month + '-01';
  const services = sel.all.filter(service => service.date >= from);
  const shown = services.slice(0, ui.schedule.size || PAGE);
  return html`<section class="month-list" aria-label="All services">
    ${query && services.length ? html`<p class="schedule-count">${plural(services.length, 'service')} ${services.length === 1 ? 'matches' : 'match'} your search.</p>` : ''}
    ${shown.length ? serviceList(shown, shownDepartment(), editLink) : noServices(emptyText('in ' + monthName(sel.month) + ' or later'))}
    ${services.length > shown.length ? html`<div class="center"><button type="button" class="ghost" data-act="schedule-more">Show more services</button></div>` : ''}
  </section>`;
}

/* ---- actions ---- */

function choose(changes) {
  Object.assign(ui.schedule, changes, { chosen: true, size: PAGE });
  redraw();
}

/* Search waits for a pause in typing, then redraws. The redraw keeps the
   search box focused with its caret (ui/replace.js). */
let searchTimer = 0;
function applySearch() {
  redraw();
}

defineActions({
  'department-filter': {
    public: true,
    run: el => {
      ui.departmentFilter = el.dataset.department || el.value || 'All';
      writeText('wds-dept', ui.departmentFilter);
      ui.schedule.size = PAGE;
      redraw();
    }
  },
  'schedule-month': {
    public: true,
    run: el => choose({ month: addMonths(selection().month, Number(el.dataset.step)), date: '', service: '' })
  },
  'schedule-date': {
    public: true,
    run: el => {
      const onDate = shownServices({ includePast: true }).filter(service => service.date === el.dataset.date);
      const service = openingService(onDate);
      if (service && !isCurrent(service)) ui.showPast = true;
      choose({ month: el.dataset.date.slice(0, 7), date: el.dataset.date, service: service ? serviceId(service) : '', mode: 'day' });
    }
  },
  /* A service's own page. */
  'schedule-service': {
    public: true,
    run: el => {
      const service = data.services.find(item => serviceId(item) === el.dataset.service);
      if (!service) return;
      if (!isCurrent(service)) ui.showPast = true;
      choose({ month: service.date.slice(0, 7), date: service.date, service: el.dataset.service, detail: el.dataset.service });
      window.scrollTo({ top: 0 });
      document.getElementById('schedule-detail-title')?.focus({ preventScroll: true });
    }
  },
  'schedule-back': {
    public: true,
    run: el => {
      ui.schedule.detail = '';
      ui.schedule.cantPick = '';
      focusAfter = '.sch-card-head[data-service="' + CSS.escape(el.dataset.service || '') + '"]';
      redraw();
    }
  },
  'schedule-expand': { public: true, run: el => toggleCard(el) },
  'schedule-filters': {
    public: true,
    run: () => {
      if (phone()) { openViewOptions('#schedule-search'); return; }
      ui.schedule.filters = !ui.schedule.filters;
      if (ui.schedule.filters) focusAfter = '#schedule-search';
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
  'schedule-mode': { public: true, run: el => {
    ui.schedule.mode = MODES.includes(el.dataset.mode) ? el.dataset.mode : 'day';
    if (ui.schedule.mode !== 'all') writeText('wds-schedule-view', ui.schedule.mode);
    ui.schedule.query = '';
    ui.schedule.size = PAGE;
    redraw();
  } },
  'schedule-search': {
    public: true,
    run: el => {
      ui.schedule.query = el.value;
      ui.schedule.size = PAGE;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(applySearch, 150);
    }
  },
  'schedule-more': { public: true, run: () => { ui.schedule.size = (ui.schedule.size || PAGE) + PAGE; redraw(); } },
  'toggle-past': { public: true, run: () => { ui.showPast = !ui.showPast; ui.schedule.size = PAGE; redraw(); } },
  'schedule-edit': {
    allowed: () => canManageAnyDepartment(),
    run: el => {
      const id = el.dataset.service;
      const service = data.services.find(item => serviceId(item) === id);
      if (!service) return;
      const department = scheduleManageDepartment(shownDepartment());
      const schedule = structuredClone(ui.schedule);
      if (!schedule.query && schedule.mode === 'day' && !schedule.chosen) {
        Object.assign(schedule, { chosen: true, service: id, date: service.date, month: service.date.slice(0, 7) });
      }
      const scheduleReturn = {
        serviceId: id,
        schedule,
        departmentFilter: ui.departmentFilter,
        showPast: ui.showPast,
        department,
        planMonth: service.date.slice(0, 7)
      };
      openServiceFromSchedule(id, scheduleReturn, department);
    }
  }
});

/* "/" opens the filters and jumps to the search box. */
document.addEventListener('keydown', event => {
  if (event.key !== '/' || /INPUT|TEXTAREA|SELECT/.test(event.target.tagName)) return;
  if (ui.tab !== 'schedule' || !document.querySelector('#view .sch-top')) return;
  event.preventDefault();
  const input = document.getElementById('schedule-search');
  if (input) { input.focus(); return; }
  if (phone()) { openViewOptions('#schedule-search'); return; }
  ui.schedule.filters = true;
  focusAfter = '#schedule-search';
  redraw();
});
