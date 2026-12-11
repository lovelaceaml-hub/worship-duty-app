import { draftOnly } from '../preview.js';
/* The header: the LV badge (goes home), the name of the current screen, the
   sync status, and the member chip; on Settings the What's new bell takes
   the chip's place. The LV mark and the chip both open the side menu from
   the left: You (My availability, Settings), Help (Ask Little, How the app
   works), Manage (one row per department the member leads, with what waits
   there), Admin (View as) and Sign out. Text is only written when it
   changes, so a screen reader does not hear it again on every redraw. */
import { html } from '../html.js';
import { defineActions } from '../actions.js';
import { data, ui, nameOf, canonical } from '../store.js';
import { initials } from '../lib/names.js';
import { isOpen } from '../lib/requests.js';
import { departmentOf } from '../config/duties.js';
import { canViewAs, viewingAs } from '../services/view-as.js';
import { isAdmin, canManageAnyDepartment, managedDepartments, leadersOf, canResolveRequest } from '../services/access.js';
import { openConflicts, replacementsNeeded } from '../services/attention.js';
import { openPlanAssistant, planAssistantAvailable } from '../screens/manage/plan-assistant.js';
import { setManagedDepartment } from '../screens/manage/scope.js';
import { bell, closeWhatsNew } from './whats-new.js';
import { goTo, mayLeave } from '../render.js';

export const SCREEN_NAMES = { schedule: 'Schedule', my: 'My Duties', songs: 'Presider', manage: 'Manage' };
export const ACCOUNT_VIEWS = { availability: 'Availability', settings: 'Settings', 'view-as': 'View as', help: 'Help' };

/* "Usher Sisters · Leader": the member's departments and role, for the
   side menu and the Settings profile card. */
export function memberLine() {
  const mine = Object.keys(data.rosters || {}).filter(department => (data.rosters[department] || []).includes(ui.me)).sort();
  const role = isAdmin() ? 'Administrator' : canManageAnyDepartment() ? 'Leader' : 'Member';
  return [mine.join(', '), role].filter(Boolean).join(' · ');
}

export function accountView() {
  return ui.tab === 'my' && ACCOUNT_VIEWS[ui.account] ? ui.account : '';
}

function screenName(inApp) {
  if (!inApp) return 'Worship Duty';
  return ACCOUNT_VIEWS[accountView()] || SCREEN_NAMES[ui.tab] || SCREEN_NAMES.schedule;
}

const all = selector => document.querySelectorAll(selector);

const SYNC = {
  live: ['Live', 'Connected to the live schedule.'],
  connecting: ['Connecting…', 'Showing the schedule saved on this device while the app connects.'],
  offline: ['Offline', 'Showing the schedule saved on this device.']
};

function setText(el, text) { if (el.textContent !== text) el.textContent = text; }

/* `link` is 'live', 'connecting' or 'offline'. */
export function paintHeader(inApp, link) {
  const name = screenName(inApp);
  const pageTitle = inApp ? name + ' · LV Zion Worship Duty' : 'LV Zion · Worship Service';
  if (document.title !== pageTitle) document.title = pageTitle;
  all('[data-slot="screen"]').forEach(el => setText(el, name));
  const [label, title] = SYNC[link] || SYNC.offline;
  all('[data-slot="sync"]').forEach(el => {
    setText(el, label);
    el.classList.toggle('is-live', link === 'live');
    el.dataset.link = link;
    el.title = title;
  });
  const person = inApp ? nameOf(ui.me) : '';
  all('[data-slot="member"]').forEach(button => {
    button.hidden = !person;
    button.setAttribute('aria-label', person ? 'Account menu for ' + person : 'Account menu');
  });
  all('[data-slot="menu"] [data-view="availability"], [data-slot="menu"] [data-view="settings"], [data-slot="you-label"]').forEach(item => { item.hidden = draftOnly; });
  all('[data-slot="view-as"]').forEach(item => {
    item.hidden = !(inApp && canViewAs());
    item.querySelectorAll('[data-slot="view-as-text"]').forEach(text => setText(text, viewingAs() ? 'Back to me' : 'View as someone'));
  });
  all('[data-slot="admin-label"]').forEach(label => { label.hidden = !(inApp && canViewAs()); });
  all('[data-slot="ask-little"]').forEach(item => { item.hidden = !(inApp && planAssistantAvailable()); });
  all('[data-slot="initials"]').forEach(el => setText(el, initials(person)));
  all('[data-slot="person"]').forEach(el => setText(el, person));
  all('[data-slot="member-line"]').forEach(el => setText(el, person ? memberLine() : ''));
  paintBell(inApp && accountView() === 'settings');
  if (!person) setMenu(false);
  else if (menuOpen()) paintManageRows();
}

/* Settings: the What's new bell sits in the header's right slot. */
function paintBell(show) {
  if (!show) closeWhatsNew();
  document.documentElement.toggleAttribute('data-header-bell', show);
  all('[data-slot="bell"]').forEach(slot => {
    const markup = show ? String(bell()) : '';
    if (slot.dataset.markup !== markup) { slot.innerHTML = markup; slot.dataset.markup = markup; }
    slot.hidden = !show;
  });
}

/* ---- the side menu's Manage rows ---- */

/* The departments whose rows show: the ones the member leads. An
   administrator who leads none gets one row for all departments. */
function ledDepartments() {
  if (!canManageAnyDepartment()) return [];
  const own = managedDepartments().filter(name => name !== 'All');
  if (!isAdmin()) return own;
  const led = own.filter(name => leadersOf(name).includes(ui.me));
  return led.length ? led : ['All'];
}

/* What waits in each department (services/attention.js): open change
   requests this member may answer, double duties nobody marked OK, and
   duties that need a replacement. */
function attentionByDepartment() {
  const counts = {};
  const add = name => { if (name) counts[name] = (counts[name] || 0) + 1; };
  const nameOfDuty = duty => (departmentOf(duty) || {}).name;
  if (!draftOnly) {
    data.requests.filter(request => isOpen(request, data.services, canonical) && canResolveRequest(request))
      .forEach(request => add(request.department || nameOfDuty(request.duty)));
  }
  openConflicts().forEach(({ conflict }) => new Set(conflict.duties.map(nameOfDuty)).forEach(add));
  replacementsNeeded().forEach(({ duty }) => add(nameOfDuty(duty)));
  counts.All = Object.values(counts).reduce((sum, count) => sum + count, 0);
  return counts;
}

const TEAM_ICON = 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.5a6.5 6.5 0 0 1 3.5 5.5';

function paintManageRows() {
  const names = ui.me && !viewingAs() ? ledDepartments() : [];
  const counts = names.length ? attentionByDepartment() : {};
  const markup = names.length ? String(html`<p class="side-label">Manage</p>
    ${names.map(name => {
      const count = counts[name] || 0;
      const label = name === 'All' ? 'All departments' : name;
      return html`<button type="button" role="menuitem" class="side-department" data-act="menu-department" data-department="${name}"${count ? html` aria-label="${label}, ${count} waiting"` : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${TEAM_ICON}"/></svg><span class="side-row-name">${label}</span>${count ? html`<span class="side-badge" aria-hidden="true">${count}</span>` : ''}</button>`;
    })}`) : '';
  all('[data-slot="manage-rows"]').forEach(slot => {
    if (slot.dataset.markup !== markup) { slot.innerHTML = markup; slot.dataset.markup = markup; }
    slot.hidden = !markup;
  });
}

/* ---- account menu ---- */

function menuOpen() { return Array.from(all('[data-slot="menu"]')).some(menu => !menu.hidden); }

function setMenu(open, focus) {
  if (open) paintManageRows();
  all('[data-slot="menu"]').forEach(menu => { menu.hidden = !open; });
  all('[data-slot="scrim"]').forEach(scrim => { scrim.hidden = !open; });
  document.documentElement.toggleAttribute('data-side-open', open);
  all('[data-slot="member"]').forEach(button => button.setAttribute('aria-expanded', open ? 'true' : 'false'));
  if (!focus) return;
  const items = Array.from(all(focus === 'chip' ? '[data-slot="member"]' : '[data-slot="menu"] [role="menuitem"]'))
    .filter(el => el.offsetParent !== null);
  const target = focus === 'last' ? items[items.length - 1] : items[0];
  if (target) target.focus();
}

document.addEventListener('click', event => {
  if (event.target.closest('[data-slot="member"], [data-act="open-side-menu"]')) {
    if (!ui.me) return;
    setMenu(!menuOpen(), 'first');
  } else if (menuOpen() && !event.target.closest('[data-slot="menu"] .side-who')) setMenu(false);
});

document.addEventListener('keydown', event => {
  const onChip = event.target.closest && event.target.closest('[data-slot="member"]');
  if (!menuOpen()) {
    if (onChip && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      setMenu(true, event.key === 'ArrowUp' ? 'last' : 'first');
    }
    return;
  }
  if (event.key === 'Escape') { event.preventDefault(); setMenu(false, 'chip'); return; }
  if (event.key === 'Tab') { setMenu(false); return; }
  const items = Array.from(all('[data-slot="menu"] [role="menuitem"]')).filter(el => el.offsetParent !== null);
  if (!items.length || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const at = items.indexOf(document.activeElement);
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
    : event.key === 'ArrowDown' ? (at + 1) % items.length : (at <= 0 ? items.length - 1 : at - 1);
  items[next].focus();
});

defineActions({
  /* Ask Little from the menu or Settings: the same assistant as the round
     sheep button. */
  'ask-little': {
    allowed: () => planAssistantAvailable() || 'Little is not available while you view as someone.',
    run: () => { setMenu(false); openPlanAssistant(); }
  },
  /* A department row in the side menu opens its duties in Manage; the
     administrator's "All departments" row opens Manage home. */
  'menu-department': {
    allowed: el => managedDepartments().includes(el.dataset.department),
    run: el => {
      const name = el.dataset.department;
      if (!mayLeave('manage')) return;
      if (name === 'All') ui.manage = 'home';
      else {
        if (!setManagedDepartment(name)) return;
        ui.manage = 'services';
        Object.assign(ui.plan, { filter: 'all', query: '', row: '', open: '' });
      }
      ui.manageBack = '';
      ui.departmentView = null;
      ui.departmentMenu = '';
      goTo('manage', { asked: true });
    }
  }
});
