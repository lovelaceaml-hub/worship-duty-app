import { draftOnly } from '../../preview.js';
/* Manage: the leaders' tab, laid out as the December boards (ManageHome,
   Duties). It opens on Manage home: the department that needs the leader
   most, the departments, and below them the admin tools. A department opens
   its own page (the month's duties, with change requests and checks inside
   it), and from there its Members, Requests and Checks. A leader of one
   department opens straight on that department's page.

   Every page but home has a top bar: a round back button, a small title, and
   the page's main action on the right. Each page is its own module; its
   opened() runs when the leader moves to it. */
import { html } from '../../html.js';
import { defineActions } from '../../actions.js';
import { ui } from '../../store.js';
import { render as redraw } from '../../render.js';
import { empty } from '../../ui/components.js';
import { managedDepartments, canManageAnyDepartment, canManageLeaders, isAdmin } from '../../services/access.js';
import * as home from './home.js';
import * as departments from './departments.js';
import * as services from './services.js';
import * as planning from './planning.js';
import * as requests from './requests.js';
import * as leaders from './leaders.js';
import * as features from './features.js';
import * as dataSection from './data.js';
import * as feedback from './feedback.js';
import { managedDepartment, setManagedDepartment } from './scope.js';
import { icon } from '../../ui/icons.js';

/* [id, title, module, kind]. `department` pages belong to the department
   managed; `tool` pages to the whole app. */
function pages() {
  const list = [
    ['home', 'Manage', home, 'home'],
    ['services', 'Duties', services, 'department'],
    ['requests', 'Requests', requests, 'department'],
    ['planning', 'Checks', planning, 'department'],
    ['departments', 'Members', departments, 'department']
  ];
  if (draftOnly) return list.filter(([id]) => ['home', 'services', 'planning'].includes(id));
  if (canManageLeaders()) list.push(['leaders', 'Leaders', leaders, 'tool']);
  if (isAdmin()) list.push(['features', 'Features', features, 'tool'], ['data', 'Data', dataSection, 'tool'], ['feedback', 'Feedback', feedback, 'tool']);
  // Leaders see Data too, with only the Sheet import and check.
  else list.push(['data', 'Data', dataSection, 'tool']);
  return list;
}

/* The departments this member leads, without 'All'. */
const ownDepartments = () => managedDepartments().filter(name => name !== 'All');

/* Where Manage opens: a leader of one department on its page, everyone
   else on Manage home. It stays on the page picked after that. */
function currentPage(list) {
  let picked = list.find(([id]) => id === ui.manage);
  // Members of "All departments" is the department list: Manage home.
  if (picked && picked[0] === 'departments' && managedDepartment() === 'All') picked = null;
  if (picked) return picked;
  const straight = !isAdmin() && ownDepartments().length === 1;
  const first = list.find(([id]) => id === (straight ? 'services' : 'home')) || list[0];
  ui.manage = first[0];
  return first;
}

/* Where a page's back button goes: a department's own pages back to its
   duties, its duties and the tools back to Manage home. */
function backOf(page) {
  if (page[3] === 'department' && page[0] !== 'services' && managedDepartment() !== 'All' && ui.manageBack !== 'home') return 'services';
  return 'home';
}

const back = target => html`<button type="button" class="manage-back" data-act="manage-section" data-section="${target}" aria-label="Back">
  ${icon('chevron-left')}</button>`;

const departmentTitle = () => managedDepartment() === 'All' ? 'All departments' : managedDepartment();

/* The subpage bar is also the page heading. */
function pageHead(page) {
  const [id, title, module, kind] = page;
  const target = backOf(page);
  const profile = id === 'departments' && ui.departmentView?.department === managedDepartment();
  const up = profile ? html`<button type="button" class="manage-back" data-act="department-member-back"
    aria-label="Back to ${departmentTitle()} members">${icon('chevron-left')}</button>` : back(target);
  const small = id === 'services' || kind === 'tool' ? 'Manage' : departmentTitle();
  const big = id === 'services' ? departmentTitle() : title;
  const action = module.action ? module.action() : '';
  // data-subpage: on phones the app header steps aside for this bar.
  return html`<div class="manage-bar" data-subpage>
      ${up}
      <h1 class="manage-bar-title manage-page-title" data-vt="${id === 'services' ? 'department-' + managedDepartment() : ''}">${big || small}</h1>
      <span class="manage-bar-action">${action}</span>
    </div>`;
}

export function render({ attention } = {}) {
  if (!canManageAnyDepartment()) return empty('Your account does not manage a department.');
  const list = pages();
  const page = currentPage(list);
  if (page[0] === 'home') return html`<div class="manage-page" data-page="home">${home.render({ attention, tools: tools(list, attention) })}</div>`;
  return html`<div class="manage-page" data-page="${page[0]}">
    ${pageHead(page)}
    <div class="manage-section" data-section="${page[0]}">${page[2].render()}</div>
    ${page[0] === 'services' ? departmentRows(list, attention) : ''}
  </div>`;
}

/* The tools of the whole app, for Manage home's quiet list. */
function tools(list, attention = {}) {
  return list.filter(([id, , , kind]) => kind === 'tool' || (id === 'planning' && managedDepartments().includes('All')))
    .map(([id, title]) => ({ id, title, count: id === 'planning' ? attention.conflicts : 0 }));
}

/* Under a department's duties: its Members, Requests and Checks, as rows. */
function departmentRows(list, attention = {}) {
  const department = managedDepartment();
  const rows = list.filter(([id, , , kind]) => kind === 'department' && id !== 'services' && !(id === 'departments' && department === 'All'));
  if (!rows.length) return '';
  return home.toolList(rows.map(([id, title]) => ({ id, title, count: id === 'requests' ? attention.requests + (attention.swaps || 0) : id === 'planning' ? attention.conflicts : 0, from: 'services' })), department === 'All' ? 'All departments' : department);
}

export function mounted(view) {
  const current = pages().find(([id]) => id === ui.manage);
  if (current && current[2].mounted) current[2].mounted(view);
}

/* Move to a page. From Manage home, Checks looks at every department for an
   administrator. */
function showPage(id, { from = '' } = {}) {
  const page = pages().find(([name]) => name === id);
  if (!page) return false;
  if (from === 'home' && id === 'planning' && managedDepartments().includes('All') && managedDepartment() !== 'All' && !setManagedDepartment('All')) return false;
  ui.manage = page[0];
  ui.manageBack = from;
  if (page[0] !== 'services') { ui.manageReturn = null; ui.scheduleReturn = null; }
  ui.departmentView = null;
  ui.departmentMenu = '';
  if (page[2].opened) page[2].opened();
  redraw();
  window.scrollTo({ top: 0 });
  return true;
}

defineActions({
  'manage-section': el => { showPage(el.dataset.section, { from: el.dataset.from || '' }); }
});
