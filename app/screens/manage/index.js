import { draftOnly } from '../../preview.js';
/* Manage: the leaders' tab. Leaders work in the departments they lead;
   administrators can also pick "All departments" and see the whole app.
   Each section is its own module; a section's opened() runs when the leader
   switches to it. Manage opens on Requests when some wait, otherwise on the
   month plan. */
import { html } from '../../html.js';
import { defineActions } from '../../actions.js';
import { ui } from '../../store.js';
import { render as redraw } from '../../render.js';
import { empty } from '../../ui/components.js';
import { managedDepartments, canManageAnyDepartment, canManageLeaders, isAdmin } from '../../services/access.js';
import * as departments from './departments.js';
import * as services from './services.js';
import * as planning from './planning.js';
import * as requests from './requests.js';
import * as leaders from './leaders.js';
import * as features from './features.js';
import * as dataSection from './data.js';
import * as feedback from './feedback.js';
import { managedDepartment, setManagedDepartment } from './scope.js';

/* [id, label, module, count, whether the department picker applies]. The
   counts are attentionCounts(), worked out once per drawing by render. */
function sections(counts = {}) {
  const list = [
    ['services', 'Month plan', services, counts.replacements, true],
    ['requests', 'Requests', requests, counts.requests, true],
    ['planning', 'Checks', planning, counts.conflicts, true],
    ['departments', 'Departments', departments, 0, true]
  ];
  if (draftOnly) return list.filter(([id]) => id === 'services' || id === 'planning');
  if (canManageLeaders()) list.push(['leaders', 'Leaders', leaders]);
  if (isAdmin()) list.push(['features', 'Features', features], ['data', 'Data', dataSection], ['feedback', 'Feedback', feedback]);
  // Leaders see Data too, with only the Sheet import and check.
  else list.push(['data', 'Data', dataSection]);
  return list;
}

/* The section shown: the one picked. When Manage opens without one, it is
   Requests when some wait, else the month plan, and it stays put after that
   (answering the last request does not move the leader away). */
function currentSection(list) {
  const picked = list.find(([id]) => id === ui.manage);
  if (picked) return picked;
  const first = list.find(([id, , , count]) => id === 'requests' && count) || list[0];
  ui.manage = first[0];
  return first;
}

export function render({ attention } = {}) {
  if (!canManageAnyDepartment()) return empty('Your account does not manage a department.');
  const list = sections(attention);
  const current = currentSection(list);
  const department = managedDepartment();
  const allowed = managedDepartments();
  // The page's title is the department picked: a list styled as the title
  // where there is more than one, only where it changes what shows.
  const title = !current[4] ? html`<h1 class="manage-title">Manage</h1>`
    : allowed.length > 1 ? html`<label class="picker manage-picker"><span class="sr-only">Department</span>
      <select data-change="manage-department">${allowed.map(name => html`<option value="${name}"${name === department ? ' selected' : ''}>${name === 'All' ? 'All departments' : name}</option>`)}</select>
      <svg class="manage-picker-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>
    </label>` : current[0] === 'departments' ? html`<h1 class="manage-title">Manage</h1>` : html`<h1 class="manage-title picker-single">${department}</h1>`;
  return html`
    <header class="manage-head">${title}</header>
    <nav class="sections manage-tabs scroll-x" aria-label="Manage sections" data-subnav>
      ${list.map(([id, label, , count]) => html`<button type="button" class="${id === current[0] ? 'is-active' : ''}" data-act="manage-section" data-section="${id}"
        ${id === current[0] ? html`aria-current="page"` : ''}>${label}${count ? html` <span class="count">${count}</span>` : ''}</button>`)}
    </nav>
    <div class="manage-section" data-section="${current[0]}">${current[2].render()}</div>
    ${draftOnly || current[0] === 'data' ? '' : dataSection.sheetBar()}`;
}

export function mounted(view) {
  const current = sections().find(([id]) => id === ui.manage);
  if (current && current[2].mounted) current[2].mounted(view);
}

defineActions({
  'manage-section': el => {
    const section = sections().find(([id]) => id === el.dataset.section);
    if (!section) return;
    ui.manage = section[0];
    if (section[0] !== 'services') { ui.manageReturn = null; ui.scheduleReturn = null; }
    ui.departmentView = null;
    if (section[2].opened) section[2].opened();
    redraw();
  },
  'manage-department': {
    allowed: el => managedDepartments().includes(el.value),
    run: el => {
      // Fill's proposals stay with their department until saved or discarded.
      const changed = managedDepartment() !== el.value;
      const switched = setManagedDepartment(el.value);
      if (changed && switched) { ui.manageReturn = null; ui.scheduleReturn = null; }
      redraw();
    }
  }
});
