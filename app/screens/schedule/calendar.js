/* My Duty lists the month’s assignments. Schedule adds a calendar, a day card and department filters. */
import { html } from '../../html.js';
import { ui } from '../../store.js';
import { DEPARTMENTS } from '../../config/duties.js';
import { dutiesOf, serviceClock } from '../../lib/services.js';
import { monthName, longDate, todayISO, addDays, weekOf } from '../../lib/dates.js';
import { onlyDepartment } from '../../services/access.js';
import { isCurrent } from '../../ui/components.js';
import { monthChanger } from '../../ui/month-changer.js';
import { icon } from '../../ui/icons.js';
import { dutyView } from '../my-duties.js';
import {
  selection, scope, departments, myDepartments, noServices, detailService
} from './index.js';
import { dayCard } from './cards.js';
import { detailView } from './detail.js';

const CHECK = icon('check', { className: 'sch-check' });
const STEP = html`data-act="schedule-step"`;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function viewOptions() {
  if (!ui.schedule.filters || onlyDepartment() || scope() === 'mine') return '';
  const shown = departments();
  const mine = myDepartments();
  const all = shown.length === DEPARTMENTS.length;
  const same = mine.length === shown.length && mine.every(name => shown.includes(name));
  return html`<div class="sch-pop" id="schedule-view-options" role="dialog" aria-label="View options">
    <p class="sch-pop-label">Departments</p>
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
    </div>
  </div>`;
}

function period(sel) {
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
  const page = sel.from;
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
  return dutyView({ from: sel.from, to: sel.to, current: sel.offset === 0, entering, none: 'Nothing more to come this month.', empty: noServices(sel) });
}

export function render({ entering = false } = {}) {
  const detail = detailService();
  if (detail) return html`<div class="schedule-calendar is-detail">${detailView(detail)}</div>`;
  const sel = selection();
  const mine = ui.me && scope() === 'mine';
  return html`<div class="schedule-calendar is-month is-${mine ? 'mine' : 'department'}">
    ${viewOptions()}
    ${period(sel)}
    ${mine ? myDutyView(sel, entering) : departmentView(sel)}
  </div>`;
}
