/* The Schedule. Week, the opening view, shows this week's services as cards.
   Month is a calendar with the chosen day's services under it. "All" lists
   every service one after another; a search lists the matches. A service
   opens on its own page (detail.js). */
import { html, plural } from '../../html.js';
import { ui } from '../../store.js';
import { serviceClock, dutiesOf } from '../../lib/services.js';
import { toISO, longDate, monthName, todayISO, addDays } from '../../lib/dates.js';
import {
  selection, monthNav, modeToggle, filterChip, filterPanel, allServicesList, noServices, emptyText, shownDepartment, detailService
} from './index.js';
import { dutyName } from '../../config/duties.js';
import { weekCard } from './cards.js';
import { detailView } from './detail.js';

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function monthGrid(month, services, selected) {
  const today = todayISO();
  const servicesByDate = new Map();
  services.forEach(service => {
    const onDay = servicesByDate.get(service.date) || [];
    onDay.push(service);
    servicesByDate.set(service.date, onDay);
  });
  const first = new Date(month + '-01T12:00:00');
  const daysInMonth = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const cells = Math.ceil((first.getDay() + daysInMonth) / 7) * 7;
  const start = new Date(first);
  start.setDate(1 - first.getDay());
  const days = [];
  for (let i = 0; i < cells; i++) {
    const date = new Date(start);
    date.setDate(start.getDate() + i);
    days.push(toISO(date));
  }
  return html`<section class="sch-month" aria-label="${monthName(month)}">
    <div class="sch-weekdays" aria-hidden="true">${WEEKDAYS.map(day => html`<span>${day}</span>`)}</div>
    <div class="sch-grid">${days.map(iso => {
      const onDay = servicesByDate.get(iso) || [];
      const mine = dutiesOf(ui.me, onDay).map(({ duty }) => duty);
      const label = [longDate(iso), onDay.length
        ? onDay.map(service => serviceClock(service) + ' ' + service.service + (/^(Morning|Afternoon|Evening)$/i.test(service.service) ? ' Service' : '')).join(', ')
        : 'No services', mine.length ? 'you serve ' + mine.map(dutyName).join(', ') : ''].filter(Boolean).join(', ');
      const classes = ['sch-day', iso.startsWith(month) ? '' : 'is-outside', iso === selected ? 'is-selected' : '', iso === today ? 'is-today' : '',
        mine.length ? 'is-mine' : onDay.length ? 'has-services' : ''].filter(Boolean).join(' ');
      return html`<button type="button" class="${classes}" data-act="schedule-date" data-date="${iso}" aria-pressed="${iso === selected}"
        aria-label="${label}" aria-current="${iso === today ? 'date' : 'false'}"><span>${Number(iso.slice(8))}</span></button>`;
    })}</div>
  </section>`;
}

/* The chosen day under the calendar: its date and count, then its services. */
function dayServices(date, onDate) {
  return html`<section class="sch-day-panel" aria-label="Chosen day">
    ${date ? html`<h2 class="day-panel-title sch-day-label" tabindex="-1">${longDate(date)} · ${plural(onDate.length, 'service')}</h2>` : ''}
    ${onDate.length ? html`<div class="sch-list">${onDate.map(weekCard)}</div>`
      : noServices(!date ? emptyText('this month') : shownDepartment() === 'All' ? 'No services this day.' : emptyText('on this day'))}
  </section>`;
}

/* The calm top: the title (with the month arrows in Month), the view
   switch and the Filter chip, and the filters once opened. */
function top(title, { month = '' } = {}) {
  return html`<header class="sch-top">
    ${month ? monthNav(month) : html`<h2 class="sch-title" id="schedule-title">${title}</h2>`}
    <div class="sch-controls">${modeToggle()}${filterChip()}</div>
    ${filterPanel()}
  </header>`;
}

function weekView(sel) {
  const today = todayISO();
  const end = addDays(today, 6);
  let services = sel.all.filter(service => service.date >= today && service.date <= end);
  const thisWeek = services.length > 0;
  if (!thisWeek) services = sel.all.filter(service => service.date >= today).slice(0, 3);
  return html`${top(thisWeek ? 'This week' : 'Coming up')}
    ${services.length ? html`<div class="sch-list">${services.map(weekCard)}</div>` : noServices(emptyText('coming up'))}`;
}

export function render() {
  const detail = detailService();
  if (detail) return html`<div class="schedule-calendar is-detail">${detailView(detail)}</div>`;
  const sel = selection();
  const { month, date, onDate, inMonth } = sel;
  if (ui.schedule.query) return html`<div class="schedule-calendar is-list">${top('Search results')}${allServicesList(sel)}</div>`;
  if (ui.schedule.mode === 'week') return html`<div class="schedule-calendar is-week">${weekView(sel)}</div>`;
  if (ui.schedule.mode === 'all') return html`<div class="schedule-calendar is-list">${top('', { month })}${allServicesList(sel)}</div>`;
  return html`<div class="schedule-calendar is-month">
    ${top('', { month })}
    ${monthGrid(month, inMonth, date)}
    ${dayServices(date, onDate)}
  </div>`;
}
