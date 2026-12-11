/* The Schedule's page: the sticky selector (My Duty or Department, and the
   Filter), Week or Month with "Show all", the month changer (in Month,
   inside the month strip of service days), the services to come as open
   cards, and those already held folded together under "Earlier". A service
   opens on its own page (detail.js). */
import { html } from '../../html.js';
import { ui } from '../../store.js';
import { DEPARTMENTS } from '../../config/duties.js';
import { dutiesOf } from '../../lib/services.js';
import { monthName, weekdayShort, dayOfMonth, longDate, todayISO } from '../../lib/dates.js';
import { onlyDepartment } from '../../services/access.js';
import { isCurrent } from '../../ui/components.js';
import { monthChanger } from '../../ui/month-changer.js';
import { icon } from '../../ui/icons.js';
import {
  selection, mode, scope, departments, myDepartments, picksChanged, tally, weekRange, noServices, detailService
} from './index.js';
import { serviceCard, pastRow } from './cards.js';
import { detailView } from './detail.js';

const FILTER_ICON = icon('filter');
const CHECK = icon('check', { className: 'sch-check' });
const STEP = html`data-act="schedule-step"`;

/* A pill track whose white thumb slides from the choice the member left. */
const thumbs = {};
function segmented(name, label, options, value, act) {
  const at = options.findIndex(([key]) => key === value);
  const from = name in thumbs ? thumbs[name] : -1;
  thumbs[name] = at;
  const moving = from >= 0 && at >= 0 && from !== at;
  return html`<div class="sch-switch is-${name}${moving ? ' is-moving' : ''}" role="group" aria-label="${label}" style="--at:${at};--from:${from};--n:${options.length}">
    <span class="sch-thumb" aria-hidden="true"></span>
    ${options.map(([key, text]) => html`<button type="button" ${act(key)} aria-pressed="${key === value}">${text}</button>`)}
  </div>`;
}

/* The Filter: a checklist of departments anchored under its button. */
function filter() {
  if (scope() !== 'department' || onlyDepartment()) return '';
  const open = !!ui.schedule.filters;
  const shown = departments();
  const count = picksChanged() ? shown.length : 0;
  const mine = myDepartments();
  const all = shown.length === DEPARTMENTS.length;
  const same = mine.length === shown.length && mine.every(name => shown.includes(name));
  return html`<div class="sch-filter">
    <button type="button" class="sch-filter-chip${count ? ' is-on' : ''}" data-act="schedule-filters" aria-expanded="${open}" aria-controls="schedule-departments">
      ${FILTER_ICON}Filter${count ? html`<span class="sch-filter-count"><span class="sr-only">, </span>${count}<span class="sr-only"> departments</span></span>` : ''}
    </button>
    ${open ? html`<div class="sch-pop" id="schedule-departments" role="group" aria-label="Departments">
      <div class="sch-pop-quick">
        <button type="button" id="sch-dept-all" data-act="schedule-departments" data-set="all" aria-pressed="${all}">All</button>
        ${mine.length ? html`<button type="button" id="sch-dept-mine" data-act="schedule-departments" data-set="mine" aria-pressed="${same}">Mine</button>` : ''}
      </div>
      <div class="sch-pop-list">${DEPARTMENTS.map((department, i) => {
        const on = shown.includes(department.name);
        return html`<button type="button" class="sch-pop-item" id="sch-dept-${i}" data-act="schedule-department" data-department="${department.name}" aria-pressed="${on}">
          <span class="sch-box" aria-hidden="true">${CHECK}</span><span>${department.name}</span>${mine.includes(department.name) ? html`<small>Yours</small>` : ''}</button>`;
      })}</div>
    </div>` : ''}
  </div>`;
}

/* "Show all": in My Duty, the full lists of the departments the member
   serves in; in Department, every department. */
function showAll() {
  if (!ui.me || onlyDepartment()) return '';
  const mine = scope() === 'mine';
  if (!mine && !myDepartments().length) return '';
  const on = mine ? !!ui.schedule.allMine : departments().length === DEPARTMENTS.length;
  return html`<button type="button" class="sch-toggle" data-act="schedule-show-all" aria-pressed="${on}">
    <span class="sch-box" aria-hidden="true">${CHECK}</span>${mine ? 'Show all' : 'Show all departments'}</button>`;
}

function top() {
  return html`<div class="sch-bar">
      ${segmented('scope', 'Show', [['mine', 'My Duty'], ['department', 'Department']], scope(),
        key => html`data-act="schedule-scope" data-scope="${key}"`)}
      ${filter()}
    </div>
    <div class="sch-controls">
      ${segmented('mode', 'View', [['week', 'Week'], ['month', 'Month']], mode(),
        key => html`data-act="schedule-mode" data-mode="${key}"`)}
      ${showAll()}
    </div>`;
}

/* Week: the changer, labelled by week. */
function weekHead(sel) {
  const names = { 0: 'This week', 1: 'Next week', '-1': 'Last week' };
  const named = names[sel.offset];
  const sub = [named ? weekRange(sel.from) : '', tally(sel)].filter(Boolean).join(' · ');
  return html`<section class="sch-period" aria-label="Week">
    ${monthChanger({ act: STEP, unit: 'week', id: 'schedule-title', label: named || weekRange(sel.from), sub, offset: sel.offset })}
  </section>`;
}

/* Month: the changer inside a card, then a row of the month's service days.
   ✓ on a day the member served, ink on the chosen day, "×2" when they
   serve twice that day, and a dot under a day they have no duty. */
function monthStrip(sel) {
  const month = sel.from.slice(0, 7);
  const label = month.slice(0, 4) === todayISO().slice(0, 4) ? monthName(month).replace(/ \d{4}$/, '') : monthName(month);
  return html`<section class="sch-strip" aria-label="${monthName(month)}">
    ${monthChanger({ act: STEP, id: 'schedule-title', label, sub: tally(sel), offset: sel.offset })}
    ${sel.days.length ? html`<div class="sch-days" role="group" aria-label="Service days">${sel.days.map(date => {
      const onDay = sel.items.filter(service => service.date === date);
      const count = dutiesOf(ui.me, onDay).length;
      const held = onDay.every(service => !isCurrent(service));
      const chosen = date === sel.date;
      const mark = held && count && !chosen ? html`<span class="sch-daymark" aria-hidden="true">✓</span>`
        : count > 1 ? html`<span class="sch-daymark" aria-hidden="true">×${count}</span>`
          : !count ? html`<span class="sch-daydot" aria-hidden="true"></span>` : '';
      const said = [longDate(date), count ? (held ? 'you served' : count > 1 ? 'you serve ' + count + ' times' : 'you serve') : 'no duty for you'].join(', ');
      return html`<button type="button" class="sch-daychip${held ? ' is-held' : ''}${chosen ? ' is-selected' : ''}${count ? ' is-mine' : ''}" data-act="schedule-day" data-date="${date}" aria-pressed="${chosen}">
        <small aria-hidden="true">${weekdayShort(date)}</small><b aria-hidden="true">${dayOfMonth(date)}</b>${mark}<span class="sr-only">${said}</span></button>`;
    })}</div>` : ''}
  </section>`;
}

/* The services to come, open; those held, folded together at the bottom. */
function listing(sel) {
  if (!sel.items.length) return noServices(sel);
  return html`${sel.upcoming.length ? html`<div class="sch-list">${sel.upcoming.map((service, i) => serviceCard(service, i, service === sel.next))}</div>`
      : html`<p class="sch-none">Nothing more to come ${sel.mode === 'week' ? 'this week' : 'this month'}.</p>`}
    ${sel.held.length ? html`<section class="sch-earlier" aria-labelledby="sch-earlier">
      <h3 class="sch-earlier-label" id="sch-earlier">Earlier</h3>
      <div class="sch-past">${sel.held.map(pastRow)}</div>
    </section>` : ''}`;
}

export function render() {
  const detail = detailService();
  if (detail) return html`<div class="schedule-calendar is-detail">${detailView(detail)}</div>`;
  const sel = selection();
  return html`<div class="schedule-calendar is-${sel.mode}">
    ${top()}
    ${sel.mode === 'month' ? monthStrip(sel) : weekHead(sel)}
    ${listing(sel)}
  </div>`;
}
