import { draftOnly } from '../../preview.js';
/* Manage, Month plan: every service of a month, with the duties of the
   department being managed. On a wide screen it is a grid like the Sheet
   (duties down the side, services across); on a phone, the month's services
   one under another. Changing a duty saves it at once. Fill proposes a member
   for each empty duty the service usually has; the leader checks the
   proposals, then saves or discards them. A service's heading opens its
   details. The pieces: plan-cell.js (one duty), plan-grid.js (the month),
   plan-fill.js (Fill and its bar) and service-details.js. */
import { html, plural } from '../../html.js';
import { defineActions } from '../../actions.js';
import { data, ui, feature, nameOf, canonical } from '../../store.js';
import { render as redraw, renderSoon, goTo, mayLeave } from '../../render.js';
import { notice } from '../../ui/banners.js';
import { empty } from '../../ui/components.js';
import { SERVICE_LABELS, DEFAULT_TIMES, departmentOf, departmentNamed, dutyName } from '../../config/duties.js';
import { serviceId, byStart, isUpcoming } from '../../lib/services.js';
import { todayISO, addMonths, monthName, shortDate } from '../../lib/dates.js';
import { fillDuties } from '../../lib/fill.js';
import { hasDuty } from '../../lib/worship.js';
import { isAdmin, canCreateService, canEditDuty, managedDepartments } from '../../services/access.js';
import { loadRoster, refreshRosters } from '../../services/rosters.js';
import { addService } from '../../services/schedule.js';
import { saveSettings } from '../../services/data-tools.js';
import { replacementsNeeded } from '../../services/attention.js';
import { waitingScope } from '../../services/planner.js';
import { departmentsShown, planMonth, serviceById, managedDepartment, mayShow, setManagedDepartment } from './scope.js';
import { planContext } from './plan-cell.js';
import { grid, list, rosterNotes, filters, monthStats, statCards, askedNotes } from './plan-grid.js';
import { fillControls, fillHint, fillBar } from './plan-fill.js';
import { details, worshipControl, choseOther } from './service-details.js';

/* Open a service's details in the planner, from anywhere in the app. While
   Fill's proposals wait in another month, the planner stays with them. */
export function openService(id, options = {}) {
  const service = serviceById(id);
  if (!service) return false;
  if (!mayShow({ month: service.date.slice(0, 7) })) return false;
  if (!options.asked && !mayLeave('manage')) return false;
  ui.manageReturn = options.fromChecks ? options.manageReturn : null;
  ui.scheduleReturn = options.fromSchedule ? options.scheduleReturn : null;
  ui.manage = 'services';
  ui.plan.open = id;
  ui.plan.scroll = true;
  ui.plan.month = service.date.slice(0, 7);
  return goTo('manage', { asked: true });
}

export function canOpenServiceFromSchedule(id, department) {
  const service = serviceById(id);
  if (!service || !managedDepartments().includes(department)) return false;
  if (department !== 'All') {
    const duties = departmentNamed(department)?.duties || [];
    if (!duties.some(duty => hasDuty(service, duty) || !!(service.assignments || {})[duty])) return false;
  }
  const waiting = waitingScope();
  return !waiting || (managedDepartment() === department && waiting.department === department && waiting.month === service.date.slice(0, 7));
}

export function scheduleManageDepartment(department) {
  const allowed = managedDepartments();
  if (allowed.includes(department)) return department;
  if (department !== 'All') return '';
  const current = managedDepartment();
  return allowed.includes(current) ? current : (allowed[0] || '');
}

export function openServiceFromSchedule(id, scheduleReturn, department) {
  if (!canOpenServiceFromSchedule(id, department)) return false;
  if (!mayLeave('manage')) return false;
  if (managedDepartment() !== department && !setManagedDepartment(department)) return false;
  return openService(id, { fromSchedule: true, scheduleReturn, asked: true });
}

export function openServiceFromChecks(id) {
  const manageReturn = { section: 'planning', department: managedDepartment(), month: planMonth(), serviceId: id };
  return openService(id, { fromChecks: true, manageReturn });
}

const wide = () => !window.matchMedia || window.matchMedia('(min-width: 900px)').matches;
if (window.matchMedia) window.matchMedia('(min-width: 900px)').addEventListener('change', () => { if (ui.tab === 'manage') renderSoon(); });

/* ---- notes above the month ---- */

/* Warnings come before the month; quiet notes go after it, so the month
   list is the first thing on the page. */
function notes(kind = 'warning') {
  const settings = data.settings || {};
  const out = [];
  const info = [];
  // While the app does not write to the Sheet, the two can differ: the app
  // keeps its changes until the Sheet changes that duty (see sheet-lib.js).
  if (!draftOnly && feature('sheetSync') && !feature('sheetWrite')) {
    info.push(html`<p class="card-note">Changes made here stay in the app, but the Google Sheet is not updated. Change the Sheet too if people use it. A later change to the same duty in the Sheet replaces the app's.</p>`);
  }
  if (!draftOnly && settings.sheetStatus && settings.sheetStatus.ok === false) {
    out.push(html`<p class="card-note is-warning">Changes are not reaching the Google Sheet: ${settings.sheetStatus.message}${isAdmin() ? ' See Manage, Data.' : ''}</p>`);
  }
  // The count on Month plan is every duty someone can no longer make; the
  // ones in another month or department than this view are named here.
  const shown = departmentsShown().map(department => department.name);
  replacementsNeeded().filter(({ service, duty }) => !service.date.startsWith(planMonth()) || !shown.includes(departmentOf(duty).name))
    .forEach(({ service, duty, marker }) => out.push(html`<p class="card-note is-warning">${nameOf(canonical(marker.memberName))} can no longer make ${dutyName(duty)} on ${shortDate(service.date)} ${service.service}.
      <button type="button" class="link" data-act="planning-open" data-service="${serviceId(service)}">Open</button></p>`));
  if (!draftOnly && isAdmin() && settings.feastNotice && settings.feastNotice.year) {
    info.push(html`<p class="card-note">The regular services for ${settings.feastNotice.year} are in. Add that year's feast services.
      <button type="button" class="link" data-act="feast-done">Done</button></p>`);
  }
  return kind === 'info' ? info : out;
}

function addForm() {
  if (draftOnly || !canCreateService()) return '';
  return html`<details class="plan-add"${ui.plan.adding ? ' open' : ''}>
    <summary data-act="plan-add-toggle">Add a service</summary>
    <form class="inline-form add-service" data-act="service-add">
      <input type="date" name="date" value="${planMonth() + '-01'}" required aria-label="Date">
      <input type="time" name="time" value="${DEFAULT_TIMES.Morning}" required aria-label="Time">
      <select name="service" aria-label="Service">${SERVICE_LABELS.map(label => html`<option${label === 'Morning' ? ' selected' : ''}>${label}</option>`)}</select>
      <span class="plan-worship">${worshipControl('Sabbath Day', html`name="worship" aria-label="Worship" data-change="plan-worship"`)}</span>
      <button type="submit" class="primary">Add service</button>
    </form>
  </details>`;
}

export function render() {
  const departments = departmentsShown();
  departments.forEach(item => loadRoster(item.name));
  const current = planMonth();
  // The services still to come; a month that is over shows what happened.
  const inMonth = data.services.filter(service => service.date.startsWith(current)).sort(byStart);
  const coming = inMonth.filter(service => isUpcoming(service));
  const services = coming.length ? coming : inMonth;
  const context = planContext(services, fillDuties(data.services, todayISO()));
  const open = ui.plan.open && serviceById(ui.plan.open);
  const visibleServices = open && open.date.startsWith(current) && !services.includes(open)
    ? [...services, open].sort(byStart) : services;
  const canFill = coming.length > 0 && departments.some(department => department.duties.some(canEditDuty));
  const stats = monthStats(services, context);
  const summary = [monthName(current).split(' ')[0], plural(services.length, 'service'), stats.empty ? plural(stats.empty, 'empty duty', 'empty duties') : 'every usual duty filled'];
  const isWide = wide();
  return html`
    ${notes()}
    ${askedNotes(services, context)}
    <div class="plan-toolbar">
      <div class="month-nav">
        <div class="month-heading"><h2 class="month-title">${monthName(current)}</h2>
          <p class="plan-summary">${summary.join(' · ')}</p></div>
        <div class="month-buttons">
          <button type="button" class="icon-button" data-act="plan-month" data-step="-1" aria-label="Previous month">‹</button>
          <button type="button" class="icon-button" data-act="plan-month" data-step="1" aria-label="Next month">›</button>
        </div>
      </div>
      ${canFill ? fillControls() : ''}
    </div>
    ${canFill ? fillHint() : ''}
    ${rosterNotes()}
    ${isWide && services.length ? statCards(stats) : ''}
    ${services.length ? filters(context, services) : ''}
    ${addForm()}
    ${open && isWide ? html`<section class="card plan-open-card">${details(open, context)}</section>` : ''}
    ${visibleServices.length ? (isWide ? grid(visibleServices, context) : list(visibleServices, context))
      : empty('No services in ' + monthName(current) + '.' + (!draftOnly && isAdmin() ? ' Add a year of services in Manage, Data, or add one above.' : ''))}
    ${notes('info')}
    ${fillBar()}`;
}

/* Opening the month plan reads the department lists again. */
export function opened() { refreshRosters(departmentsShown().map(department => department.name)); }

/* After Fill, the first proposal comes into view; after opening a service,
   its details do. */
export function mounted(view) {
  const proposal = ui.plan.scrollTo === 'proposal' && view.querySelector('.plan-cell.is-proposed');
  ui.plan.scrollTo = '';
  if (proposal) proposal.scrollIntoView({ block: 'center', inline: 'center' });
  if (!ui.plan.scroll) return;
  ui.plan.scroll = false;
  const target = view.querySelector('.plan-detail');
  if (target) target.scrollIntoView({ block: 'start' });
}

/* ---- actions ---- */

defineActions({
  'plan-back-checks': () => {
    const back = ui.manageReturn;
    if (!back) return;
    if (managedDepartment() !== back.department) {
      ui.manageReturn = null;
      notice('That Checks view changed. Return to Checks and open the service again.', true);
      redraw();
      return;
    }
    if (!mayShow({ month: back.month })) return;
    ui.manage = back.section;
    ui.plan.month = back.month;
    ui.plan.open = '';
    ui.plan.scroll = false;
    ui.checksFocus = back.serviceId;
    ui.manageReturn = null;
    ui.scheduleReturn = null;
    redraw();
  },
  'plan-back-schedule': () => {
    const back = ui.scheduleReturn;
    if (!back) return;
    if (!serviceById(back.serviceId)) {
      ui.scheduleReturn = null;
      ui.manageReturn = null;
      ui.plan.open = '';
      ui.plan.scroll = false;
      ui.schedule = structuredClone(back.schedule);
      ui.departmentFilter = back.departmentFilter;
      ui.showPast = back.showPast;
      ui.scheduleFocus = back.serviceId;
      goTo('schedule');
      notice('That service changed or was removed. Choose another service from Schedule.', true);
      return;
    }
    const waiting = waitingScope();
    if (waiting && (waiting.department !== back.department || waiting.month !== back.planMonth)) {
      notice((draftOnly ? 'Discard the ' : 'Save or discard the ') + 'filled duties before returning to a different planning scope.', true);
      redraw();
      return;
    }
    if (managedDepartment() !== back.department && !setManagedDepartment(back.department)) return;
    ui.schedule = structuredClone(back.schedule);
    ui.departmentFilter = back.departmentFilter;
    ui.showPast = back.showPast;
    ui.manageReturn = null;
    ui.scheduleReturn = null;
    ui.plan.open = '';
    ui.plan.scroll = false;
    ui.scheduleFocus = back.serviceId;
    goTo('schedule');
  },
  'plan-month': el => {
    const next = addMonths(planMonth(), Number(el.dataset.step));
    if (!mayShow({ month: next })) return;
    ui.manageReturn = null;
    ui.scheduleReturn = null;
    ui.plan.month = next;
    ui.plan.open = '';
    redraw();
  },
  'plan-open': el => {
    ui.manageReturn = null;
    ui.scheduleReturn = null;
    ui.plan.open = ui.plan.open === el.dataset.service ? '' : el.dataset.service;
    ui.plan.scroll = !!ui.plan.open;
    redraw();
  },
  // From the row that opened under a duty: its service's details.
  'plan-open-row': el => {
    ui.manageReturn = null;
    ui.scheduleReturn = null;
    ui.plan.open = el.dataset.service;
    ui.plan.row = '';
    ui.plan.scroll = true;
    redraw();
  },
  'plan-close': () => { ui.plan.open = ''; ui.manageReturn = null; ui.scheduleReturn = null; redraw(); },
  'plan-add-toggle': () => { ui.plan.adding = !ui.plan.adding; },
  'plan-worship': el => { choseOther(el); },
  'planning-open': el => openService(el.dataset.service),
  // From a note about an empty list: that department's roster.
  'plan-roster-open': el => {
    if (managedDepartment() !== el.dataset.department && !setManagedDepartment(el.dataset.department)) return;
    ui.manageReturn = null;
    ui.scheduleReturn = null;
    ui.plan.open = '';
    ui.plan.scroll = false;
    ui.manage = 'departments';
    redraw();
  },
  'feast-done': { allowed: () => isAdmin(), run: () => saveSettings({ feastNotice: null }) },
  'service-add': {
    allowed: () => canCreateService(),
    run: async form => {
      const values = new FormData(form);
      // The select gives the kind; with "Other..." the field next to it gives the name.
      const [choice, other] = values.getAll('worship').map(value => String(value || '').trim());
      const worship = choice === '__other' ? other : choice;
      if (!worship) { notice('Type the name of the feast or service.', true); return; }
      const fields = { date: values.get('date'), time: values.get('time'), service: values.get('service'), worship };
      if (!fields.date || !fields.time || !mayShow({ month: fields.date.slice(0, 7) })) return;
      const service = await addService(fields);
      if (service) {
        Object.assign(ui.plan, { month: service.date.slice(0, 7), open: serviceId(service), scroll: true, adding: false });
        ui.manageReturn = null;
        ui.scheduleReturn = null;
        redraw();
      }
    }
  }
});
