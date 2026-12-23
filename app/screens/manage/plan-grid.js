import { draftOnly } from '../../preview.js';
/* Manage, month plan: the month as a quiet table (a row a duty, grouped by
   week, with an "On this page" list of the weeks) on a wide screen, or the
   month's services as a dated step list on a phone. Each service's heading
   opens its details and counts what needs the leader: duties not filled, and
   names to check. Each row opens to a short note and what the leader can do
   there (answer a change request, fill or clear the duty). A search field
   and filter chips narrow the rows. Usher leaders also see who prays in each
   service, since an usher may also pray. Above the month: any department
   list that is loading, did not load or has no one on it yet. */
import { html, plural } from '../../html.js';
import { defineActions } from '../../actions.js';
import { ui, session, nameOf } from '../../store.js';
import { departmentNamed, dutyName, PRAYER_DUTIES } from '../../config/duties.js';
import { serviceId, isUpcoming, serviceClock } from '../../lib/services.js';
import { monthName, weekdayShort, dayOfMonth, monthShort, addDays, shortStamp, weekOf } from '../../lib/dates.js';
import { render as redraw } from '../../render.js';
import { notice } from '../../ui/banners.js';
import { candidates } from '../../lib/availability.js';
import { reasonText } from '../../lib/reasons.js';
import { canEditDuty, canManageDepartment, leadersOf } from '../../services/access.js';
import { roster, rosterLoaded, refreshRosters, departments as departmentState } from '../../services/rosters.js';
import { addMember } from '../../services/departments.js';
import { proposalCount } from '../../services/planner.js';
import { departmentsShown, planMonth, serviceById } from './scope.js';
import { cell, atService, needsLook, notFilled, showsPrayers, prayers, dutyState, changeDuty } from './plan-cell.js';
import { openPlanAssistant, planAssistantAvailable } from './plan-assistant.js';
import { answerForm } from './requests.js';
import { details } from './service-details.js';
import { saveDutyWithUndo } from '../../ui/undo-duty.js';
import { littleHint } from '../../ui/little-hint.js'; // Little's inline hint under each service
import { icon } from '../../ui/icons.js';

/* Duties of the departments shown that a service has. */
const dutiesAt = service => departmentsShown().flatMap(department => department.duties).filter(duty => atService(service, duty));

/* What needs the leader at a service: duties not filled that it usually
   has, and names to check. A service that has started needs nothing. */
function countsOf(service, context) {
  if (!isUpcoming(service)) return { filled: 0, empty: 0, look: 0 };
  const duties = dutiesAt(service);
  return {
    filled: duties.filter(duty => (service.assignments || {})[duty]).length,
    empty: duties.filter(duty => notFilled(service, duty, context)).length,
    look: duties.filter(duty => needsLook(service, duty, context)).length
  };
}

/* "Sat Jul 11 · Morning" */
const serviceLabel = service => weekdayShort(service.date) + ' ' + monthShort(service.date) + ' ' + dayOfMonth(service.date) + ' · ' + service.service;

function counts(service, context, filled) {
  const c = countsOf(service, context);
  return html`${filled && c.filled ? html`<span class="plan-count">${c.filled} filled</span>` : ''}
    ${c.empty ? html`<span class="plan-count is-empty">${c.empty} not filled</span>` : ''}
    ${c.look ? html`<span class="plan-count is-look">${c.look} to check</span>` : ''}`;
}

/* A service's heading in the phone's step list: its name, what needs the
   leader, and the time. It opens the service's details. */
function serviceHeading(service, context, { filled = false } = {}) {
  const id = serviceId(service);
  return html`<button type="button" class="plan-service" data-act="plan-open" data-service="${id}" aria-expanded="${ui.plan.open === id}">
    <strong>${service.service}</strong><span class="plan-counts">${counts(service, context, filled)}</span>
    <span class="plan-time">${serviceClock(service)}</span>
  </button>`;
}

/* ---- rows: one duty at one service ---- */

/* What a row's status says, with the color of its dot. */
function statusOf(state) {
  if (state.proposal) return ['Proposed', 'is-proposed'];
  if (state.saving) return ['Saving…', 'is-busy'];
  if (state.asked) return ['Asked off', 'is-asked'];
  if (state.classes.includes('is-flagged')) return [state.tone === 'warn' ? 'Can no longer make it' : 'Needs a look', state.tone === 'warn' ? 'is-asked' : 'is-look'];
  if (!state.shown) return [state.usual && state.upcoming ? 'Empty' : 'Not usual', 'is-empty'];
  if (!state.upcoming) return ['Served', 'is-done'];
  return ['Assigned', 'is-assigned'];
}

const FILTERS = [['empty', 'Empty only'], ['asked', 'Asked off'], ['look', 'Needs a look']];
const filtering = () => (ui.plan.filter && ui.plan.filter !== 'all') || !!String(ui.plan.query || '').trim() || !!ui.plan.service || !!ui.plan.member;

function matches(service, state) {
  const filter = ui.plan.filter || 'all';
  if (filter === 'empty' && state.shown) return false;
  if (filter === 'asked' && !state.asked && !(state.shown && state.tone === 'warn')) return false;
  if (filter === 'look' && !state.classes.includes('is-flagged')) return false;
  if (ui.plan.service && service.service !== ui.plan.service) return false;
  if (ui.plan.member && state.shown !== ui.plan.member) return false;
  const query = String(ui.plan.query || '').trim().toLowerCase();
  if (!query) return true;
  const text = [dutyName(state.duty), state.shown ? nameOf(state.shown) : 'empty', service.service, weekdayShort(service.date)].join(' ').toLowerCase();
  return query.split(/\s+/).every(word => text.includes(word));
}

/* The duties of a service as rows: [duty, state], only those the filters keep. */
function rowsOf(service, context) {
  return dutiesAt(service).map(duty => [duty, dutyState(service, duty, context)]).filter(([, state]) => !state.none && matches(service, state));
}

/* A chip that picks one of a list: "+ Service", then "× Morning". The
   select lies over the chip, so the phone's own list opens. */
function pickChip(label, change, picked, options, shown = value => value) {
  return html`<label class="plan-chip is-pick${picked ? ' is-on' : ''}"><span aria-hidden="true">${picked ? '×' : '+'}</span> ${picked ? shown(picked) : label}
    <select ${change} aria-label="${label}">
      <option value=""${picked ? '' : ' selected'}>${picked ? 'Any ' + label.toLowerCase() : label}</option>
      ${options.map(value => html`<option value="${value}"${value === picked ? ' selected' : ''}>${shown(value)}</option>`)}
    </select></label>`;
}

/* Keep search and Fill gaps available while criteria are collapsed. */
export function filters(context, services, lead = '') {
  const filter = ui.plan.filter || 'all';
  // A chip shows when the month has something for it, or it is the one picked.
  const has = { empty: false, asked: false, look: false };
  const members = new Set(), labels = new Set();
  services.forEach(service => dutiesAt(service).forEach(duty => {
    const state = dutyState(service, duty, context);
    if (state.none) return;
    labels.add(service.service);
    if (state.shown) members.add(state.shown);
    if (!state.shown) has.empty = true;
    if (state.asked || (state.shown && state.tone === 'warn')) has.asked = true;
    if (state.classes.includes('is-flagged')) has.look = true;
  }));
  const chip = ([id, label]) => html`<button type="button" class="plan-chip" data-act="plan-filter" data-filter="${id}" aria-pressed="${id === filter}"><span aria-hidden="true">${id === filter ? '×' : '+'}</span> ${label}</button>`;
  const count = [filter !== 'all', ui.plan.member, ui.plan.service].filter(Boolean).length;
  const label = count ? 'Filters, ' + count + ' active' : 'Filters';
  return html`<div class="plan-filters">
    <div class="plan-tools">
      ${lead}
      <label class="plan-search"><span class="sr-only">Search duties or names</span>
      <input type="search" data-input="plan-search" placeholder="Search…" value="${ui.plan.query || ''}" autocomplete="off"></label>
      <button type="button" class="tool-button" data-act="plan-filters" aria-expanded="${!!ui.plan.filtersOpen}" aria-controls="plan-options" aria-label="${label}" title="${label}">${icon('filter')}${count ? html`<span class="filter-count">${count}</span>` : ''}</button>
    </div>
    <div class="plan-chips" id="plan-options" role="group" aria-label="Show"${ui.plan.filtersOpen ? '' : ' hidden'}>
      ${FILTERS.filter(([id]) => id === 'empty' || has[id] || id === filter).map(chip)}
      ${pickChip('Service', html`data-change="plan-filter-service"`, ui.plan.service, [...labels])}
      ${pickChip('Member', html`data-change="plan-filter-member"`, ui.plan.member, [...members].sort((a, b) => nameOf(a).localeCompare(nameOf(b))), nameOf)}
    </div>
  </div>`;
}

/* What opens under a row: a short note and what the leader can do there. */
function more(service, state, context, span) {
  const request = state.asked;
  let note = '';
  if (request) note = nameOf(request.name) + ' asked off on ' + shortStamp(request.createdAt) + (request.note ? ': \u201c' + request.note + '\u201d' : '.');
  else if (state.note) note = state.note + '.';
  else if (state.shown) {
    const count = context.counts[state.shown] || 0;
    note = nameOf(state.shown) + (count > 1 ? ' serves ' + count + ' times this month.' : ' serves once this month.');
  }
  const actions = [];
  // Empty: Assign (the duty's own list) or Ask Little. Filled: Swap (the
  // same list) or Remove. A change request has Approve and Decline instead.
  const picking = !request && state.editable && state.upcoming && !state.saving;
  // An empty duty lists the department's people free then, one tap each
  // (Anthony, 2026-12-13).
  const free = !request && !state.shown && state.people && state.upcoming ? candidates(service, state.duty, state.people, state.assignments) : null;
  let quick = '';
  if (free) {
    if (!free.length) note = note || 'No one on the ' + state.department + ' list is free then.';
    else if (picking && !ui.plan.busy) {
      note = note || 'No one yet. Tap a name to give it to them:';
      quick = html`<div class="plan-quick" role="group" aria-label="${state.department} people free then">${free.map(profile => {
        const count = context.counts[profile.memberName] || 0;
        return html`<button type="button" class="plan-quick-name" data-act="plan-quick" data-service="${state.id}" data-duty="${state.duty}" data-uid="${profile.memberUid}" aria-label="Give ${dutyName(state.duty)} to ${nameOf(profile.memberName)}${count ? ', ' + plural(count, 'duty', 'duties') + ' this month' : ''}">${nameOf(profile.memberName)}${count ? html`<small aria-hidden="true">${count}</small>` : ''}</button>`;
      })}</div>`;
    } else note = note || 'No one yet. Free then: ' + free.slice(0, 3).map(profile => nameOf(profile.memberName)).join(', ') + '.';
  } else if (!note && !state.shown) note = 'No one yet.';
  if (picking && !state.shown) {
    // The names above are the same list Assign opens, so it shows only without them.
    if (!quick) actions.push(html`<button type="button" class="primary small" data-act="plan-pick" data-key="${state.key}">Assign</button>`);
    if (planAssistantAvailable() && !proposalCount() && !ui.plan.filling) actions.push(html`<button type="button" class="ghost small" data-act="plan-ask" data-service="${state.id}" data-duty="${state.duty}">Ask Little</button>`);
  }
  if (picking && state.shown && !state.proposal) {
    actions.push(html`<button type="button" class="primary small" data-act="plan-pick" data-key="${state.key}">Swap</button>`);
    actions.push(html`<button type="button" class="ghost small" data-act="plan-clear" data-service="${state.id}" data-duty="${state.duty}">Remove</button>`);
  }
  return html`<tr class="plan-more"><td colspan="${span}"><div class="plan-more-body">
    ${note ? html`<p class="plan-more-note">${note}</p>` : ''}
    ${quick}
    ${request ? answerForm(request, null, { compact: true }) : ''}
    ${actions.length ? html`<div class="button-row">${actions}</div>` : ''}
  </div></td></tr>`;
}

const chevron = icon('chevron-right', { className: 'plan-chevron' });

/* "Jul 5 – 11", "Dec 27 – Jan 2" */
function weekLabel(start) {
  const end = addDays(start, 6);
  const sameMonth = start.slice(0, 7) === end.slice(0, 7);
  return monthShort(start) + ' ' + dayOfMonth(start) + ' \u2013 ' + (sameMonth ? '' : monthShort(end) + ' ') + dayOfMonth(end);
}

function weeksOf(services) {
  const weeks = [];
  services.forEach(service => {
    const start = weekOf(service.date);
    const last = weeks[weeks.length - 1];
    if (last && last.start === start) last.services.push(service);
    else weeks.push({ start, label: weekLabel(start), services: [service] });
  });
  return weeks;
}

/* ---- above the month ---- */

/* The month in numbers, for the stat cards and the line under the title:
   usual duties filled of all, change requests waiting, double duties, and
   empty duties. */
export function monthStats(services, context) {
  const out = { filled: 0, usual: 0, empty: 0, asked: 0, doubles: 0 };
  services.filter(isUpcoming).forEach(service => dutiesAt(service).forEach(duty => {
    const state = dutyState(service, duty, context);
    if (state.none) return;
    if (state.usual) { out.usual += 1; if (state.shown) out.filled += 1; else out.empty += 1; }
    if (state.asked) out.asked += 1;
    if (state.why === 'already-serving') out.doubles += 1;
  }));
  return out;
}

export function statCards(stats) {
  const cards = [['Filled this month', stats.usual ? stats.filled + ' of ' + stats.usual : 'None due'],
    ['Change requests', stats.asked ? stats.asked + ' waiting' : 'None'],
    ['Double duties', stats.doubles ? String(stats.doubles) : 'None']];
  return html`<div class="plan-stats">${cards.map(([label, value], i) => html`<div class="plan-stat" style="--i: ${i}"><span>${label}</span><strong>${value}</strong></div>`)}</div>`;
}

/* A grey callout for each change request waiting in the month shown. */
export function askedNotes(services, context) {
  const ids = new Set(services.map(serviceId));
  const shown = departmentsShown().flatMap(department => department.duties);
  return Object.entries(context.asked || {}).filter(([, request]) => ids.has(request.svcId) && shown.includes(request.duty))
    .map(([key, request]) => html`<button type="button" class="card-note plan-asked" data-act="plan-asked" data-key="${key}">${nameOf(request.name)} asked off ${dutyName(request.duty)} on ${monthShort(request.date)} ${dayOfMonth(request.date)}. Open the duty to answer.</button>`);
}

const names = list => list.map(department => department.name);
const joined = list => list.length > 1 ? list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1] : list.join('');

function canAddSelf(department) {
  const member = session.member;
  return !draftOnly && department === "Children's Teachers" && member?.uid && canManageDepartment(department) &&
    leadersOf(department).includes(member.memberName) && rosterLoaded(department) &&
    !roster(department).some(profile => profile.memberUid === member.uid || profile.memberName === member.memberName);
}

/* The department lists the planner needs: loading, did not load (with Try
   again), or with no one on them yet. Their duties show names only. */
export function rosterNotes() {
  const editable = departmentsShown().filter(department => department.duties.some(canEditDuty));
  const failed = editable.filter(department => !rosterLoaded(department.name) && departmentState.errors[department.name]);
  const loading = editable.filter(department => !rosterLoaded(department.name) && !departmentState.errors[department.name]);
  const empty = editable.filter(department => rosterLoaded(department.name) && !roster(department.name).length);
  return html`${loading.length ? html`<p class="hint plan-status" role="status">Loading ${loading.length === 1 ? 'the ' + loading[0].name + ' list' : 'the lists of ' + plural(loading.length, 'department')}…</p>` : ''}
    ${failed.length ? html`<div class="card-note is-warning plan-status" role="alert">
      <p>${failed.length === 1 ? 'The ' + failed[0].name + ' list did not load: ' + departmentState.errors[failed[0].name]
        : 'These lists did not load: ' + joined(names(failed)) + '.'} Its duties can be changed once it loads.</p>
      <button type="button" class="ghost small" data-act="plan-roster-retry" data-departments="${names(failed).join('|')}">Try again</button></div>` : ''}
    ${editable.filter(department => canAddSelf(department.name)).map(department => html`
      <p class="card-note plan-status">Add yourself to ${department.name} to choose your name for a duty.
        <button type="button" class="ghost small" data-act="plan-add-self" data-department="${department.name}">Add myself to the roster</button>
      </p>`)}
    ${empty.length ? html`<p class="card-note plan-status">No one is on the ${joined(names(empty))} ${empty.length === 1 ? 'list' : 'lists'} yet, so ${empty.length === 1 ? 'its' : 'their'} duties cannot be filled here.
      ${draftOnly ? '' : html`<button type="button" class="link" data-act="plan-roster-open" data-department="${empty[0].name}">Add members in Departments</button>`}</p>` : ''}`;
}

/* ---- the month ---- */

/* On a computer: a quiet table (Service, Duty, Member, Status, more), one
   group of rows a week, beside an "On this page" list of the weeks. Usher
   leaders also see who prays in each service, read-only. */
export function grid(services, context) {
  const departments = departmentsShown();
  const all = departments.length > 1;
  const quiet = !filtering();
  const weeks = weeksOf(services);
  let index = 0;
  const body = weeks.map(week => html`<tbody class="plan-week" id="plan-week-${week.start}" data-week="${week.start}">
    ${week.services.map(service => {
      const id = serviceId(service), past = !isUpcoming(service);
      const rows = rowsOf(service, context);
      const praying = quiet && showsPrayers() ? PRAYER_DUTIES.filter(duty => atService(service, duty)) : [];
      if (!rows.length && !praying.length) return '';
      let first = true;
      const head = () => {
        const cell = first ? html`<td class="plan-head${past ? ' is-past' : ''}"><button type="button" class="plan-service" data-act="plan-open" data-service="${id}" aria-expanded="${ui.plan.open === id}">${serviceLabel(service)}</button>
          <span class="plan-counts">${counts(service, context, false)}</span></td>`
          : html`<td class="plan-svc${past ? ' is-past' : ''}" aria-label="${serviceLabel(service)}"><span aria-hidden="true">${serviceLabel(service)}</span></td>`;
        first = false;
        return cell;
      };
      return html`${praying.map(duty => html`<tr class="plan-context">${head()}<th scope="row">${dutyName(duty)}</th>
          <td class="plan-cell is-context${(service.assignments || {})[duty] === ui.me ? ' is-mine' : ''}"><span class="plan-name"><span class="plan-value">${!(service.assignments || {})[duty] ? 'Empty' : service.assignments[duty] === ui.me ? html`<b>${nameOf(service.assignments[duty])}</b>` : nameOf(service.assignments[duty])}</span></span></td>
          <td class="plan-state is-context"><i></i>Praying</td><td></td></tr>`)}
        ${rows.map(([duty, state]) => {
          const [status, tone] = statusOf(state);
          const open = ui.plan.row === state.key;
          index += 1;
          return html`<tr class="plan-row${open ? ' is-open' : ''}" data-key="${state.key}" style="--i: ${Math.min(index, 12)}">${head()}
            <th scope="row">${dutyName(duty)}${all ? html`<span class="plan-dept">${state.department}</span>` : ''}</th>
            ${cell(service, duty, context)}
            <td class="plan-state ${tone}"><i></i>${status}</td>
            <td class="plan-more-cell"><button type="button" class="plan-dots" data-act="plan-row" data-key="${state.key}" aria-expanded="${open}" aria-label="More for ${dutyName(duty)}, ${serviceLabel(service)}">···</button></td>
          </tr>${open ? more(service, state, context, 5) : ''}`;
        })}`;
    })}
  </tbody>`);
  return html`<div class="plan-board">
    <div class="plan-scroll" role="region" aria-label="${monthName(planMonth())} duties">
      <table class="plan-grid plan-table">
        <thead><tr><th scope="col">Service</th><th scope="col">Duty</th><th scope="col">Member</th><th scope="col">Status</th><th scope="col"><span class="sr-only">More</span></th></tr></thead>
        ${body}
      </table>
      ${index ? '' : html`<p class="hint plan-none">No duties match.</p>`}
    </div>
    <aside class="plan-weeks" aria-label="On this page">
      <span class="plan-weeks-title">On this page</span>
      ${weeks.map((week, i) => html`<button type="button" class="plan-week-link${i === 0 ? ' is-active' : ''}" data-act="plan-week" data-week="${week.start}">${week.label}</button>`)}
      <button type="button" class="plan-top" data-act="plan-top">Scroll to top ↑</button>
    </aside>
  </div>`;
}

/* How many services the phone shows before "Show all". */
const FIRST = 8;

/* On a phone: each service is a date box joined to the next by a thin line,
   its name and time beside it, and its duties in one bordered box of rows
   that open to a note and what the leader can do. */
export function list(services, context) {
  const departments = departmentsShown();
  const quiet = !filtering();
  // With every department, each service is its heading and counts until it
  // is opened; one department shows its duties right away.
  const collapsed = departments.length > 1 && quiet;
  const shown = quiet && !ui.plan.all && services.length > FIRST
    ? services.filter((service, i) => i < FIRST || serviceId(service) === ui.plan.open) : services;
  let drawn = 0;
  const days = shown.map((service, i) => {
    const id = serviceId(service), open = ui.plan.open === id;
    const rows = collapsed && !open ? [] : rowsOf(service, context);
    if (!quiet && !rows.length && !open) return '';
    drawn += 1;
    const praying = !open && showsPrayers() && prayers(service);
    return html`<section class="plan-day${isUpcoming(service) ? '' : ' is-past'}${collapsed && !open ? ' is-collapsed' : ''}" style="--i: ${Math.min(i, 8)}">
      <div class="plan-date" aria-hidden="true"><span class="plan-datebox"><b>${dayOfMonth(service.date)}</b><span>${weekdayShort(service.date)}</span></span><span class="plan-rail"></span></div>
      <div class="plan-step">
        ${serviceHeading(service, context, { filled: collapsed })}
        ${praying ? html`<p class="plan-praying">Praying: ${praying}</p>` : ''}
        ${littleHint('manage-service', { service, context })}
        ${open ? details(service, context) : collapsed ? '' : html`<div class="plan-box"><table class="plan-lines"><tbody>${rows.map(([duty, state]) => {
          const expanded = ui.plan.row === state.key;
          return html`<tr class="plan-row${expanded ? ' is-open' : ''}" data-key="${state.key}"><th scope="row"><button type="button" class="plan-toggle" data-act="plan-row" data-key="${state.key}" aria-expanded="${expanded}">${chevron}<span>${dutyName(duty)}</span></button></th>${cell(service, duty, context)}</tr>
            ${expanded ? more(service, state, context, 2) : ''}`;
        })}</tbody></table></div>`}
      </div>
    </section>`;
  });
  return html`<div class="plan-days">${drawn ? days : html`<p class="hint plan-none">No duties match.</p>`}</div>
    ${quiet && services.length > FIRST ? html`<div class="plan-paging"><span>${ui.plan.all ? services.length + ' services' : '1\u2013' + FIRST + ' of ' + services.length + ' services'}</span>
      <button type="button" class="link" data-act="plan-all">${ui.plan.all ? 'Show less' : 'Show all'}</button></div>` : ''}`;
}

/* Remove someone from a duty, from the row that opened under it. */
function clearDuty(el) {
  const service = serviceById(el.dataset.service);
  const duty = el.dataset.duty;
  const holder = service && (service.assignments || {})[duty];
  if (!service || !holder) { redraw(); return; }
  if (!isUpcoming(service)) { notice(reasonText('service-started'), true); return; }
  ui.plan.row = '';
  saveDutyWithUndo(service, duty, null);
}

defineActions({
  'plan-add-self': {
    allowed: el => canAddSelf(el.dataset.department),
    run: async el => {
      const department = el.dataset.department;
      const { uid, memberName } = session.member;
      el.disabled = true;
      try {
        await addMember(department, { memberUid: uid, memberName }, { eligibleDuties: departmentNamed(department).duties });
      } finally {
        el.disabled = false;
      }
    }
  },
  'plan-roster-retry': el => { refreshRosters(el.dataset.departments.split('|')); },
  'plan-row': el => { ui.plan.row = ui.plan.row === el.dataset.key ? '' : el.dataset.key; redraw(); },
  'plan-filters': () => {
    ui.plan.filtersOpen = !ui.plan.filtersOpen;
    redraw();
    document.querySelector('[data-act="plan-filters"]')?.focus({ preventScroll: true });
  },
  'plan-filter': el => { ui.plan.filter = el.dataset.filter === ui.plan.filter ? 'all' : el.dataset.filter; ui.plan.row = ''; redraw(); },
  'plan-filter-service': el => { ui.plan.service = el.value; ui.plan.row = ''; redraw(); },
  'plan-filter-member': el => { ui.plan.member = el.value; ui.plan.row = ''; redraw(); },
  // Assign and Swap open the duty's own list, in its row.
  'plan-pick': el => {
    const select = Array.from(document.querySelectorAll('#view .plan-row')).find(row => row.dataset.key === el.dataset.key)?.querySelector('select');
    if (!select) return;
    select.focus();
    try { select.showPicker(); } catch (_error) { select.click(); }
  },
  // Ask Little who could take an empty duty.
  'plan-ask': el => {
    const service = serviceById(el.dataset.service);
    if (!service) return;
    openPlanAssistant();
    const box = document.getElementById('assistant-question');
    if (box && !box.value) {
      box.value = 'Who can take ' + dutyName(el.dataset.duty) + ' on ' + weekdayShort(service.date) + ' ' + monthShort(service.date) + ' ' + dayOfMonth(service.date) + ' ' + service.service + '?';
      box.dispatchEvent(new Event('input', { bubbles: true }));
    }
  },
  'plan-search': el => { ui.plan.query = el.value; ui.plan.row = ''; redraw(); },
  'plan-asked': el => { ui.plan.filter = 'asked'; ui.plan.query = ''; ui.plan.row = el.dataset.key; redraw(); },
  'plan-all': () => { ui.plan.all = !ui.plan.all; redraw(); },
  'plan-week': el => {
    const week = document.getElementById('plan-week-' + el.dataset.week);
    el.parentElement.querySelectorAll('.plan-week-link').forEach(link => link.classList.toggle('is-active', link === el));
    if (week) week.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  },
  'plan-top': () => window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }),
  'plan-clear': { allowed: el => canEditDuty(el.dataset.duty), run: clearDuty },
  // A name tapped under an empty duty: the same save as picking it in the list.
  'plan-quick': {
    allowed: el => canEditDuty(el.dataset.duty),
    run: el => changeDuty({ dataset: { service: el.dataset.service, duty: el.dataset.duty }, value: el.dataset.uid })
  }
});
