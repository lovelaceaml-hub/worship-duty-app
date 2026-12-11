/* View as, inside My Duties for an administrator: search for a member, pick
   them, and a bar at the bottom shows their next duty with "Open their
   schedule"; the app then shows itself the way they see it, with changes
   off (services/view-as.js). The side menu's item, and the banner, lead
   back. */
import { html } from '../html.js';
import { defineActions } from '../actions.js';
import { data, nameOf, onMemberChange } from '../store.js';
import { goTo, render as redraw } from '../render.js';
import { initials } from '../lib/names.js';
import { dutiesOf, upcoming, serviceClock } from '../lib/services.js';
import { shortDate } from '../lib/dates.js';
import { canViewAs, viewingAs, roleOf, startViewAs, stopViewAs, realMember } from '../services/view-as.js';

let query = '';
let picked = '';
onMemberChange(() => { query = ''; picked = ''; });

const ROLE = { administrator: 'Administrator', 'department leader': 'Leader', 'song editor': 'Song editor', member: 'Member' };

function departmentsOf(name) {
  return Object.keys(data.rosters || {}).filter(department => (data.rosters[department] || []).includes(name)).sort();
}

/* "Usher #1 · Sat, Jul 11 · 9:00 AM", or that they have none coming. */
function nextDuty(name) {
  const [next] = dutiesOf(name, upcoming(data.services));
  if (!next) return 'No duties coming up.';
  return 'Next: ' + next.duty + ' · ' + shortDate(next.service.date) + ' · ' + serviceClock(next.service);
}

const CHECK = html`<svg class="view-as-check" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;

export function render() {
  const me = realMember().memberName;
  const selected = viewingAs() || picked;
  const people = data.members.filter(name => name !== me).slice().sort((a, b) => nameOf(a).localeCompare(nameOf(b)))
    .map(name => ({ name, departments: departmentsOf(name), role: ROLE[roleOf(name)] || 'Member' }));
  const words = query.trim().toLowerCase();
  const shown = words ? people.filter(person => (nameOf(person.name) + ' ' + person.departments.join(' ')).toLowerCase().includes(words)) : people;
  return html`<div class="view-as${selected ? ' has-pick' : ''}">
    <p class="account-lede">See the app the way a member sees it. Nothing you do here changes their duties.</p>
    <label class="view-as-search">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4"/></svg>
      <span class="sr-only">Search members</span>
      <input type="search" name="view-as-query" placeholder="Name or department" autocomplete="off" value="${query}" data-input="view-as-search">
    </label>
    <div class="view-as-list" role="listbox" aria-label="Members">
      ${shown.length ? shown.map(person => {
        const on = person.name === selected;
        return html`<button type="button" class="view-as-row${on ? ' is-selected' : ''}" role="option" aria-selected="${on ? 'true' : 'false'}" data-act="view-as-pick" data-member="${person.name}">
          <span class="view-as-avatar" aria-hidden="true">${initials(nameOf(person.name))}</span>
          <span class="row-text"><span class="row-name">${nameOf(person.name)}</span><span class="row-detail">${[person.departments.join(', '), person.role].filter(Boolean).join(' · ')}</span></span>
          ${on ? CHECK : ''}
        </button>`;
      }) : html`<p class="view-as-none">No member matches that search.</p>`}
    </div>
    ${selected ? html`<section class="view-as-bar" aria-label="Preview">
      <strong>${viewingAs() ? 'Viewing as ' : 'View as '}${nameOf(selected)}</strong>
      <p>${nextDuty(selected)}</p>
      <div class="view-as-bar-actions">
        <button type="button" class="view-as-open" data-act="view-as-start" data-member="${selected}">Open their schedule</button>
        ${viewingAs() ? html`<button type="button" class="view-as-cancel" data-act="view-as-stop">Stop</button>`
          : html`<button type="button" class="view-as-cancel" data-act="view-as-clear">Cancel</button>`}
      </div>
    </section>` : ''}
  </div>`;
}

defineActions({
  'view-as-menu': {
    allowed: canViewAs,
    run: () => {
      if (viewingAs()) { stopViewAs(); goTo('schedule', { asked: true }); }
      else goTo('my', { account: 'view-as' });
    }
  },
  'view-as-search': { allowed: canViewAs, run: el => { query = el.value; redraw(); } },
  'view-as-pick': { allowed: canViewAs, run: el => { picked = el.dataset.member; redraw(); } },
  'view-as-clear': { allowed: canViewAs, run: () => { picked = ''; redraw(); } },
  'view-as-start': {
    allowed: canViewAs,
    run: el => {
      const name = el.dataset.member;
      if (name === viewingAs()) { goTo('schedule', { asked: true }); return; }
      picked = '';
      if (startViewAs(name)) goTo('schedule', { asked: true });
    }
  },
  'view-as-stop': {
    allowed: canViewAs,
    run: () => { stopViewAs(); goTo('schedule', { asked: true }); }
  }
});
