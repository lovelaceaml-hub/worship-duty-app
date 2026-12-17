import { draftOnly } from '../../preview.js';
/* Manage, Checks: double duties to sort out (with people who could take one
   of the duties instead), duties the services of the next four weeks
   usually have that are still empty, and how much each member is serving. */
import { html } from '../../html.js';
import { defineActions } from '../../actions.js';
import { data, ui, nameOf } from '../../store.js';
import { empty } from '../../ui/components.js';
import { departmentOf, dutyName } from '../../config/duties.js';
import { upcoming, serviceId } from '../../lib/services.js';
import { shortDate, todayISO, addDays } from '../../lib/dates.js';
import { workload, suggestReplacements, recentLoad } from '../../lib/workload.js';
import { fillDuties } from '../../lib/fill.js';
import { byTitle } from '../../lib/names.js';
import { roster, profileOf, loadRoster, refreshRosters } from '../../services/rosters.js';
import { legacyRoster } from '../../services/departments.js';
import { openConflicts } from '../../services/attention.js';
import { canEditDuty } from '../../services/access.js';
import { canSetOkPair } from '../../services/schedule.js';
import { managedDepartment, shownFor, departmentsShown, serviceById } from './scope.js';
import { openServiceFromChecks } from './services.js';
import { planContext, needsLook } from './plan-cell.js';
import { saveDutyWithUndo } from '../../ui/undo-duty.js';
import { railLayout } from '../../ui/pieces.js';

function conflicts(stats) {
  const list = openConflicts().filter(item => shownFor(managedDepartment())(item.service));
  if (!list.length) return empty('No double duties to sort out.');
  return html`<div class="card conflict-list">${list.map(({ service, conflict }) => {
    const id = serviceId(service);
    const key = 'reassign-' + id + '-' + encodeURIComponent(conflict.name);
    const open = !!ui.expanded[key];
    const editable = draftOnly ? [] : conflict.duties.filter(canEditDuty);
    return html`<article class="conflict">
      <h4 class="conflict-who"><button type="button" class="conflict-when" data-act="planning-checks-open" data-service="${id}">
        <strong>${nameOf(conflict.name)}</strong>
        <span>${shortDate(service.date)} · ${service.service}</span>
        <span class="sr-only">Open ${service.worship} service</span>
      </button></h4>
      <p class="conflict-duties">${conflict.duties.map(dutyName).join(' + ')}</p>
      ${draftOnly ? '' : html`<div class="action-pair">
        ${editable.length ? html`<button type="button" class="ghost" data-act="expand" data-key="${key}" aria-expanded="${open}" aria-controls="${key}">${open ? 'Close options' : 'Reassign'}</button>` : ''}
        <button type="button" class="ghost mark-ok" data-act="double-duty" data-service="${id}" data-name="${conflict.name}" data-ok="true">Allow once</button>
      </div>`}
      ${!editable.length ? '' : html`<div class="conflict-options" id="${key}"${open ? '' : ' hidden'}>
        ${open ? editable.map(duty => {
          const options = suggestReplacements(service, duty, roster(departmentOf(duty).name), stats, { exclude: conflict.name, limit: 2 });
          return html`<div class="conflict-swap">
            <span class="conflict-duty">Give ${dutyName(duty)} to</span>
            ${options.length ? html`<div class="action-pair">${options.map(profile => html`<button type="button" class="ghost" data-act="planning-assign"
              data-service="${id}" data-duty="${duty}" data-uid="${profile.memberUid}" aria-label="Assign ${dutyName(duty)} to ${nameOf(profile.memberName)}">${nameOf(profile.memberName)}</button>`)}</div>`
              : html`<span class="hint">No eligible replacements</span>`}
          </div>`;
        }) : ''}
      </div>`}
    </article>`;
  })}</div>`;
}

/* Empty duties of the next four weeks that services like these usually
   have (the duties Fill fills), services not planned yet included. */
function openDuties(coming) {
  const usual = fillDuties(data.services, todayISO());
  const horizon = addDays(todayISO(), 28);
  const own = new Set(departmentsShown().flatMap(department => department.duties));
  const rows = coming.filter(service => service.date <= horizon).map(service => {
    const assignments = service.assignments || {};
    const missing = usual(service).filter(duty => own.has(duty) && !assignments[duty]);
    return missing.length ? { service, missing } : null;
  }).filter(Boolean);
  return html`<section class="card">
    <h3 class="card-subtitle" id="plan-open">Not filled, next 4 weeks</h3>
    <p class="hint">Open a service to fill its usual duties.</p>
    ${rows.length ? rows.map(({ service, missing }) => html`<p class="open-duty"><button type="button" class="link open-duty-when" data-act="planning-checks-open" data-service="${serviceId(service)}">${shortDate(service.date)} · ${service.service}</button>
      <span>${missing.map(dutyName).join(', ')}</span></p>`) : html`<p class="hint">Every service in the next 4 weeks has its usual duties filled.</p>`}
  </section>`;
}

/* People on duties in the next four weeks they can no longer take: the
   planner's red names, with the reason (double duties have their own list). */
function namesToCheck(coming) {
  const horizon = addDays(todayISO(), 28);
  const soon = coming.filter(service => service.date <= horizon);
  const context = planContext(soon, fillDuties(data.services, todayISO()));
  const duties = departmentsShown().flatMap(department => department.duties);
  const rows = soon.flatMap(service => duties.map(duty => ({ service, duty, look: needsLook(service, duty, context) })))
    .filter(item => item.look && !item.look.double).map(item => Object.assign(item, { why: item.look.note }));
  if (!rows.length) return '';
  return html`<section class="card">
    <h3 class="card-subtitle" id="plan-names">Names to check, next 4 weeks</h3>
    <p class="hint">Open a service to change an assignment.</p>
    ${rows.map(({ service, duty, why }) => html`<p class="open-duty"><button type="button" class="link open-duty-when" data-act="planning-checks-open" data-service="${serviceId(service)}">${shortDate(service.date)} · ${service.service}</button>
      <span>${dutyName(duty)}: ${nameOf(service.assignments[duty])} (${why.charAt(0).toLowerCase() + why.slice(1)})</span></p>`)}
  </section>`;
}

function workloadTable(stats) {
  const department = managedDepartment();
  const year = todayISO().slice(0, 4);
  const thisYear = {};
  data.services.forEach(service => {
    if (!service.date.startsWith(year) || service.date >= todayISO()) return;
    Object.values(service.assignments || {}).forEach(name => { if (name) thisYear[name] = (thisYear[name] || 0) + 1; });
  });
  const names = Object.keys(stats).filter(name => stats[name].total > 0 || data.members.includes(name))
    .filter(name => department === 'All' || legacyRoster(department).includes(name) ||
      roster(department).some(profile => profile.memberName === name));
  names.sort((a, b) => recentLoad(stats, b) - recentLoad(stats, a) || byTitle(a, b));
  return html`<section class="card">
    <h3 class="card-subtitle" id="plan-load">Who is serving how much</h3>
    <p class="hint">Busiest first, counting the past 8 weeks and upcoming duties.</p>
    <div class="table-wrap scroll-x" tabindex="0" role="region" aria-label="Who is serving how much"><table class="table">
      <thead><tr><th>Member</th><th>4 weeks</th><th>8 weeks</th><th>Coming up</th><th>So far in ${year}</th><th>Last served</th><th>Next</th></tr></thead>
      <tbody>${names.map(name => {
        const row = stats[name];
        return html`<tr class="${recentLoad(stats, name) === 0 ? 'is-idle' : ''}"><td>${nameOf(name)}</td><td>${row.past4}</td><td>${row.past8}</td>
          <td>${row.upcoming}</td><td>${thisYear[name] || 0}</td><td>${row.last ? shortDate(row.last) : '-'}</td><td>${row.next ? shortDate(row.next) : '-'}</td></tr>`;
      })}</tbody>
    </table></div>
  </section>`;
}

export function render() {
  departmentsShown().forEach(department => loadRoster(department.name));
  const stats = workload(data.services, data.members, todayISO());
  // Every coming service: one where the department has no one yet needs it most.
  const parts = [
    ['plan-double', 'Double duties', html`<h3 class="section-heading" id="plan-double">Double duties</h3>${conflicts(stats)}`],
    ['plan-ok', 'Always OK together', okPairs(), 1],
    ['plan-names', 'Names to check', namesToCheck(upcoming(data.services))],
    ['plan-open', 'Not filled', openDuties(upcoming(data.services))],
    ['plan-load', 'Who is serving how much', workloadTable(stats)]
  ].filter(([, , markup]) => String(markup).trim());
  // "On this page" leads to each part (ui/pieces.js).
  return railLayout(parts.map(([id, label, , depth]) => ({ id, label, depth: depth || 0 })), parts.map(([, , markup]) => markup));
}

/* The two duties marked always OK together, for anyone, with a way back
   for the leaders of either duty's department. */
function okPairs() {
  const saved = Array.isArray(data.settings.okPairs) ? data.settings.okPairs : [];
  if (!saved.length) return '';
  return html`<section class="card">
    <h3 class="card-subtitle" id="plan-ok">Always OK together</h3>
    <p class="hint">Anyone may hold these two duties in one service. Fill may propose them together.</p>
    ${saved.map(key => {
      const duties = key.split(' + ');
      return html`<p class="card-note">${duties.map(dutyName).join(' and ')}
        ${!draftOnly && canSetOkPair(duties) ? html` · <button type="button" class="link" data-act="ok-pair" data-duties="${duties.join('|')}" data-ok="false">Remove</button>` : ''}</p>`;
    })}
  </section>`;
}

/* Opening Checks reads the department lists again. */
export function opened() { refreshRosters(departmentsShown().map(department => department.name)); }

export function mounted(view) {
  const id = ui.checksFocus;
  if (!id) return;
  ui.checksFocus = '';
  const target = Array.from(view.querySelectorAll('[data-act="planning-checks-open"]')).find(link => link.dataset.service === id);
  if (target) {
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'center' });
  }
}

defineActions({
  'planning-checks-open': el => openServiceFromChecks(el.dataset.service),
  'planning-assign': {
    allowed: el => canEditDuty(el.dataset.duty),
    run: el => {
      const service = serviceById(el.dataset.service);
      const profile = profileOf(departmentOf(el.dataset.duty).name, el.dataset.uid);
      if (!service || !profile) return;
      saveDutyWithUndo(service, el.dataset.duty, profile);
    }
  }
});
