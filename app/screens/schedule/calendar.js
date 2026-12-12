/* The My Duty and Schedule tabs' page: the month changer (a week in
   Week), then
   - My Duty: the member's own duties within the week or month
     (my-duties.js dutyView);
   - Schedule: a compact calendar of the week or month (a short ink bar
     on days the member serves, a tiny dot per service) and the chosen
     day's card under it (cards.js).
   View options (the header button) is a small popover with Week or Month
   and, on the Schedule, the departments. A service opens on its own page
   (detail.js). */
import { html } from '../../html.js';
import { ui } from '../../store.js';
import { DEPARTMENTS } from '../../config/duties.js';
import { dutiesOf, serviceClock } from '../../lib/services.js';
import { monthName, longDate, todayISO, addDays } from '../../lib/dates.js';
import { onlyDepartment } from '../../services/access.js';
import { isCurrent } from '../../ui/components.js';
import { monthChanger } from '../../ui/month-changer.js';
import { icon } from '../../ui/icons.js';
import { dutyView } from '../my-duties.js';
import {
  selection, mode, scope, departments, myDepartments, weekRange, noServices, detailService, weekOf
} from './index.js';
import { dayCard } from './cards.js';
import { detailView } from './detail.js';

const CHECK = icon('check', { className: 'sch-check' });
const STEP = html`data-act="schedule-step"`;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/* A pill track whose white thumb slides from the choice the member left.
   A redraw soon after (the list marking duties seen) keeps the slide going. */
const thumbs = {};
function segmented(name, label, options, value, act) {
  const at = options.findIndex(([key]) => key === value);
  const last = thumbs[name];
  if (!last || last.at !== at) thumbs[name] = { at, from: last ? last.at : -1, since: Date.now() };
  const { from, since } = thumbs[name];
  const moving = from >= 0 && at >= 0 && from !== at && Date.now() - since < 600;
  return html`<div class="sch-switch is-${name}${moving ? ' is-moving' : ''}" role="group" aria-label="${label}" style="--at:${at};--from:${from};--d:${Math.sign(at - from) || 1};--n:${options.length}">
    <span class="sch-thumb" aria-hidden="true"></span>
    ${options.map(([key, text]) => html`<button type="button" ${act(key)} aria-pressed="${key === value}">${text}</button>`)}
  </div>`;
}

/* View options: Week or Month, then (on the Schedule) the departments it
   shows (All, Mine, and one row each). It hangs under the header button. */
function viewOptions() {
  if (!ui.schedule.filters) return '';
  const shown = departments();
  const mine = myDepartments();
  const all = shown.length === DEPARTMENTS.length;
  const same = mine.length === shown.length && mine.every(name => shown.includes(name));
  return html`<div class="sch-pop" id="schedule-view-options" role="dialog" aria-label="View options">
    <p class="sch-pop-label" id="sch-pop-view">View</p>
    ${segmented('mode', 'View', [['week', 'Week'], ['month', 'Month']], mode(), key => html`data-act="schedule-mode" data-mode="${key}"`)}
    ${onlyDepartment() || scope() === 'mine' ? '' : html`<p class="sch-pop-label">Departments</p>
    <div id="schedule-departments" role="group" aria-label="Departments">
      <div class="sch-pop-quick">
        <button type="button" id="sch-dept-all" data-act="schedule-departments" data-set="all" aria-pressed="${all}">All</button>
        ${mine.length ? html`<button type="button" id="sch-dept-mine" data-act="schedule-departments" data-set="mine" aria-pressed="${same}">Mine</button>` : ''}
      </div>
      <div class="sch-pop-list">${DEPARTMENTS.map((department, i) => {
        const on = shown.includes(department.name);
        return html`<button type="button" class="sch-pop-item" id="sch-dept-${i}" data-act="schedule-department" data-department="${department.name}" aria-pressed="${on}">
          <span class="sch-box" aria-hidden="true">${CHECK}</span><span>${department.name}</span>${mine.includes(department.name) ? html`<small>Yours</small>` : ''}</button>`;
      })}</div>
    </div>`}
  </div>`;
}

/* The month changer, labelled by month or by week. */
function period(sel) {
  if (sel.mode === 'week') {
    const names = { 0: 'This week', 1: 'Next week', '-1': 'Last week' };
    const named = names[sel.offset];
    const sub = named ? weekRange(sel.from) : '';
    return html`<section class="sch-period" aria-label="Week">
      ${monthChanger({ act: STEP, unit: 'week', id: 'schedule-title', label: named || weekRange(sel.from), sub, offset: sel.offset })}
    </section>`;
  }
  const month = sel.from.slice(0, 7);
  return html`<section class="sch-period" aria-label="${monthName(month)}">
    ${monthChanger({ act: STEP, id: 'schedule-title', label: monthName(month), offset: sel.offset })}
  </section>`;
}

/* Where the ink circle behind the chosen day was last drawn, so a new day
   in the same month slides it across (index.js mounted() moves it). */
let circle = { page: '', at: -1 };

/* The calendar: whole weeks from Sunday, a compact cell per day. Days
   outside the month are grey and quiet. A day the member serves has a short
   ink bar under its number (read out as "you serve"); each service is a
   tiny dot, ink when the member serves it. One ink circle sits behind the
   chosen day. */
function calendar(sel) {
  const start = weekOf(sel.from);
  const end = addDays(weekOf(sel.to), 6);
  const days = [];
  for (let iso = start; iso <= end; iso = addDays(iso, 1)) days.push(iso);
  const today = todayISO();
  const page = sel.mode + sel.from;
  const at = days.indexOf(sel.date);
  const from = circle.page === page && circle.at >= 0 && at >= 0 && circle.at !== at ? circle.at : at;
  circle = { page, at };
  const spot = index => html`--x:${index % 7};--y:${Math.floor(index / 7)}`;
  const sliding = from !== at;
  return html`<section class="sch-month" aria-label="Calendar">
    <div class="sch-weekdays" aria-hidden="true">${WEEKDAYS.map(day => html`<span>${day}</span>`)}</div>
    <div class="sch-grid" style="--rows:${days.length / 7}">${at >= 0 ? html`<span class="cal-sel" aria-hidden="true" style="${spot(from)}"${sliding ? html` data-to="${spot(at)}"` : ''}></span>` : ''}${days.map((iso, index) => {
      const outside = iso < sel.from || iso > sel.to;
      const week = html` style="--w:${Math.floor(index / 7)}"`;
      if (outside) return html`<span class="sch-cell is-outside" aria-hidden="true"${week}><b>${Number(iso.slice(8))}</b></span>`;
      const onDay = sel.items.filter(service => service.date === iso);
      const mine = onDay.filter(service => dutiesOf(ui.me, [service]).length);
      const chosen = iso === sel.date;
      const held = onDay.length && onDay.every(service => !isCurrent(service));
      const said = [longDate(iso), onDay.length ? onDay.map(service => serviceClock(service) + ' ' + service.service).join(', ') : 'no services',
        mine.length ? (held ? 'you served' : 'you serve') : ''].filter(Boolean).join(', ');
      return html`<button type="button" class="sch-cell${chosen ? ' is-selected' : ''}${mine.length ? ' is-mine' : ''}${held ? ' is-held' : ''}${iso === today ? ' is-today' : ''}"
        data-act="schedule-day" data-date="${iso}" aria-pressed="${chosen}"${iso === today ? ' aria-current="date"' : ''}${chosen && sliding ? ' data-arriving' : ''}${week}>
        <span class="sr-only">${said}</span>
        <b aria-hidden="true">${Number(iso.slice(8))}</b>
        ${mine.length ? html`<span class="sch-you" aria-hidden="true"></span>` : ''}
        ${onDay.length ? html`<span class="sch-dots" aria-hidden="true">${onDay.slice(0, 4).map(service => html`<i${mine.includes(service) ? ' class="is-mine"' : ''}></i>`)}</span>` : ''}
      </button>`;
    })}</div>
  </section>`;
}

function departmentView(sel) {
  if (!sel.items.length) return html`${calendar(sel)}${noServices(sel)}`;
  return html`${calendar(sel)}${dayCard(sel)}`;
}

function myDutyView(sel, entering) {
  const where = sel.mode === 'week' ? 'this week' : 'this month';
  return dutyView({ from: sel.from, to: sel.to, current: sel.offset === 0, entering, none: 'Nothing more to come ' + where + '.', empty: noServices(sel) });
}

export function render({ entering = false } = {}) {
  const detail = detailService();
  if (detail) return html`<div class="schedule-calendar is-detail">${detailView(detail)}</div>`;
  const sel = selection();
  const mine = ui.me && scope() === 'mine';
  return html`<div class="schedule-calendar is-${sel.mode} is-${mine ? 'mine' : 'department'}">
    ${viewOptions()}
    <h2 class="screen-title tab-title">${mine ? 'My Duty' : 'Schedule'}</h2>
    ${period(sel)}
    ${mine ? myDutyView(sel, entering) : departmentView(sel)}
  </div>`;
}
