import { draftOnly } from '../../preview.js';
/* Manage home (board ManageHome): the title with "My departments / All"
   for administrators and "+ New service"; a featured card for the
   department that needs the leader most this week (empty duties, change
   requests, double duties), with a pager to the next; the departments as
   rows with a grey icon tile, members and services, and small status pills;
   and under them the app's tools as quiet rows, each opening its page. */
import { html, plural } from '../../html.js';
import { defineActions } from '../../actions.js';
import { data, ui, nameOf, feature } from '../../store.js';
import { render as redraw } from '../../render.js';
import { SERVICE_LABELS, DEFAULT_TIMES, departmentNamed } from '../../config/duties.js';
import { serviceId, byStart, isUpcoming } from '../../lib/services.js';
import { fillDuties } from '../../lib/fill.js';
import { todayISO, addDays } from '../../lib/dates.js';
import { doubleDuties, isMarkedOk } from '../../lib/conflicts.js';
import { managedDepartments, canCreateService, leadersOf, isAdmin } from '../../services/access.js';
import { departments as state, loadRoster } from '../../services/rosters.js';
import { planMonth, shownFor, setManagedDepartment } from './scope.js';
import { planContext, atService, notFilled } from './plan-cell.js';
import { worshipControl } from './service-details.js';
import { sheetLine } from './data.js';

/* ---- icons ---- */

/* A line icon for each department, drawn in a grey rounded tile. */
const ICONS = {
  'Worship': 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  'Usher Sisters': 'M7 20v-1.5a5 5 0 0 1 10 0V20M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  'Usher Brothers': 'M5 20v-1.5a5 5 0 0 1 8-4M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM16 14v6M13 17h6',
  'Lobby': 'M5 21h14M7 21V10l5-6 5 6v11M10 21v-5h4v5',
  'Translation': 'M4 5h8M8 3v2M5.5 9c1.4 2.6 3.6 4.4 6.5 5.5M10.5 5c-.9 4-3 7-6.5 9M13 21l4-9 4 9M14.4 18h5.2',
  'Media': 'M4 6h16v10H4zM9 20h6M12 16v4',
  'Parking Lot': 'M4 16v-3l2-5h12l2 5v3zM4 16v3h3v-3M17 16v3h3v-3M7.5 12.5h.01M16.5 12.5h.01',
  'Offering': 'M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-1.5-3.5-5.5-3-4.5 0M12 7c1.5-3.5 5.5-3 4.5 0',
  'Children\'s Teachers': 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5M8 7h8'
};
const TOOL_ICONS = {
  services: 'M8 3v3M16 3v3M4 8h16M5 5h14v15H5z',
  planning: 'M9 11l3 3 8-8M20 12v7a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h11',
  requests: 'M4 5h16v11H8l-4 4zM8 9h8M8 12h5',
  departments: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20v-1a6 6 0 0 1 12 0v1M16 4a3.5 3.5 0 0 1 0 7M18 14a5 5 0 0 1 3 5v1',
  leaders: 'M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z',
  features: 'M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4',
  data: 'M4 4h16v16H4zM4 10h16M4 15h16M10 4v16',
  feedback: 'M4 5h16v11H8l-4 4zM9 10h.01M12 10h.01M15 10h.01'
};
const FALLBACK_ICON = 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z';
const icon = (path, size = 18) => html`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${size > 20 ? 1.7 : 1.8}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
export const departmentIcon = (name, size) => icon(ICONS[name] || FALLBACK_ICON, size);
const chevron = html`<svg class="manage-row-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>`;

/* ---- what needs a leader ---- */

/* What needs a leader of a department in `services`: usual duties still
   empty, double duties and change requests waiting. */
function attentionOf(name, services, context) {
  const duties = (departmentNamed(name) || { duties: [] }).duties;
  const coming = services.filter(isUpcoming);
  let empty = 0, doubles = 0;
  coming.forEach(service => {
    duties.forEach(duty => { if (atService(service, duty) && notFilled(service, duty, context)) empty += 1; });
    doubles += doubleDuties(service).filter(item => !isMarkedOk(service, item) && item.duties.some(duty => duties.includes(duty))).length;
  });
  const ids = new Set(coming.map(serviceId));
  const asked = Object.values(context.asked).filter(request => duties.includes(request.duty) && ids.has(request.svcId));
  return { empty, doubles, asked, services: services.filter(shownFor(name)).length };
}

const needsYou = item => item.empty + item.doubles + item.asked.length;

function pills(item) {
  return html`${item.empty ? html`<span class="department-pill is-danger">${item.empty} empty</span>` : ''}
    ${item.asked.length ? html`<span class="department-pill is-warn">${plural(item.asked.length, 'request')}</span>` : ''}
    ${item.doubles ? html`<span class="department-pill is-warn">${plural(item.doubles, 'double', 'doubles')}</span>` : ''}`;
}

/* "2 empty duties and one change request from S. Leah." */
function featureText(item, when) {
  const parts = [];
  if (item.empty) parts.push(plural(item.empty, 'empty duty', 'empty duties'));
  if (item.asked.length) parts.push(item.asked.length === 1 ? 'one change request from ' + nameOf(item.asked[0].name) : item.asked.length + ' change requests');
  if (item.doubles) parts.push(plural(item.doubles, 'double duty', 'double duties'));
  if (!parts.length) return 'Every usual duty is filled ' + when + '.';
  const text = parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0];
  return text.charAt(0).toUpperCase() + text.slice(1) + ' ' + when + '.';
}

/* ---- the departments shown ---- */

/* An administrator picks "My departments" (the ones they lead) or All;
   anyone else sees the departments they lead. */
const leads = name => leadersOf(name).includes(ui.me);
const canSwitch = () => managedDepartments().includes('All');
function scope() {
  if (!canSwitch()) return 'mine';
  if (ui.manageScope === 'mine' || ui.manageScope === 'all') return ui.manageScope;
  return managedDepartments().some(leads) ? 'mine' : 'all';
}
function shownNames() {
  const names = managedDepartments().filter(name => name !== 'All');
  return canSwitch() && scope() === 'mine' ? names.filter(leads) : names;
}

const SORTS = [['attention', 'Needs attention first'], ['name', 'Name'], ['members', 'Most members']];
const sortOf = () => SORTS.find(([id]) => id === ui.manageSort) || SORTS[0];

/* ---- the featured card ---- */

/* Where the featured department's icon tiles sit, and how far they float. */
const SPOTS = [['8%', '20%'], ['30%', '9%'], ['58%', '16%'], ['18%', '58%'], ['44%', '52%'], ['72%', '55%']];

function featured(slides, when) {
  if (!slides.length) return '';
  const at = Math.min(Number(ui.manageFeature) || 0, slides.length - 1);
  return html`<section class="manage-feature" aria-roledescription="carousel" aria-label="Needs you ${when}" data-count="${slides.length}">
    <div class="manage-feature-art">
      <span class="manage-feature-glow" aria-hidden="true"></span>
      ${slides.map((item, i) => html`<button type="button" class="manage-tile${i === at ? ' is-active' : ''}" data-act="manage-feature" data-index="${i}" aria-label="${item.name}" aria-pressed="${i === at}"
        style="left: ${SPOTS[i][0]}; top: ${SPOTS[i][1]}; --ax: ${i % 2 ? 6 : -5}px; --ay: ${i % 3 ? 5 : -6}px; --dur: ${(6 + i * 0.7).toFixed(1)}s; --dur-y: ${((6 + i * 0.7) * 1.83).toFixed(1)}s; --lag: ${(-1.3 - i * 1.7).toFixed(1)}s; --enter: ${i * 90}ms">
        <span class="manage-tile-face">${departmentIcon(item.name, 28)}</span></button>`)}
    </div>
    <div class="manage-feature-copy">
      ${slides.map((item, i) => html`<div class="manage-feature-slide" data-index="${i}"${i === at ? '' : ' hidden'}>
        <span class="manage-feature-kicker">${needsYou(item) ? 'Needs you ' + when : 'All set ' + when}</span>
        <h2>${item.name}</h2>
        <p>${featureText(item, when)}</p>
        <div class="button-row">
          ${item.empty ? html`<button type="button" class="primary" data-act="department-plan" data-department="${item.name}" data-filter="empty">Fill gaps</button>`
            : item.asked.length ? html`<button type="button" class="primary" data-act="department-plan" data-department="${item.name}" data-filter="asked">Answer</button>`
              : html`<button type="button" class="primary" data-act="department-plan" data-department="${item.name}">Open</button>`}
          <button type="button" class="soft" data-act="department-plan" data-department="${item.name}">Details</button>
        </div>
      </div>`)}
      ${slides.length > 1 ? html`<div class="manage-pager">
        <button type="button" class="manage-pager-prev" data-act="manage-feature-step" data-step="-1" aria-label="Previous department">‹</button>
        <span class="manage-dots" aria-hidden="true">${slides.map((item, i) => html`<span class="manage-dot${i === at ? ' is-active' : ''}"></span>`)}</span>
        <button type="button" class="manage-pager-next" data-act="manage-feature-step" data-step="1" aria-label="Next department">›</button>
      </div>` : ''}
    </div>
  </section>`;
}

/* ---- the department rows ---- */

function departmentRows(items) {
  return html`<div class="department-list">${items.map((item, k) => {
    const department = departmentNamed(item.name);
    const loaded = state.rosters[item.name];
    const menu = ui.departmentMenu === item.name;
    const meta = [loaded ? plural(loaded.length, 'member') : '', plural(item.services, 'service') + ' this month'].filter(Boolean);
    return html`<div class="department-row" data-vt="department-${item.name}" style="--dept: ${department ? department.color : 'currentColor'}; --i: ${Math.min(k, 10)}">
      <button type="button" class="department-open" data-act="department-plan" data-department="${item.name}">
        <span class="department-tile">${departmentIcon(item.name)}</span>
        <span class="department-text"><span class="department-name">${item.name}</span><span class="department-meta">${meta.join(' · ')}</span></span>
        <span class="department-pills">${pills(item)}</span>
      </button>
      <button type="button" class="department-more" data-act="department-menu" data-department="${item.name}" aria-expanded="${menu}" aria-label="More for ${item.name}">···</button>
      ${menu ? html`<div class="department-menu" role="menu" aria-label="${item.name}">
        <button type="button" role="menuitem" data-act="department-plan" data-department="${item.name}">Duties</button>
        ${draftOnly ? '' : html`<button type="button" role="menuitem" data-act="department-page" data-department="${item.name}" data-page="departments">Members</button>
        <button type="button" role="menuitem" data-act="department-page" data-department="${item.name}" data-page="requests">Requests</button>`}
      </div>` : ''}
    </div>`;
  })}
  ${canSwitch() && scope() === 'all' ? html`<div class="department-row is-all" style="--i: ${Math.min(items.length, 10)}">
    <button type="button" class="department-open" data-act="department-plan" data-department="All">
      <span class="department-tile">${icon(FALLBACK_ICON)}</span>
      <span class="department-text"><span class="department-name">All departments</span><span class="department-meta">Every department's duties in one month</span></span>
    </button>
  </div>` : ''}</div>`;
}

/* ---- tools ---- */

const TOOL_LINES = {
  planning: 'Double duties, empty duties, who serves how much',
  requests: 'Waiting, answered and past requests',
  departments: 'The list, invites, duties and availability',
  leaders: 'Who leads each department, song editors',
  features: 'Turn parts of the app on or off',
  feedback: 'What members sent from the app'
};

function toolLine(item) {
  if (item.id === 'data') return feature('sheetSync') ? 'Google Sheet: ' + (sheetLine() || 'checked every 10 minutes.') : (isAdmin() ? 'Google Sheet, services of a year, backup' : 'Google Sheet');
  if (item.id === 'planning' && item.count) return plural(item.count, 'double duty', 'double duties') + ' to sort out';
  if (item.id === 'requests' && item.count) return plural(item.count, 'request waits', 'requests wait');
  return TOOL_LINES[item.id] || '';
}

/* Quiet rows, like Settings: a grey icon tile, the title and a line under
   it, and a chevron. Each opens its page. */
export function toolList(items, heading) {
  if (!items.length) return '';
  return html`<section class="manage-tools" aria-label="${heading}">
    <h2 class="manage-tools-title">${heading}</h2>
    <div class="manage-tools-list">${items.map(item => html`<button type="button" class="manage-tool" data-act="manage-section" data-section="${item.id}" data-from="${item.from || 'home'}">
      <span class="department-tile">${icon(TOOL_ICONS[item.id] || FALLBACK_ICON)}</span>
      <span class="department-text"><span class="department-name">${item.title}${item.count ? html` <span class="count">${item.count}</span>` : ''}</span>
        <span class="department-meta">${toolLine(item)}</span></span>
      ${chevron}
    </button>`)}</div>
  </section>`;
}

/* ---- a new service ---- */

function addForm() {
  if (!ui.plan.adding) return '';
  return html`<section class="card manage-add" aria-label="New service">
    <form class="inline-form add-service" data-act="service-add">
      <input type="date" name="date" value="${planMonth() + '-01'}" required aria-label="Date">
      <input type="time" name="time" value="${DEFAULT_TIMES.Morning}" required aria-label="Time">
      <select name="service" aria-label="Service">${SERVICE_LABELS.map(label => html`<option${label === 'Morning' ? ' selected' : ''}>${label}</option>`)}</select>
      <span class="plan-worship">${worshipControl('Sabbath Day', html`name="worship" aria-label="Worship" data-change="plan-worship"`)}</span>
      <div class="button-row"><button type="submit" class="primary">Add service</button>
        <button type="button" class="soft" data-act="manage-new-service">Cancel</button></div>
    </form>
  </section>`;
}

/* ---- the page ---- */

export function render({ tools = [] } = {}) {
  const names = shownNames();
  names.forEach(name => loadRoster(name));
  const month = planMonth();
  const inMonth = data.services.filter(service => service.date.startsWith(month)).sort(byStart);
  const context = planContext(inMonth, fillDuties(data.services, todayISO()));
  let items = names.map((name, order) => Object.assign({ name, order }, attentionOf(name, inMonth, context)));
  const [sort, sortLabel] = sortOf();
  const members = name => (state.rosters[name] || []).length;
  if (sort === 'name') items.sort((a, b) => a.name.localeCompare(b.name));
  else if (sort === 'members') items.sort((a, b) => members(b.name) - members(a.name) || a.order - b.order);
  else items.sort((a, b) => needsYou(b) - needsYou(a) || a.order - b.order);
  // The featured card: what needs the leader in the next 7 days, else this month.
  const today = todayISO(), weekEnd = addDays(today, 7);
  const soon = data.services.filter(service => service.date >= today && service.date <= weekEnd).sort(byStart);
  const soonContext = planContext(soon, fillDuties(data.services, today));
  const week = names.map((name, order) => Object.assign({ name, order }, attentionOf(name, soon, soonContext))).sort((a, b) => needsYou(b) - needsYou(a) || a.order - b.order);
  const weekly = week.some(needsYou);
  const slides = (weekly ? week : [...items].sort((a, b) => needsYou(b) - needsYou(a) || a.order - b.order)).slice(0, 6);
  const switcher = canSwitch() ? html`<div class="manage-switch" role="group" aria-label="Departments shown">
      ${[['mine', 'My departments'], ['all', 'All']].map(([id, label]) => html`<button type="button" data-act="manage-scope" data-scope="${id}" aria-pressed="${scope() === id}">${label}</button>`)}
    </div>` : '';
  const adding = !draftOnly && canCreateService();
  return html`
    <header class="manage-home-head">
      <h1 class="manage-title">Manage</h1>
      ${adding ? html`<button type="button" class="primary manage-new" data-act="manage-new-service" aria-expanded="${!!ui.plan.adding}">+ New service</button>` : ''}
      ${switcher}
    </header>
    ${adding ? addForm() : ''}
    ${featured(slides, weekly ? 'this week' : 'this month')}
    <div class="department-list-head">
      <h2 class="section-heading">Departments</h2>
      <label class="department-sort"><span class="sr-only">Sort departments</span>
        <select data-change="department-sort">${SORTS.map(([id, label]) => html`<option value="${id}"${id === sort ? ' selected' : ''}>${label}</option>`)}</select>
        <span aria-hidden="true">${sortLabel} <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></span></label>
    </div>
    ${items.length ? departmentRows(items) : html`<p class="hint manage-none">You do not lead a department. Choose All to see every department.</p>`}
    ${toolList(tools, 'Tools')}`;
}

/* The featured card moves on by itself every 6 seconds (not under Reduce
   Motion, and not while the pointer or focus is on it), without drawing
   the screen again. */
let featureTimer = 0;

function showFeature(root, index) {
  const count = Number(root.dataset.count) || 1;
  const at = ((index % count) + count) % count;
  ui.manageFeature = at;
  root.querySelectorAll('.manage-feature-slide').forEach(slide => { slide.hidden = Number(slide.dataset.index) !== at; });
  root.querySelectorAll('.manage-tile').forEach((tile, i) => { tile.classList.toggle('is-active', i === at); tile.setAttribute('aria-pressed', String(i === at)); });
  root.querySelectorAll('.manage-dot').forEach((dot, i) => {
    dot.classList.remove('is-active');
    // Restart the filling bar on the dot that is active now.
    if (i === at) { void dot.offsetWidth; dot.classList.add('is-active'); }
  });
}

export function mounted(view) {
  const root = view.querySelector('.manage-feature');
  if (!root || featureTimer || Number(root.dataset.count) < 2) return;
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  featureTimer = setInterval(() => {
    const live = document.querySelector('#view .manage-feature');
    if (!live) { clearInterval(featureTimer); featureTimer = 0; return; }
    if (live.matches(':hover, :focus-within') || document.hidden) return;
    showFeature(live, (Number(ui.manageFeature) || 0) + 1);
  }, 6000);
}

/* ---- actions ---- */

/* Open a department's page: its duties (with a filter, from the featured
   card), Members or Requests. */
function openDepartment(el, page) {
  if (!setManagedDepartment(el.dataset.department)) return;
  ui.departmentMenu = '';
  ui.departmentView = null;
  ui.manage = page;
  ui.manageBack = '';
  if (page === 'services') {
    ui.plan.filter = el.dataset.filter || 'all';
    ui.plan.query = '';
    ui.plan.row = '';
    ui.plan.open = '';
  }
  redraw();
  window.scrollTo({ top: 0 });
}
const mayOpen = el => managedDepartments().includes(el.dataset.department);

defineActions({
  'department-plan': { allowed: mayOpen, run: el => openDepartment(el, 'services') },
  'department-page': { allowed: mayOpen, run: el => openDepartment(el, el.dataset.page === 'requests' ? 'requests' : 'departments') },
  'department-menu': el => { ui.departmentMenu = ui.departmentMenu === el.dataset.department ? '' : el.dataset.department; redraw(); },
  'department-sort': el => { ui.manageSort = el.value; redraw(); },
  'manage-scope': el => { ui.manageScope = el.dataset.scope; ui.manageFeature = 0; redraw(); },
  'manage-new-service': { allowed: () => canCreateService(), run: () => { ui.plan.adding = !ui.plan.adding; redraw(); } },
  'manage-feature': el => { const root = el.closest('.manage-feature'); if (root) showFeature(root, Number(el.dataset.index)); },
  'manage-feature-step': el => { const root = el.closest('.manage-feature'); if (root) showFeature(root, (Number(ui.manageFeature) || 0) + Number(el.dataset.step)); }
});

