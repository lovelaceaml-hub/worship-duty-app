/* Manage, Requests: members asking to be taken off a duty, for the
   department picked. Approving gives the duty to someone else in the same
   step, or leaves it open to fill later; the leader chooses which, and the
   button says what will happen. Declining keeps the member on the duty. The
   member is told either way. A request whose service was moved or deleted
   can only be closed; one whose service has started is past and leaves the
   list. */
import { icon } from '../../ui/icons.js';
import { html, plural } from '../../html.js';
import { defineActions } from '../../actions.js';
import { data, ui, nameOf, canonical } from '../../store.js';
import { render as redraw, renderSoon } from '../../render.js';
import { notice } from '../../ui/banners.js';
import { statusChip, empty } from '../../ui/components.js';
import { departmentOf, dutyName } from '../../config/duties.js';
import { shortDate, shortStamp, todayISO } from '../../lib/dates.js';
import { isOpen, shownStatus, requestService } from '../../lib/requests.js';
import { workload, suggestReplacements } from '../../lib/workload.js';
import { problem } from '../../firebase.js';
import { roster, rosterLoaded, loadRoster, refreshRosters, departments as state } from '../../services/rosters.js';
import { answerRequest } from '../../services/requests.js';
import { canResolveRequest, managedDepartments } from '../../services/access.js';
import { managedDepartment, setManagedDepartment } from './scope.js';
import { swapRows } from '../../ui/swap-leader.js';
import { coverControl } from '../../ui/cover-ask.js';
import { undoLater } from '../../ui/undo.js';

const OPEN = '__open';
const departmentOfRequest = request => request.department || (departmentOf(request.duty) || {}).name || '';
const choiceKey = id => 'request::' + id;

/* The requests this leader answers, for the department picked. */
function visible() {
  const department = managedDepartment();
  return data.requests.filter(canResolveRequest)
    .filter(request => department === 'All' || departmentOfRequest(request) === department)
    .sort((a, b) => b.createdAt - a.createdAt);
}

/* What Approve does with the choice made. Approving reassigns the duty at
   once; it does not ask the member chosen first. */
function approveLabel(choice, people) {
  if (choice === OPEN) return 'Approve and leave it open';
  const profile = people.find(item => item.memberUid === choice);
  return profile ? 'Approve and give to ' + nameOf(profile.memberName) : 'Approve';
}

/* A request whose service is gone: the leader can only close it. */
function goneCard(request, working) {
  return html`<article class="card request">
    <div class="card-title-row"><h3 class="card-subtitle">${nameOf(request.name)} · ${dutyName(request.duty)}</h3>${statusChip('pending')}</div>
    <p class="hint">${request.worship} ${request.service}, ${shortDate(request.date)} · asked ${shortStamp(request.createdAt)}</p>
    ${request.note ? html`<blockquote class="note">${request.note}</blockquote>` : ''}
    <p class="card-note is-warning">This service was moved or deleted, so the request cannot be approved. Close it to tell ${nameOf(request.name)} it is answered.</p>
    <div class="button-row"><button type="button" class="ghost" data-act="request-close" data-id="${request.id}"${working ? ' disabled' : ''}>Close request</button></div>
  </article>`;
}

/* Who takes the duty, then Approve and Decline: on a request's card, and
   under an asked-off duty in the month plan and on Manage home (`compact`,
   without Open service). Compact starts with one tap: Approve and give the
   duty to the top suggestion, or Decline; "Someone else" picks another. */
export function answerForm(request, stats, { compact = false } = {}) {
  const service = requestService(request, data.services);
  const working = state.busy[choiceKey(request.id)];
  const refused = state.choices['refused::' + request.id];
  const department = departmentOfRequest(request);
  loadRoster(department);
  const loaded = rosterLoaded(department);
  const people = roster(department);
  const ranked = loaded ? suggestReplacements(service, request.duty, people, stats || workload(data.services, data.members, todayISO()), { exclude: request.name, limit: Infinity }) : [];
  const choice = state.choices[choiceKey(request.id)] || '';
  const top = compact && !choice && !refused ? ranked[0] : null;
  const disabled = working ? ' disabled' : '';
  const decline = html`<button type="button" class="ghost" data-act="request-decline" data-id="${request.id}"${disabled}>Decline</button>`;
  const picked = top ? top.memberUid : choice;
  const option = profile => html`<option value="${profile.memberUid}"${picked === profile.memberUid ? ' selected' : ''}>${nameOf(profile.memberName)}</option>`;
  const picker = html`<select name="uid" data-change="request-choice" data-id="${request.id}" aria-label="Who takes ${dutyName(request.duty)}?"${working || !loaded ? ' disabled' : ''}>
          <option value=""${picked ? '' : ' selected'} disabled>${!loaded ? 'Loading the ' + department + ' list…' : compact ? 'Someone else…' : 'Choose…'}</option>
          <option value="${OPEN}"${choice === OPEN ? ' selected' : ''}>Leave it open for now</option>
          ${ranked.length ? html`<optgroup label="Suggested">${ranked.slice(0, 3).map(option)}</optgroup>` : ''}
          ${ranked.length > 3 ? html`<optgroup label="Others who can take it">${ranked.slice(3).map(option)}</optgroup>` : ''}
        </select>`;
  const label = approveLabel(picked, people);
  const replacement = html`<label class="field"><span>${top ? 'Suggested replacement' : 'Replacement'}</span>${picker}</label>`;
  if (top) {
    return html`<div class="request-answer is-compact is-one-tap">
      ${replacement}
      <div class="action-pair">
        <button type="button" class="primary" data-act="request-give" data-id="${request.id}" data-uid="${top.memberUid}" aria-label="${label}"${disabled}>${working ? 'Saving…' : 'Approve'}</button>
        ${decline}
      </div>
    </div>`;
  }
  return html`<form class="request-answer${compact ? ' is-compact' : ''}" data-act="request-approve" data-id="${request.id}">
      ${replacement}
      ${loaded && !ranked.length ? html`<p class="hint small">No one else in ${department} can take this duty then.</p>` : ''}
      ${refused ? html`<p class="card-note is-warning">${refused}
        <button type="button" class="link" data-act="request-close" data-id="${request.id}"${disabled}>Close request</button></p>` : ''}
      <div class="action-pair">
        <button type="submit" class="primary" aria-label="${label}"${working || !choice ? ' disabled' : ''}>${working ? 'Saving…' : 'Approve'}</button>
        ${decline}
      </div>
    </form>`;
}

function openCard(request, stats) {
  const service = requestService(request, data.services);
  const working = state.busy[choiceKey(request.id)];
  if (!service) return goneCard(request, working);
  return html`<article class="card request">
    <div class="request-head">
      <div><h3 class="card-subtitle">${dutyName(request.duty)}</h3>
        <p class="hint">${nameOf(request.name)} · ${shortDate(request.date)} · ${request.service}</p>
        <small class="sr-only">${request.worship} · Pending · asked ${shortStamp(request.createdAt)}</small></div>
      <button type="button" class="tool-button" title="Open service" aria-label="Open service" data-act="planning-open" data-service="${request.svcId}">${icon('open')}</button>
    </div>
    ${request.note ? html`<blockquote class="note">${request.note}</blockquote>` : ''}
    ${coverControl(service, request.duty, request)}
    ${answerForm(request, stats)}
  </article>`;
}

/* The count on Requests is every request this leader answers; the list is
   the department picked. Where the others wait, with a way to show them. */
function elsewhere() {
  const department = managedDepartment();
  if (department === 'All') return '';
  const counts = {};
  data.requests.filter(canResolveRequest).filter(request => isOpen(request, data.services, canonical)).forEach(request => {
    const name = departmentOfRequest(request);
    if (name !== department && managedDepartments().includes(name)) counts[name] = (counts[name] || 0) + 1;
  });
  return Object.entries(counts).map(([name, count]) => html`<p class="card-note">${plural(count, 'request waits', 'requests wait')} in ${name}.
    <button type="button" class="link" data-act="requests-show" data-department="${name}">Show ${name}</button></p>`);
}

export function render() {
  const list = visible();
  const open = list.filter(request => isOpen(request, data.services, canonical));
  const done = list.filter(request => !isOpen(request, data.services, canonical)).slice(0, 10);
  const stats = workload(data.services, data.members, todayISO());
  const showDone = !!ui.expanded['requests-done'];
  const others = elsewhere();
  return html`
    ${others}
    ${swapRows(managedDepartment())}
    ${open.length ? open.map(request => openCard(request, stats)) : empty(others.length ? 'No requests waiting in ' + managedDepartment() + '.' : 'No requests waiting.')}
    ${done.length ? html`<button type="button" class="link" data-act="expand" data-key="requests-done">${showDone ? 'Hide answered and past requests' : 'Show answered and past requests'}</button>
      ${showDone ? done.map(request => html`<div class="list-item">
        <div class="list-item-head"><span>${nameOf(request.name)} · ${dutyName(request.duty)} · ${shortDate(request.date)}</span>${statusChip(shownStatus(request, data.services, canonical))}</div>
        ${request.resolvedAt ? html`<p class="hint small">Answered ${shortStamp(request.resolvedAt)}${request.resolvedByName ? ' by ' + nameOf(request.resolvedByName) : ''}</p>` : ''}
      </div>`) : ''}` : ''}`;
}

/* Opening Requests reads the lists of the departments with requests waiting. */
export function opened() {
  refreshRosters(Array.from(new Set(visible().filter(request => isOpen(request, data.services, canonical)).map(departmentOfRequest).filter(Boolean))));
}

async function answer(id, decision, choice, { closing = false, quiet = false } = {}) {
  const request = data.requests.find(item => item.id === id);
  if (!request || state.busy[choiceKey(id)]) return false;
  let ok = false;
  const uid = choice && choice !== OPEN ? choice : '';
  const profile = uid && roster(departmentOfRequest(request)).find(item => item.memberUid === uid);
  state.busy[choiceKey(id)] = true;
  renderSoon();
  try {
    await answerRequest(request, decision, uid);
    delete state.choices[choiceKey(id)];
    ok = true;
    if (!quiet) notice(closing ? 'Request closed.' : decision === 'declined' ? 'Request declined. ' + nameOf(request.name) + ' stays on ' + dutyName(request.duty) + '.'
      : profile ? 'Approved. ' + nameOf(profile.memberName) + ' has ' + dutyName(request.duty) + ' now.'
        : 'Approved. ' + dutyName(request.duty) + ' is open now; fill it in the month plan.');
  } catch (error) {
    const reason = error && error.details && error.details.reason;
    // Approving cannot work any more: the card offers to close the request.
    if (decision === 'approved' && ['not-holder', 'service-missing'].includes(reason)) state.choices['refused::' + id] = problem(error);
    notice('That was not saved: ' + problem(error), true);
  }
  delete state.busy[choiceKey(id)];
  renderSoon();
  return ok;
}

/* Decline or close at once, with Undo: the request leaves the list on this
   device now, and the answer (which tells the member) goes when the toast
   does (ui/undo.js undoLater). */
function answerLater(id, closing) {
  const request = data.requests.find(item => item.id === id);
  if (!request || state.busy[choiceKey(id)]) return;
  const before = request.status;
  const find = () => data.requests.find(item => item.id === id);
  undoLater(closing ? 'Request closed.' : 'Request declined. ' + nameOf(request.name) + ' stays on ' + dutyName(request.duty) + '.', {
    apply: () => { request.status = 'declined'; renderSoon(); },
    revert: () => { const item = find(); if (item && item.status === 'declined') item.status = before; renderSoon(); },
    commit: () => answer(id, 'declined', '', { closing, quiet: true })
  });
}

const resolvable = el => canResolveRequest(data.requests.find(item => item.id === el.dataset.id));

defineActions({
  // The department picker's change, from a note about requests waiting there.
  'requests-show': el => { if (setManagedDepartment(el.dataset.department)) { opened(); redraw(); } },
  // One tap: approve and give the duty to the top suggestion.
  'request-give': { allowed: resolvable, run: el => answer(el.dataset.id, 'approved', el.dataset.uid) },
  'request-choice': el => { state.choices[choiceKey(el.dataset.id)] = el.value; redraw(); },
  'request-approve': {
    allowed: resolvable,
    run: form => {
      const choice = state.choices[choiceKey(form.dataset.id)];
      if (choice) answer(form.dataset.id, 'approved', choice);
    }
  },
  'request-decline': {
    allowed: resolvable,
    run: el => answerLater(el.dataset.id, false)
  },
  'request-close': {
    allowed: resolvable,
    run: el => answerLater(el.dataset.id, true)
  }
});
