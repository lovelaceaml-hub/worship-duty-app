/* Markup pieces shared by every screen. */
import { html } from '../html.js';
import { sheepNotice } from './sheep-art.js';
import { DEPARTMENTS, dutyName } from '../config/duties.js';
import { ui, feature, nameOf } from '../store.js';
import { doubleDuties, isMarkedOk } from '../lib/conflicts.js';
import { isUpcoming, isNow } from '../lib/services.js';
import { hasDuty } from '../lib/worship.js';
import { memberPastel } from './pastel.js';

/* Whether a service is still to come or just started: the Schedule and My
   Duties keep a service for 20 minutes after it starts (isNow), and call it
   "Now" meanwhile. */
export function isCurrent(service) {
  return isUpcoming(service) || isNow(service);
}

export function nowTag(service) {
  return isNow(service) ? html`<span class="service-now">Now</span>` : '';
}

function person(name) {
  const mine = !!ui.me && name === ui.me;
  return html`<span class="person${mine ? ' is-me' : ''}" data-pastel="${memberPastel(name)}">${mine ? 'You' : nameOf(name)}</span>`;
}

/* A small mark after a name that holds two duties in one service: "!" while
   it needs a look, a check once a leader marked it OK. The words are there
   for screen readers and touch, not only the color. An allowed pair (a
   prayer with an usher duty) is not a double duty and gets no mark. */
function doubleDutyFlag(service, conflicts, name) {
  const conflict = conflicts.find(item => item.name === name);
  if (!conflict) return '';
  return isMarkedOk(service, conflict)
    ? html`<span class="flag is-ok" title="Two duties, marked OK by a leader"><span aria-hidden="true">✓</span><span class="sr-only">Two duties, marked OK by a leader</span></span>`
    : html`<span class="flag" title="Two duties in this service, needs a look"><span aria-hidden="true">!</span><span class="sr-only">Two duties in this service, needs a look</span></span>`;
}

/* Duty rows grouped by department. `only` limits them to one department. */
export function dutyGroups(service, { only = '', showEmpty = feature('emptyDuties') } = {}) {
  const assignments = service.assignments || {};
  const conflicts = feature('conflictWarnings') ? doubleDuties(service) : [];
  return DEPARTMENTS.filter(department => !only || only === 'All' || department.name === only).map(department => {
    const duties = department.duties.filter(duty => assignments[duty] || (showEmpty && hasDuty(service, duty)));
    if (!duties.length) return '';
    return html`<div class="duty-group" style="--dept: ${department.color}">
      <h4 class="duty-group-name">${department.name}</h4>
      ${duties.map(duty => html`<div class="duty-row${ui.me && assignments[duty] === ui.me ? ' is-mine' : ''}">
        <span class="duty-name">${dutyName(duty)}</span>
        ${assignments[duty] ? html`${person(assignments[duty])}${doubleDutyFlag(service, conflicts, assignments[duty])}` : html`<span class="person is-empty">Not filled</span>`}
      </div>`)}
    </div>`;
  });
}

/* One word per state, the same for members and leaders: a member who asked
   for a change sees "Asked" on the duty and in their list. */
export function statusChip(status) {
  const labels = { pending: 'Asked', approved: 'Approved', declined: 'Declined', withdrawn: 'Withdrawn', completed: 'Done', past: 'Past', new: 'New', done: 'Done' };
  return html`<span class="status status-${status}">${labels[status] || status}</span>`;
}

export function empty(text) {
  return sheepNotice(text); // the SVG sheep for empty and loading states (sheep-art.js)
}

export function memberOptions(names, selected = '', placeholder = 'Choose a member') {
  return html`<option value="">${placeholder}</option>${names.map(name =>
    html`<option value="${name}"${name === selected ? ' selected' : ''}>${nameOf(name)}</option>`)}`;
}
