/* Manage, Leaders: who leads each department, and who may edit choir songs.
   A new leader chooses a new PIN the next time they sign in. */
import { html } from '../../html.js';
import { defineActions } from '../../actions.js';
import { data, nameOf, canonical } from '../../store.js';
import { renderSoon } from '../../render.js';
import { notice } from '../../ui/banners.js';
import { memberOptions } from '../../ui/components.js';
import { DEPARTMENTS } from '../../config/duties.js';
import { byTitle } from '../../lib/names.js';
import { call, problem } from '../../firebase.js';
import { canManageLeaders, leadersOf } from '../../services/access.js';

function songEditors() {
  const config = data.leaderConfig || window.WorshipDutyPermissions.DEFAULT_PERMISSION_CONFIG;
  return Array.isArray(config.songEditors) ? config.songEditors : [];
}

/* "a Worship leader", "a choir song editor" */
const roleName = (role, department) => role === 'songEditor' ? 'a choir song editor' : 'a ' + department + ' leader';

/* One row: the role's name, who has it (each with a small remove button),
   and an inline add: picking a member adds them. */
function roleRow(title, names, role, department, i) {
  const others = data.members.filter(name => !names.includes(name)).sort(byTitle);
  const label = roleName(role, department);
  return html`<div class="leader-row" style="--i: ${Math.min(i, 10)}">
    <div class="leader-who">
      <span class="leader-role">${title}</span>
      <span class="leader-names">${names.length ? names.map(name => html`<span class="leader-chip">${nameOf(name)}<button type="button" class="leader-remove" data-act="role-remove" data-role="${role}" data-department="${department}" data-name="${name}" aria-label="Remove ${nameOf(name)} as ${label}">×</button></span>`)
        : html`<span class="leader-none">No one yet</span>`}</span>
    </div>
    <select class="leader-add" data-change="role-pick" data-role="${role}" data-department="${department}" aria-label="Add ${label}">${memberOptions(others, '', '+ Add')}</select>
  </div>`;
}

export function render() {
  return html`<section class="card leader-list" aria-label="Department leaders">
      ${DEPARTMENTS.map((department, i) => roleRow(department.name, leadersOf(department.name), 'departmentLeader', department.name, i))}
    </section>
    <section class="card leader-list" aria-label="Choir song editors">
      ${roleRow('Choir song editors', songEditors(), 'songEditor', '', 0)}
      <p class="hint small leader-note">They can change choir songs and plan songs for any service. They do not get other leader rights.</p>
    </section>`;
}


async function saveRole(role, department, name, enabled) {
  const memberName = canonical(name);
  if (!memberName) return;
  try {
    const result = await call('updateRoleConfiguration', { roleType: role, department, memberName, enabled });
    if (result && result.config) data.leaderConfig = result.config;
    // A role change signs the member out of their role until they sign in again with a new PIN.
    notice(enabled ? nameOf(memberName) + ' is ' + roleName(role, department) + ' now. They sign in again and choose a new PIN.'
      : nameOf(memberName) + ' is no longer ' + roleName(role, department) + '.');
  } catch (error) {
    notice('That was not saved: ' + problem(error), true);
  }
  renderSoon();
}

defineActions({
  'role-pick': { allowed: () => canManageLeaders(), run: el => { if (el.value) saveRole(el.dataset.role, el.dataset.department, el.value, true); } },
  'role-remove': {
    allowed: () => canManageLeaders(),
    run: el => {
      if (confirm('Remove ' + nameOf(el.dataset.name) + ' as ' + roleName(el.dataset.role, el.dataset.department) + '?')) saveRole(el.dataset.role, el.dataset.department, el.dataset.name, false);
    }
  }
});
