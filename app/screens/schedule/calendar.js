/* The Schedule. Week, the opening view, shows this week's services as plain
   cards. Month is a calendar beside the chosen day. "All services" lists them
   one after another; a search lists the matches. */
import { html, plural } from '../../html.js';
import { ui, nameOf } from '../../store.js';
import { departmentSelect } from '../../ui/components.js';
import { serviceClock, dutiesOf } from '../../lib/services.js';
import { toISO, longDate, shortDate, monthName, todayISO, addDays } from '../../lib/dates.js';
import {
  selection, serves, monthNav, modeToggle, todayButton, searchBox, pastControl, timeButtons, servicePanel,
  allServicesList, noServices, emptyText, shownDepartment
} from './index.js';
import { onlyDepartment } from '../../services/access.js';
import { dutyName, ALL_DUTIES, departmentNamed } from '../../config/duties.js';
import { serviceId } from '../../lib/services.js';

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
  return html`<section class="calendar" aria-label="${monthName(month)}">
    <div class="calendar-weekdays" aria-hidden="true">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => html`<span>${day}</span>`)}</div>
    <div class="calendar-grid">${days.map(iso => {
      const onDay = servicesByDate.get(iso) || [];
      const mine = dutiesOf(ui.me, onDay).map(({ duty }) => dutyName(duty));
      const outside = !iso.startsWith(month);
      // The label starts with what the day shows (date, You, times) so voice control can name it.
      const label = [longDate(iso) + (mine.length ? ', You' : ''), onDay.length
        ? onDay.map(serviceClock).join(', ') + '. ' + onDay.map(service => service.service + (/^(Morning|Afternoon|Evening)$/i.test(service.service) ? ' Service' : '')).join(', ')
        : 'No services', mine.length ? 'you serve ' + mine.join(', ') : ''].filter(Boolean).join(', ');
      return html`<button type="button" class="calendar-day${outside ? ' is-outside' : ''}${iso === selected ? ' is-selected' : ''}${onDay.length ? ' has-services' : ''}"
        data-act="schedule-date" data-date="${iso}" aria-pressed="${iso === selected}" aria-label="${label}" aria-current="${iso === today ? 'date' : 'false'}">
        <span class="calendar-date">${Number(iso.slice(8))} ${mine.length ? html`<span class="calendar-you">You</span>` : ''}</span>
        <span class="calendar-services">${onDay.map(service => html`<span class="calendar-service is-${String(service.service || '').toLowerCase().replace(/\s+/g, '-')}${serves(service) ? ' is-mine' : ''}">${serviceClock(service)}</span> `)}</span>
      </button>`;
    })}</div>
  </section>`;
}

function inspector(date, service, onDate) {
  if (!service) {
    return html`<aside class="day-panel" aria-label="Chosen day">
      ${date ? html`<h2 class="day-panel-title" tabindex="-1">${longDate(date)}</h2>` : ''}
      ${noServices(shownDepartment() === 'All' ? 'No services on this day. Pick a day with a service.' : emptyText('on this day'))}
    </aside>`;
  }
  return html`<aside class="day-panel" aria-label="Chosen service">
    <h2 class="day-panel-title" tabindex="-1">${longDate(service.date)}</h2>
    ${timeButtons(onDate, service)}
    ${servicePanel(service)}
  </aside>`;
}

const WEEK_ROWS = 3;

/* One service as a plain card: the date and service, its time, then duty and
   name rows. The Presider and the member's own duties come first; the rest
   open in the Month view. */
function weekCard(service, index) {
  const department = shownDepartment();
  const order = department === 'All' ? ALL_DUTIES : departmentNamed(department).duties;
  const filled = order.filter(duty => service.assignments?.[duty]);
  const rank = duty => duty === 'Presider' ? 0 : service.assignments[duty] === ui.me ? 1 : 2;
  const rows = filled.slice().sort((a, b) => rank(a) - rank(b));
  const shown = rows.slice(0, WEEK_ROWS);
  const more = rows.length - shown.length;
  return html`<article class="week-card" data-service="${serviceId(service)}" style="--i:${index}">
    <button type="button" class="week-card-head" data-act="schedule-service" data-service="${serviceId(service)}">
      <strong>${shortDate(service.date)} · ${service.service}</strong><span>${serviceClock(service)}</span>
    </button>
    ${shown.length ? html`<dl class="week-rows">${shown.map(duty => {
      const mine = service.assignments[duty] === ui.me;
      return html`<div class="${mine ? 'is-mine' : ''}"><dt>${dutyName(duty)}</dt><dd>${mine ? 'You' : nameOf(service.assignments[duty])}</dd></div>`;
    })}</dl>` : html`<p class="week-empty">Not planned yet.</p>`}
    ${more > 0 ? html`<button type="button" class="link week-more" data-act="schedule-service" data-service="${serviceId(service)}">${plural(more, 'more duty', 'more duties')}</button>` : ''}
  </article>`;
}

function weekView(sel) {
  const today = todayISO();
  const end = addDays(today, 6);
  let services = sel.all.filter(service => service.date >= today && service.date <= end);
  const thisWeek = services.length > 0;
  if (!thisWeek) services = sel.all.filter(service => service.date >= today).slice(0, 3);
  return html`<section class="week-view" aria-labelledby="week-title">
    <h2 class="week-title" id="week-title">${thisWeek ? 'This week' : 'Coming up'}</h2>
    ${modeToggle()}
    ${services.length ? html`<div class="week-list">${services.map(weekCard)}</div>` : noServices(emptyText('coming up'))}
    <div class="week-tools">${searchBox()}${onlyDepartment() ? '' : departmentSelect()}</div>
  </section>`;
}

export function render() {
  const sel = selection();
  const { month, date, service, onDate, inMonth } = sel;
  const listView = ui.schedule.mode === 'all' || !!ui.schedule.query;
  if (ui.schedule.mode === 'week' && !ui.schedule.query) return html`<div class="schedule-calendar is-week">${weekView(sel)}</div>`;
  return html`<div class="schedule-calendar">
    <div class="schedule-toolbar">
      ${ui.schedule.query ? html`<h2 class="month-title">Search results</h2>` : html`
        ${monthNav(month)}
        <p class="month-count">${plural(inMonth.length, 'service')}</p>`}
      ${todayButton()}
      ${modeToggle()}
    </div>
    <div class="schedule-filters">${searchBox()}${onlyDepartment() ? '' : departmentSelect()}${pastControl()}</div>
    <div class="schedule-body">
      ${listView ? allServicesList(sel) : html`${monthGrid(month, inMonth, date)}${inspector(date, service, onDate)}`}
    </div>
  </div>`;
}
