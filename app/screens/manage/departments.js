/* Manage, Departments. A leader sees their department's roster: add members
   by name or with an invite link, and open a member to set the duties they
   can take, whether they can be scheduled and when they are available, to
   make them inactive or active again, or to reset their PIN. */
import { html, plural } from '../../html.js';
import { defineActions } from '../../actions.js';
import { data, ui, nameOf } from '../../store.js';
import { render as redraw } from '../../render.js';
import { notice, banner } from '../../ui/banners.js';
import { empty } from '../../ui/components.js';
import { DUTY_DEFAULTS, departmentNamed, departmentOf, dutyName, dutyDefault } from '../../config/duties.js';
import { normalizeAvailability, takesDuty, timeLabel, dutiesFor, WEEKLY_TIMES, SPECIAL_TIMES } from '../../lib/availability.js';
import { longDate, todayISO, shortDate, shortStamp } from '../../lib/dates.js';
import { managedDepartments, canManageDepartment, canResetPin, leadersOf, isAdmin, isPrivileged } from '../../services/access.js';
import { departments as state, roster, rosterLoaded, loadRoster, draftOf, hasDraft, editDraft, editAvailability, dropDraft } from '../../services/rosters.js';
import { saveProfile, profileSaving, setStatus, searchMembers, addMember, createDepartmentMember, addByName, missingMembers, servedDuties, resetPin, createInvite, cancelInvite, activeInvites, inviteLink, saveDutyDefault, saveManualOnly } from '../../services/departments.js';
import { manualOnlyIn } from '../../lib/manual-only.js';
import { serviceId, byStart, isUpcoming } from '../../lib/services.js';
import { fillDuties } from '../../lib/fill.js';
import { doubleDuties, isMarkedOk } from '../../lib/conflicts.js';
import { managedDepartment, setManagedDepartment, planMonth, shownFor } from './scope.js';
import { planContext, atService, notFilled } from './plan-cell.js';
import { opened as planOpened } from './services.js';
import { opened as requestsOpened } from './requests.js';

const dutiesOf = department => (departmentNamed(department) || { duties: [] }).duties;

/* ---- all departments (Manage home) ---- */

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
const FALLBACK_ICON = 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z';
const departmentIcon = (name, size = 18) => html`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${size > 20 ? 1.7 : 1.8}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[name] || FALLBACK_ICON}"/></svg>`;

/* What needs a leader of a department in the month the planner shows: usual
   duties still empty, double duties, change requests waiting, and how many
   services it has. */
function attentionOf(name, services, context) {
  const duties = (departmentNamed(name) || { duties: [] }).duties;
  const coming = services.filter(isUpcoming);
  let empty = 0, doubles = 0;
  coming.forEach(service => {
    duties.forEach(duty => { if (atService(service, duty) && notFilled(service, duty, context)) empty += 1; });
    doubles += doubleDuties(service).filter(item => !isMarkedOk(service, item) && item.duties.some(duty => duties.includes(duty))).length;
  });
  const asked = Object.values(context.asked).filter(request => duties.includes(request.duty) && services.some(service => serviceId(service) === request.svcId));
  return { empty, doubles, asked, services: services.filter(shownFor(name)).length };
}

const needsYou = item => item.empty + item.doubles + item.asked.length;

function pills(item) {
  return html`${item.empty ? html`<span class="department-pill is-danger">${item.empty} empty</span>` : ''}
    ${item.doubles ? html`<span class="department-pill is-warn">${item.doubles} double</span>` : ''}
    ${item.asked.length ? html`<span class="department-pill is-warn">${item.asked.length} asked off</span>` : ''}`;
}

/* "2 empty duties and one change request from S. Leah this month." */
function featureText(item) {
  const parts = [];
  if (item.empty) parts.push(plural(item.empty, 'empty duty', 'empty duties'));
  if (item.asked.length) parts.push(item.asked.length === 1 ? 'one change request from ' + nameOf(item.asked[0].name) : item.asked.length + ' change requests');
  if (item.doubles) parts.push(plural(item.doubles, 'double duty', 'double duties'));
  if (!parts.length) return 'Every usual duty is filled this month.';
  const text = parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0];
  return text.charAt(0).toUpperCase() + text.slice(1) + ' this month.';
}

const SORTS = [['attention', 'Needs attention first'], ['name', 'Name'], ['members', 'Most members']];
const sortOf = () => SORTS.find(([id]) => id === ui.manageSort) || SORTS[0];

/* Where the featured department's icon tiles sit, and how far they float. */
const SPOTS = [['8%', '20%'], ['30%', '9%'], ['58%', '16%'], ['18%', '58%'], ['44%', '52%'], ['72%', '55%']];

/* On a computer: the departments that need the leader this week, one at a
   time, beside their icon tiles floating; a pager moves between them. */
function featured(items) {
  const slides = items.slice(0, 6);
  if (!slides.length) return '';
  const at = Math.min(Number(ui.manageFeature) || 0, slides.length - 1);
  return html`<section class="manage-feature" aria-roledescription="carousel" aria-label="Needs you this week" data-count="${slides.length}">
    <div class="manage-feature-art">
      <span class="manage-feature-glow" aria-hidden="true"></span>
      ${slides.map((item, i) => html`<button type="button" class="manage-tile${i === at ? ' is-active' : ''}" data-act="manage-feature" data-index="${i}" aria-label="${item.name}" aria-pressed="${i === at}"
        style="left: ${SPOTS[i][0]}; top: ${SPOTS[i][1]}; --ax: ${i % 2 ? 6 : -5}px; --ay: ${i % 3 ? 5 : -6}px; --dur: ${(6 + i * 0.7).toFixed(1)}s; --dur-y: ${((6 + i * 0.7) * 1.83).toFixed(1)}s; --lag: ${(-1.3 - i * 1.7).toFixed(1)}s; --enter: ${i * 90}ms">
        <span class="manage-tile-face">${departmentIcon(item.name, 28)}</span></button>`)}
    </div>
    <div class="manage-feature-copy">
      ${slides.map((item, i) => html`<div class="manage-feature-slide" data-index="${i}"${i === at ? '' : ' hidden'}>
        <span class="manage-feature-kicker">${needsYou(item) ? 'Needs you this week' : 'All set this month'}</span>
        <h2>${item.name}</h2>
        <p>${featureText(item)}</p>
        <div class="button-row">
          ${item.empty ? html`<button type="button" class="primary" data-act="department-plan" data-department="${item.name}">Fill gaps</button>`
            : item.asked.length ? html`<button type="button" class="primary" data-act="department-requests" data-department="${item.name}">Answer requests</button>`
              : html`<button type="button" class="primary" data-act="department-plan" data-department="${item.name}">Open month plan</button>`}
          <button type="button" class="soft" data-act="department-details" data-department="${item.name}">Details</button>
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

function departmentList() {
  const month = planMonth();
  const services = data.services.filter(service => service.date.startsWith(month)).sort(byStart);
  const context = planContext(services, fillDuties(data.services, todayISO()));
  const names = managedDepartments().filter(name => name !== 'All');
  let items = names.map((name, order) => Object.assign({ name, order }, attentionOf(name, services, context)));
  const [sort, sortLabel] = sortOf();
  const members = name => (state.rosters[name] || []).length;
  if (sort === 'name') items.sort((a, b) => a.name.localeCompare(b.name));
  else if (sort === 'members') items.sort((a, b) => members(b.name) - members(a.name) || a.order - b.order);
  else items.sort((a, b) => (needsYou(b) ? 1 : 0) - (needsYou(a) ? 1 : 0) || a.order - b.order);
  // The featured card: departments that need the leader first, then the rest.
  const attention = items.filter(needsYou);
  return html`${featured([...attention, ...items.filter(item => !needsYou(item))])}
    <div class="department-list-head">
      <h2 class="section-heading">Departments</h2>
      <label class="department-sort"><span class="sr-only">Sort departments</span>
        <select data-change="department-sort">${SORTS.map(([id, label]) => html`<option value="${id}"${id === sort ? ' selected' : ''}>${label}</option>`)}</select>
        <span aria-hidden="true">${sortLabel} ⌄</span></label>
    </div>
    <div class="department-list">${items.map((item, k) => {
      const department = departmentNamed(item.name);
      const loaded = state.rosters[item.name];
      const leaders = leadersOf(item.name);
      const menu = ui.departmentMenu === item.name;
      const meta = [loaded ? plural(loaded.length, 'member') : '', plural(item.services, 'service') + ' this month', leaders.length ? 'Led by ' + leaders.map(nameOf).join(', ') : 'No leader set'].filter(Boolean);
      return html`<div class="department-row" style="--dept: ${department ? department.color : 'currentColor'}; --i: ${Math.min(k, 10)}">
        <button type="button" class="department-open" data-act="department-open" data-department="${item.name}">
          <span class="department-tile">${departmentIcon(item.name)}</span>
          <span class="department-text"><span class="department-name">${item.name}</span><span class="department-meta">${meta.join(' · ')}</span></span>
          <span class="department-pills">${pills(item)}</span>
        </button>
        <button type="button" class="department-more" data-act="department-menu" data-department="${item.name}" aria-expanded="${menu}" aria-label="More for ${item.name}">···</button>
        ${menu ? html`<div class="department-menu" role="menu" aria-label="${item.name}">
          <button type="button" role="menuitem" data-act="department-plan" data-department="${item.name}">Month plan</button>
          <button type="button" role="menuitem" data-act="department-requests" data-department="${item.name}">Requests</button>
          <button type="button" role="menuitem" data-act="department-details" data-department="${item.name}">Members</button>
        </div>` : ''}
      </div>`;
    })}</div>`;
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

/* ---- one department ---- */

/* What Add gives someone: "any Usher Sisters duty", or the duties named. */
function addsWith(department, duties) {
  if (!duties.length) return 'no duties yet';
  return duties.length === dutiesOf(department).length ? 'any ' + department + ' duty' : duties.map(dutyName).join(', ');
}

function searchPanel(department) {
  const search = state.search && state.search.department === department ? state.search : null;
  const pages = search ? Math.max(1, Math.ceil(search.total / 10)) : 1;
  let results = '';
  if (search && search.busy) results = html`<p class="hint">Searching…</p>`;
  else if (search && search.error) results = html`<p class="form-error">${search.error}</p>`;
  else if (search && search.done && !search.members.length) results = html`<p class="hint">No member has that name.</p>`;
  else if (search) {
    results = html`<div class="list">${search.members.map(member => {
      const already = roster(department).some(profile => profile.memberUid === member.memberUid);
      return html`<div class="list-row"><span>${nameOf(member.memberName)}</span>${already
        ? html`<span class="hint">Already in ${department}</span>`
        : html`<button type="button" class="ghost small" data-act="department-add" data-department="${department}" data-uid="${member.memberUid}"
            data-name="${member.memberName}"${search.adding ? ' disabled' : ''}>Add</button>`}</div>`;
    })}</div>
    ${pages > 1 ? html`<div class="pager">
      <button type="button" class="ghost small" data-act="department-search-page" data-page="${search.page - 1}"${search.page <= 1 ? ' disabled' : ''}>Previous</button>
      <span class="hint">Page ${search.page} of ${pages}</span>
      <button type="button" class="ghost small" data-act="department-search-page" data-page="${search.page + 1}"${search.page >= pages ? ' disabled' : ''}>Next</button>
    </div>` : ''}`;
  }
  return html`<section class="card">
    <h3 class="card-subtitle">Add a member</h3>
    <p class="hint">${department === 'Worship' ? 'Then choose the Worship duties they can take.' : 'They can take any ' + department + ' duty; change that in their profile.'}</p>
    <form class="inline-form" data-act="department-search" data-department="${department}">
      <input type="search" name="query" minlength="2" maxlength="80" placeholder="Name, 2 letters or more" aria-label="Member name" value="${search ? search.query : ''}" required>
      <button type="submit" class="primary"${search && (search.busy || search.adding) ? ' disabled' : ''}>Search</button>
    </form>
    ${results}
    ${search?.canCreate ? html`<button type="button" class="ghost" data-act="department-create-member"
      data-department="${department}"${search.adding ? ' disabled' : ''}>${search.adding ? 'Adding…' : 'Create member: ' + search.query}</button>` : ''}
    <h3 class="card-subtitle">Invite link</h3>
    <p class="hint">Send a link instead. Whoever opens it and signs in joins ${department}. A link works for 7 days and only once. Then choose the duties they can take in their profile.</p>
    ${activeInvites(department).map(invite => html`<div class="invite">
      <input type="text" readonly value="${inviteLink(invite.token)}" aria-label="Invite link" data-no-swipe>
      <div class="button-row">
        <button type="button" class="ghost small" data-act="invite-copy" data-token="${invite.token}">Copy</button>
        ${navigator.share ? html`<button type="button" class="ghost small" data-act="invite-share" data-token="${invite.token}" data-department="${department}">Share</button>` : ''}
        <button type="button" class="link danger" data-act="invite-cancel" data-token="${invite.token}" data-department="${department}">Cancel link</button>
      </div>
      <p class="hint small">Works until ${shortDate(new Date(invite.expiresAt).toLocaleDateString('en-CA'))}.</p>
    </div>`)}
    <button type="button" class="ghost" data-act="invite-create" data-department="${department}">Make an invite link</button>
  </section>`;
}

/* The default member of each of this department's duties that has one
   (Worship: Opening Prayer). Fill always gives the duty to them. */
function defaultsPanel(department, canEdit) {
  const duties = Object.keys(DUTY_DEFAULTS).filter(duty => (departmentOf(duty) || {}).name === department);
  return duties.map(duty => {
    const current = dutyDefault(data.settings, duty);
    const takers = roster(department).filter(profile => takesDuty(profile, duty));
    const listed = !current || takers.some(profile => profile.memberName === current);
    const busy = state.busy['default::' + duty];
    return html`<section class="card duty-default">
      <label class="field"><span>Default for ${dutyName(duty)}</span>
        <select data-change="duty-default" data-duty="${duty}"${canEdit && !busy ? '' : ' disabled'}>
          <option value=""${current ? '' : ' selected'}>No default</option>
          ${listed ? '' : html`<option value="${current}" selected>${nameOf(current)}</option>`}
          ${takers.map(profile => html`<option value="${profile.memberName}"${profile.memberName === current ? ' selected' : ''}>${nameOf(profile.memberName)}</option>`)}
        </select></label>
      <p class="hint">Fill always gives ${dutyName(duty)} to the default, and new services start with them on it. When someone else gives it, choose them by hand in the month plan.</p>
      ${listed ? '' : html`<p class="card-note is-warning">${nameOf(current)} does not take ${dutyName(duty)} in ${department}, so Fill leaves it empty. Add it to their duties, or choose another default.</p>`}
    </section>`;
  });
}

/* People serving in this department who are not on its list yet. */
function missingPanel(department) {
  const missing = missingMembers(department, todayISO());
  if (!missing.length) return '';
  return html`<section class="card missing-members">
    <div class="card-title-row"><h3 class="card-subtitle">Not on the list yet <span class="count">${missing.length}</span></h3>
      <button type="button" class="primary small" data-act="department-add-missing" data-department="${department}"${state.addingAll ? ' disabled' : ''}>${state.addingAll ? 'Adding…' : 'Add all'}</button></div>
    <p class="hint">They serve in ${department} duties or were on its old list, but are not members here, so the planner cannot offer them. Add puts them on the list with the duties shown${department === 'Worship' ? ' (the Worship duties they have served)' : ''}; someone who has not served in the last 5 weeks is added as inactive.</p>
    <div class="list">${missing.map(item => html`<div class="list-row">
      <span><strong>${nameOf(item.name)}</strong> <span class="hint">${addsWith(department, item.duties)}${item.status === 'inactive' ? ' · added as inactive' : ''}</span></span>
      <button type="button" class="ghost small" data-act="department-add-name" data-department="${department}" data-name="${item.name}"${state.addingAll ? ' disabled' : ''}>Add</button></div>`)}</div>
  </section>`;
}

/* Why an active member cannot be scheduled yet, or ''. */
function notReady(profile) {
  if (profile.status !== 'active') return '';
  if (!profile.eligibleDuties.length) return 'No duties chosen';
  return profile.schedulable ? '' : 'Not set to be scheduled';
}

const isNew = profile => Number(profile.createdAt) > Date.now() - 14 * 864e5;

function memberRow(department, profile) {
  const waiting = notReady(profile);
  const summary = waiting || ('Can be scheduled · ' + plural(profile.eligibleDuties.length, 'duty', 'duties'));
  return html`<button type="button" class="member-row${profile.status === 'inactive' ? ' is-inactive' : ''}" data-act="department-member" data-uid="${profile.memberUid}">
    <span class="member-open">
      <span class="member-name">${nameOf(profile.memberName)}</span>
      <span class="member-tags">${leadersOf(department).includes(profile.memberName) ? html`<span class="tag">Leader</span>` : ''}
        ${waiting ? html`<span class="tag is-warning">Not ready</span>` : ''}
        ${isNew(profile) ? html`<span class="tag">New</span>` : ''}
        ${hasDraft(department, profile.memberUid) ? html`<span class="tag is-warning">Unsaved changes</span>` : ''}</span>
      <span class="hint">${summary}</span>
    </span>
    <span class="member-go" aria-hidden="true">›</span>
  </button>`;
}

function departmentRoster(department) {
  loadRoster(department);
  const canEdit = canManageDepartment(department);
  // Only administrators have the list of every department to go back to.
  const back = managedDepartments().includes('All') ? html`<button type="button" class="ghost small department-back" data-act="department-list">‹ All departments</button>` : '';
  if (!rosterLoaded(department)) {
    return state.errors[department]
      ? html`${back}<section class="card"><p class="form-error">${state.errors[department]}</p>
        <button type="button" class="primary" data-act="department-retry" data-department="${department}">Try again</button></section>`
      : html`${back}${empty('Loading the ' + department + ' roster…')}`;
  }
  const people = roster(department);
  // Members who still need setting up come first.
  const active = people.filter(profile => profile.status === 'active').sort((a, b) => !notReady(a) - !notReady(b));
  const archived = people.filter(profile => profile.status !== 'active');
  return html`${back}
    <p class="hint department-leaders"><strong>Leaders:</strong> ${leadersOf(department).map(nameOf).join(', ') || 'none set'}</p>
    ${defaultsPanel(department, canEdit)}
    ${canEdit ? missingPanel(department) : ''}
    ${canEdit ? searchPanel(department) : ''}
    <h3 class="section-heading">Members <span class="count">${active.length}</span></h3>
    ${active.length ? html`<div class="list roster">${active.map(profile => memberRow(department, profile))}</div>` : empty('No members yet.')}
    ${archived.length ? html`<h3 class="section-heading">Inactive <span class="count">${archived.length}</span></h3>
      <div class="list roster">${archived.map(profile => memberRow(department, profile))}</div>` : ''}`;
}

/* ---- one member ---- */

/* Who changed a profile last, in plain words: a leader's name, or what the
   app did by itself. */
const SYSTEM_CHANGES = [[/^Added from the schedule$|^system:/, 'added from the schedule'], [/^Name fixed$/, 'name fixed by an administrator'], [/^Merged /, 'two names joined into one']];

function lastChange(profile) {
  const when = Number(profile.updatedAt);
  if (!when) return '';
  const by = String(profile.updatedBy || '');
  const system = SYSTEM_CHANGES.find(([pattern]) => pattern.test(by));
  const who = !system && by && !/^member:|^[A-Za-z0-9_-]{20,}$/.test(by) ? nameOf(by) : '';
  return html`<p class="hint small">Last changed${who ? ' by ' + who : ''} on ${shortStamp(when, { year: true })}${system ? ' (' + system[1] + ')' : ''}.</p>`;
}

function pastDuties(profile) {
  const seed = profile.historySeed || profile.provenance;
  const entries = seed && Array.isArray(seed.evidence) ? seed.evidence : (Array.isArray(profile.history) ? profile.history : []);
  if (!entries.length) return '';
  return html`<section class="card">
    <h3 class="card-subtitle">Duties served before</h3>
    <p class="hint">From the schedule history. Use it to pick the duties above.</p>
    <ul class="plain-list">${entries.map(entry => html`<li><strong>${entry.duty ? dutyName(entry.duty) : entry.role || 'Duty'}</strong>
      ${[entry.service, entry.date && /^\d{4}-\d{2}-\d{2}$/.test(entry.date) ? longDate(entry.date) : entry.date].filter(Boolean).join(' · ')}</li>`)}</ul>
  </section>`;
}

function weekRow(key, availability, disabled, covers) {
  const on = availability.recurring[key] !== 'unavailable';
  return html`<label class="availability-row"><span>${timeLabel(key)}${covers ? html`<small class="profile-covers">${covers}</small>` : ''}</span><select data-change="profile-week" data-key="${key}"${disabled}>
    <option value="available"${on ? ' selected' : ''}>Available</option><option value="unavailable"${on ? '' : ' selected'}>Not available</option></select></label>`;
}

function memberProfile(department, uid) {
  const profile = draftOf(department, uid);
  if (!profile) return departmentRoster(department);
  const canEdit = canManageDepartment(department);
  const availability = normalizeAvailability(profile.availability);
  const dates = Object.keys(availability.exceptions).sort().filter(date => date >= todayISO());
  const disabled = canEdit ? '' : ' disabled';
  const changed = hasDraft(department, uid);
  const saving = profileSaving(department, uid);
  const inactive = profile.status !== 'active';
  const waiting = notReady(profile);
  // Only administrators reset the PIN of a leader, an administrator or a song
  // editor, or of someone inactive here (the server counts active members only).
  const reset = canResetPin(profile.memberName, department) && (isAdmin() || (!inactive && !isPrivileged(profile.memberName)));
  return html`<button type="button" class="link" data-act="department-member-back">Back to ${department}</button>
    <h2 class="screen-title">${nameOf(profile.memberName)} <span class="status profile-status${inactive ? ' is-inactive' : ''}">${inactive ? 'Inactive' : 'Active'}</span></h2>
    ${lastChange(profile)}
    ${canEdit || reset ? html`<div class="button-row profile-actions">
      ${canEdit ? html`<button type="button" class="ghost small" data-act="department-status" data-status="${inactive ? 'active' : 'inactive'}"${saving ? ' disabled' : ''}>${inactive ? 'Make active' : 'Make inactive'}</button>` : ''}
      ${reset ? html`<button type="button" class="ghost small" data-act="department-reset-pin" data-name="${profile.memberName}">Reset PIN</button>` : ''}
    </div>` : ''}
    ${waiting ? html`<p class="card-note is-warning">${nameOf(profile.memberName)} cannot be scheduled yet: ${waiting === 'No duties chosen' ? 'choose the duties they can take' : 'turn on Can be scheduled'}, then save.</p>` : ''}
    <section class="card">
      <h3 class="card-subtitle">Duties they can take</h3>
      <div class="check-grid">${dutiesOf(department).map(duty => html`<label class="check"><input type="checkbox" data-change="profile-duty" data-duty="${duty}"
        ${profile.eligibleDuties.some(item => item.toLowerCase() === duty.toLowerCase()) ? ' checked' : ''}${disabled}> ${dutyName(duty)}</label>`)}</div>
      <label class="switch-row"><span><strong>Can be scheduled</strong><small>Show them as a choice when filling duties.</small></span>
        <input type="checkbox" role="switch" data-change="profile-schedulable"${profile.schedulable ? ' checked' : ''}${disabled}></label>
      <label class="switch-row"><span><strong>Manual only</strong><small>Fill never picks them and suggestions list them last. You can still give them a duty by hand.</small></span>
        <input type="checkbox" role="switch" data-change="profile-manual-only"${manualOnlyIn(department).includes(profile.memberName) ? ' checked' : ''}${canEdit && !state.busy['manual::' + department + '::' + profile.memberName] ? '' : ' disabled'}></label>
    </section>
    <section class="card">
      <h3 class="card-subtitle">Every week</h3>
      <p class="hint">Not available keeps them off every service at that time.</p>
      <div class="availability-grid">${WEEKLY_TIMES.map(([key, covers]) => weekRow(key, availability, disabled, covers))}</div>
      <h3 class="card-subtitle">Feast days and special services</h3>
      <div class="availability-grid">${SPECIAL_TIMES.map(key => weekRow(key, availability, disabled, ''))}</div>
      <h3 class="card-subtitle">Days that are different</h3>
      ${dates.length ? html`<div class="exceptions">${dates.map(date => Object.entries(availability.exceptions[date]).map(([key, status]) => html`
        <div class="exception"><span><strong>${longDate(date)}</strong> ${timeLabel(key)}</span>
          <span class="exception-status is-${status}">${status === 'available' ? 'Available' : 'Not available'}</span>
          ${canEdit ? html`<button type="button" class="link danger" data-act="profile-day-remove" data-date="${date}" data-key="${key}">Remove</button>` : ''}</div>`))}</div>`
        : html`<p class="hint">No days added.</p>`}
      ${canEdit ? html`<form class="inline-form exception-form" data-act="profile-day-add">
        <input type="date" name="date" min="${todayISO()}" required aria-label="Date">
        <select name="key" aria-label="Service time"><option value="*">All day</option>${WEEKLY_TIMES.map(([key]) => key).concat(SPECIAL_TIMES).map(key => html`<option value="${key}">${timeLabel(key)}</option>`)}</select>
        <select name="status" aria-label="Available or not"><option value="unavailable">Not available</option><option value="available">Available</option></select>
        <button type="submit" class="ghost">Add day</button></form>` : ''}
    </section>
    ${pastDuties(profile)}
    ${canEdit && changed ? html`<div class="button-row sticky-actions profile-save" role="status">
      <span>Unsaved changes to ${nameOf(profile.memberName)}</span>
      <button type="button" class="primary" data-act="profile-save"${saving ? ' disabled' : ''}>${saving ? 'Saving…' : 'Save changes'}</button>
      <button type="button" class="ghost" data-act="profile-discard"${saving ? ' disabled' : ''}>Discard</button>
    </div>` : ''}`;
}

export function render() {
  const department = managedDepartment();
  if (department === 'All') return departmentList();
  if (ui.departmentView && ui.departmentView.department === department) return memberProfile(department, ui.departmentView.uid);
  return departmentRoster(department);
}

/* ---- actions ---- */

const current = () => ({ department: managedDepartment(), uid: ui.departmentView && ui.departmentView.uid });
const editing = () => canManageDepartment(managedDepartment());

async function copy(text, done) {
  try { await navigator.clipboard.writeText(text); notice(done); }
  catch (_error) { banner('Copy this link: ' + text); }
}

const openProfile = (department, uid) => { ui.departmentView = { department, uid }; redraw(); window.scrollTo({ top: 0 }); };

/* Move to another section for a department, from its row or the featured card. */
function openFor(section, opened) {
  return {
    allowed: el => managedDepartments().includes(el.dataset.department),
    run: el => {
      if (!setManagedDepartment(el.dataset.department)) return;
      ui.departmentMenu = '';
      ui.manage = section;
      opened();
      redraw();
      window.scrollTo({ top: 0 });
    }
  };
}

defineActions({
  'department-plan': openFor('services', planOpened),
  'department-requests': openFor('requests', requestsOpened),
  'department-menu': el => { ui.departmentMenu = ui.departmentMenu === el.dataset.department ? '' : el.dataset.department; redraw(); },
  'department-sort': el => { ui.manageSort = el.value; redraw(); },
  'manage-feature': el => { const root = el.closest('.manage-feature'); if (root) showFeature(root, Number(el.dataset.index)); },
  'manage-feature-step': el => { const root = el.closest('.manage-feature'); if (root) showFeature(root, (Number(ui.manageFeature) || 0) + Number(el.dataset.step)); },
  'department-open': {
    allowed: el => managedDepartments().includes(el.dataset.department),
    run: el => { if (setManagedDepartment(el.dataset.department)) { ui.departmentMenu = ''; redraw(); } }
  },
  // The same, from the featured card and a row's menu.
  'department-details': {
    allowed: el => managedDepartments().includes(el.dataset.department),
    run: el => { if (setManagedDepartment(el.dataset.department)) { ui.departmentMenu = ''; redraw(); window.scrollTo({ top: 0 }); } }
  },
  'department-list': {
    allowed: () => managedDepartments().includes('All'),
    run: () => { if (setManagedDepartment('All')) redraw(); }
  },
  'department-retry': el => { loadRoster(el.dataset.department, true); },
  'duty-default': {
    allowed: el => canManageDepartment((departmentOf(el.dataset.duty) || {}).name),
    run: el => saveDutyDefault(el.dataset.duty, el.value)
  },
  'department-member': el => openProfile(managedDepartment(), el.dataset.uid),
  // Unsaved changes stay; the roster marks the member until they are saved or discarded.
  'department-member-back': () => { ui.departmentView = null; redraw(); },
  'department-search': {
    allowed: editing,
    run: form => {
      const query = String(new FormData(form).get('query') || '').trim();
      if (query.length < 2) { notice('Type at least two letters of the name.', true); return; }
      searchMembers(form.dataset.department, query, 1);
    }
  },
  'department-search-page': { allowed: editing, run: el => searchMembers(state.search.department, state.search.query, Number(el.dataset.page)) },
  'department-create-member': {
    allowed: el => editing() && el.dataset.department === managedDepartment(),
    run: async el => {
      const search = state.search;
      const department = el.dataset.department;
      if (search?.department !== department || !search.canCreate || search.adding) return;
      if (!confirm('Create a member named ' + search.query + ' and add them to ' + department + '?')) return;
      const profile = await createDepartmentMember(search);
      if (profile && managedDepartment() === department) openProfile(department, profile.memberUid);
    }
  },
  'department-add': {
    allowed: editing,
    run: async el => {
      const department = el.dataset.department;
      const member = { memberUid: el.dataset.uid, memberName: el.dataset.name };
      const added = await addMember(department, member, { eligibleDuties: dutiesFor(department, servedDuties(department, member.memberName)) });
      // Their profile opens, so the leader checks what they can take.
      if (added && managedDepartment() === department) openProfile(department, added.memberUid);
    }
  },
  'department-add-name': {
    allowed: editing,
    run: el => {
      const item = missingMembers(el.dataset.department, todayISO()).find(entry => entry.name === el.dataset.name);
      if (item) addByName(el.dataset.department, item);
    }
  },
  'department-add-missing': {
    allowed: editing,
    run: async el => {
      const department = el.dataset.department;
      const missing = missingMembers(department, todayISO());
      if (!missing.length || !confirm('Add ' + plural(missing.length, 'person', 'people') + ' to ' + department + ' with the duties shown?')) return;
      state.addingAll = true;
      redraw();
      let added = 0;
      for (const item of missing) if (await addByName(department, item, { quiet: true })) added += 1;
      state.addingAll = false;
      notice(plural(added, 'person', 'people') + ' added to ' + department + '.');
      redraw();
    }
  },
  'department-status': {
    allowed: editing,
    run: el => {
      const { department, uid } = current();
      const profile = draftOf(department, uid);
      if (!profile) return;
      if (el.dataset.status === 'inactive' &&
        !confirm('Make ' + nameOf(profile.memberName) + ' inactive in ' + department + '? Fill and the planner stop offering them. They keep the duties they already have.')) return;
      setStatus(department, uid, el.dataset.status);
    }
  },
  'department-reset-pin': {
    allowed: el => canResetPin(el.dataset.name, managedDepartment()),
    run: el => {
      if (confirm('Reset the PIN for ' + nameOf(el.dataset.name) + '? They sign in with the shared setup PIN, then choose a personal PIN. Their phones get no alerts until they sign in again.')) resetPin(el.dataset.name);
    }
  },
  'invite-create': { allowed: el => canManageDepartment(el.dataset.department), run: el => createInvite(el.dataset.department) },
  'invite-copy': el => copy(inviteLink(el.dataset.token), 'Invite link copied.'),
  'invite-share': el => {
    navigator.share({ title: 'Join ' + el.dataset.department, text: 'Open this link and sign in to join ' + el.dataset.department + '.', url: inviteLink(el.dataset.token) })
      .catch(() => { /* closed without sharing */ });
  },
  'invite-cancel': {
    allowed: el => canManageDepartment(el.dataset.department),
    run: el => { if (confirm('Cancel this invite link? Anyone who has not used it yet will not be able to.')) cancelInvite(el.dataset.department, el.dataset.token); }
  },
  'profile-duty': {
    allowed: editing,
    run: el => {
      const { department, uid } = current();
      const duties = draftOf(department, uid).eligibleDuties.filter(duty => duty.toLowerCase() !== el.dataset.duty.toLowerCase());
      editDraft(department, uid, { eligibleDuties: el.checked ? duties.concat(el.dataset.duty) : duties });
    }
  },
  'profile-schedulable': { allowed: editing, run: el => { const { department, uid } = current(); editDraft(department, uid, { schedulable: el.checked }); } },
  'profile-manual-only': {
    allowed: editing,
    run: el => {
      const { department, uid } = current();
      const profile = draftOf(department, uid);
      if (profile) saveManualOnly(department, profile.memberName, el.checked);
    }
  },
  'profile-week': {
    allowed: editing,
    run: el => { const { department, uid } = current(); editAvailability(department, uid, { week: el.dataset.key, value: el.value === 'available' ? 'available' : 'unavailable' }); }
  },
  'profile-day-add': {
    allowed: editing,
    run: form => {
      const values = new FormData(form);
      const date = String(values.get('date') || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
      const { department, uid } = current();
      editAvailability(department, uid, { day: date, key: String(values.get('key')), status: String(values.get('status')) });
    }
  },
  'profile-day-remove': {
    allowed: editing,
    run: el => { const { department, uid } = current(); editAvailability(department, uid, { remove: el.dataset.date, key: el.dataset.key }); }
  },
  'profile-save': { allowed: editing, run: () => { const { department, uid } = current(); saveProfile(department, uid); } },
  'profile-discard': () => { const { department, uid } = current(); dropDraft(department, uid); }
});
