import { draftOnly } from '../../preview.js';
/* Manage, month plan: Fill. It reads the department lists again, then
   proposes a member for each empty duty the services usually have; the
   leader checks the proposals (they show in blue), then saves or discards
   them together. The bar under the month says how many duties and people,
   which ushers also pray there, and which duties no one is free for. */
import { html, plural } from '../../html.js';
import { defineActions } from '../../actions.js';
import { data, ui, session, nameOf, readText, writeText } from '../../store.js';
import { render as redraw } from '../../render.js';
import { notice } from '../../ui/banners.js';
import { withUndo } from '../../ui/undo.js';
import { departmentOf, dutyName } from '../../config/duties.js';
import { isUpcoming } from '../../lib/services.js';
import { todayISO, shortDate } from '../../lib/dates.js';
import { isUsher, prayerOf } from '../../lib/conflicts.js';
import { workload } from '../../lib/workload.js';
import { fill, fillDuties, FILL_MODES } from '../../lib/fill.js';
import { reasonNote } from '../../lib/reasons.js';
import { canEditDuty } from '../../services/access.js';
import { roster, refreshRosters } from '../../services/rosters.js';
import { propose, proposals, proposalCount, waitingScope, saveProposals, undoSaved, discardProposals } from '../../services/planner.js';
import { departmentsShown, currentScope, scopeName, serviceById, setManagedDepartment } from './scope.js';
import { dutyDefaults, planned } from './plan-cell.js';

/* How Fill chooses (Usual, Auto, Rotation or Random), remembered on this device. */
const fillMode = () => ui.plan.fillMode || readText('wds-fill-mode', 'pattern');
const mode = () => FILL_MODES.find(([value]) => value === fillMode()) || FILL_MODES[0];

/* Fill gaps: the black pill in the department page's top bar. */
export function fillControls() {
  const busy = ui.plan.busy || ui.plan.filling;
  return html`<button type="button" class="primary fill-button" data-act="plan-fill"${proposalCount() || busy ? ' disabled' : ''}>${ui.plan.filling ? 'Reading…' : 'Fill gaps'}</button>`;
}

/* A quiet line over the month: how Fill chooses, which can be changed (what
   the chosen way does is read out with it). */
export function fillHint() {
  return html`<div class="fill-controls">
    <label class="fill-mode"><span>Fill gaps by</span>
      <select data-change="plan-fill-mode" aria-describedby="fill-hint">${FILL_MODES.map(([value, label]) => html`<option value="${value}"${mode()[0] === value ? ' selected' : ''}>${label}</option>`)}</select></label>
    <p class="sr-only fill-hint" id="fill-hint">${mode()[2]} ${draftOnly ? 'Review proposed assignments below.' : 'Review your proposed assignments before saving.'}</p>
  </div>`;
}

/* The proposals as the bar counts them: duties, people, and ushers who also
   pray in that service. */
function tally() {
  const waiting = proposals();
  const people = new Set(), pairs = new Set();
  Object.entries(waiting).forEach(([key, proposal]) => {
    people.add(proposal.memberName);
    const [id, duty] = [key.slice(0, key.indexOf('|')), key.slice(key.indexOf('|') + 1)];
    const service = serviceById(id);
    if (service && isUsher(duty) && prayerOf(planned(service, { proposals: waiting }), proposal.memberName)) pairs.add(key);
  });
  return { duties: Object.keys(waiting).length, people: people.size, pairs: pairs.size };
}

export function selectDraftScope() {
  const scope = waitingScope();
  if (!scope) return;
  ui.plan.month = scope.month;
  if (scope.department !== currentScope().department) setManagedDepartment(scope.department);
}

/* After an import is saved, Undo stays until the leader is done with it. */
function savedBar() {
  const last = ui.plan.saved;
  const here = last && last.scope.department === currentScope().department && last.scope.month === currentScope().month;
  if (!here) return '';
  const busy = ui.plan.busy ? ' disabled' : '';
  return html`<div class="sticky-actions plan-actions" role="status">
    <span><strong>${plural(last.items.length, 'duty', 'duties')} saved${last.source === 'little' ? '' : ' from the file'}.</strong> Undo puts the earlier names back.</span>
    <div class="button-row"><button type="button" class="primary" data-act="plan-saved-done"${busy}>Done</button>
      <button type="button" class="ghost" data-act="plan-saved-undo"${busy}>Undo</button></div></div>`;
}

export function fillBar() {
  if (!proposalCount()) return savedBar();
  const scope = waitingScope();
  const here = scope && scope.department === currentScope().department && scope.month === currentScope().month;
  const busy = ui.plan.busy;
  const buttons = html`<div class="button-row">
    ${here ? (draftOnly ? '' : html`<button type="button" class="primary" data-act="plan-save"${busy ? ' disabled' : ''}>Save</button>`)
      : html`<button type="button" class="primary" data-act="plan-show">Show them</button>`}
    <button type="button" class="ghost" data-act="plan-discard"${busy ? ' disabled' : ''}>Discard</button>
  </div>`;
  if (!here) {
    return html`<div class="sticky-actions plan-actions" role="status">
      <span>${plural(proposalCount(), 'filled duty is', 'filled duties are')} waiting in ${scopeName(scope)}.</span>${buttons}</div>`;
  }
  const count = tally();
  const unfilled = Object.keys(ui.plan.unfilled).length;
  const notes = [];
  const changed = Object.values(proposals()).filter(proposal => proposal.replaces).length;
  if (changed) notes.push(plural(changed, 'filled duty changes', 'filled duties change') + ' hands.');
  if (count.pairs) notes.push(plural(count.pairs, 'usher also prays', 'ushers also pray') + ' there.');
  if (unfilled) notes.push(plural(unfilled, 'duty has', 'duties have') + ' no one free.');
  return html`<div class="sticky-actions plan-actions" role="status">
    <span><strong>${{ import: 'Import proposed', little: 'You chose' }[ui.plan.source] || 'Fill proposed'} ${plural(count.duties, 'duty', 'duties')} for ${plural(count.people, 'person', 'people')}.</strong>
      ${notes.join(' ')} ${draftOnly ? 'Draft only. Reloading clears these changes.' : 'Review before saving.'}</span>${buttons}</div>`;
}

/* "Sat, Jul 18 Morning" for a service, read from its id ("2026-07-18_morning")
   once it was moved or deleted. */
function serviceName(id) {
  const service = serviceById(id);
  if (service) return shortDate(service.date) + ' ' + service.service;
  const [date, label] = [String(id).slice(0, 10), String(id).slice(11)];
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? shortDate(date) + ' ' + label.replace(/-/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase()) : 'a service';
}

/* "Usher Door on Sat, Jul 18 Morning (S. Leah: not available then)" for each
   duty the save skipped, at most four. */
function skippedList(skipped) {
  const words = skipped.slice(0, 4).map(item => {
    const where = serviceName(item.serviceId);
    if (item.emptied) return dutyName(item.duty) + ' on ' + where + ' (now empty, give it to someone)';
    const why = item.reason === 'already-serving' && Array.isArray(item.duties) && item.duties.length
      ? 'already ' + item.duties.map(dutyName).join(' and ') + ' there' : reasonNote(item.reason);
    return dutyName(item.duty) + ' on ' + where + ' (' + (item.memberName ? nameOf(item.memberName) + ': ' : '') + why + ')';
  });
  if (skipped.length > 4) words.push('and ' + plural(skipped.length - 4, 'more'));
  return words.join('; ');
}

export async function draftEmptyDuties({ date = '', service: label = '', duty: requested = '' } = {}) {
  if (proposalCount() || ui.plan.filling || ui.plan.busy) return;
  const memberId = session.user?.uid;
  const plan = ui.plan;
  const ownsPlan = () => ui.plan === plan && session.status === 'verified' && !!memberId && session.user?.uid === memberId;
  if (!ownsPlan()) return;
  const scope = currentScope();
  const departments = departmentsShown().filter(department => department.duties.some(canEditDuty));
  // The lists as they are now: a member may have marked a day off since.
  plan.filling = true;
  redraw();
  try {
    await refreshRosters(departments.map(department => department.name));
  } catch (error) {
    if (!ownsPlan()) return;
    plan.filling = false;
    redraw();
    throw error;
  } finally {
    plan.filling = false;
  }
  if (!ownsPlan()) return;
  const now = currentScope();
  if (now.department !== scope.department || now.month !== scope.month) { redraw(); return; }
  const ready = departments.filter(department => roster(department.name).length);
  const left = departments.filter(department => !roster(department.name).length).map(department => department.name);
  const leftNote = left.length ? ' Fill skipped ' + left.join(', ') + ': no one is on ' + (left.length === 1 ? 'its list' : 'their lists') + ' yet, or ' + (left.length === 1 ? 'it' : 'they') + ' did not load.' : '';
  if (!ready.length) { notice('Fill needs people on the department list.' + leftNote, true); redraw(); return; }
  const editable = ready.flatMap(department => department.duties).filter(duty => (!requested || duty === requested) && canEditDuty(duty));
  const dutiesOf = fillDuties(data.services, todayISO());
  const services = data.services.filter(service => service.date.startsWith(scope.month) && (!date || service.date === date) &&
    (!label || service.service === label) && isUpcoming(service));
  const stats = workload(data.services, data.members, todayISO());
  const result = fill(services, service => dutiesOf(service).filter(duty => editable.includes(duty)), duty => roster(departmentOf(duty).name), stats,
    { mode: fillMode(), history: data.services, defaults: dutyDefaults() });
  propose(result, scope);
  if (result.proposals.length) ui.plan.scrollTo = 'proposal';
  const where = [date ? 'on ' + shortDate(date) : 'this month', label].filter(Boolean).join(' ');
  if (!result.proposals.length) notice((result.unfilled.length
    ? 'No one is free for the empty duties ' + where + '. They are marked in amber with the reason.'
    : 'The usual duties ' + where + ' are all filled.') + leftNote, !!left.length);
  else if (leftNote) notice(leftNote.trim(), true);
  redraw();
}

defineActions({
  'plan-fill-mode': el => { ui.plan.fillMode = el.value; writeText('wds-fill-mode', el.value); redraw(); },
  'plan-fill': {
    allowed: () => departmentsShown().some(department => department.duties.some(canEditDuty)),
    run: () => draftEmptyDuties()
  },
  'plan-save': async () => {
    if (draftOnly) return;
    const result = await saveProposals();
    if (!result) return;
    // Redraw now, so the month shows what was saved before the message says so.
    redraw();
    const saved = result.saved.filter(item => item.memberName).length;
    const total = saved + result.skipped.length;
    const skipped = result.skipped.filter(item => item.reason !== 'error');
    const failed = result.failed.map(item => item.departmentId + ' was not saved: ' + item.message + ' Its filled duties are still here; press Save to try again.');
    if (!result.skipped.length) { if (!ui.plan.saved) notice('Saved ' + plural(result.saved.length, 'duty', 'duties') + '.'); }
    else notice((saved ? 'Saved ' + saved + ' of ' + plural(total, 'duty', 'duties') + '.' : 'Nothing was saved.') +
      (skipped.length ? ' Not saved: ' + skippedList(skipped) + '.' : '') + (failed.length ? ' ' + failed.join(' ') : ''), true);
  },
  'plan-saved-done': () => { ui.plan.saved = null; redraw(); },
  'plan-saved-undo': { allowed: () => !!ui.plan.saved && !ui.plan.busy, run: async () => {
    const result = await undoSaved();
    if (!result) return;
    redraw();
    if (!result.skipped.length) notice('Undone. ' + plural(result.saved.length, 'duty is', 'duties are') + ' as before.');
    else notice((result.saved.length ? 'Put back ' + plural(result.saved.length, 'duty', 'duties') + '.' : 'Nothing was put back.') +
      ' Not put back: ' + skippedList(result.skipped.map(item => item.reason === 'error' ? { ...item, reason: '' } : item)) + '.' +
      (result.failed.length ? ' ' + result.failed[0].message : ''), true);
  } },
  'plan-discard': {
    allowed: () => !ui.plan.busy && !ui.plan.filling,
    run: () => {
      const count = proposalCount();
      if (!count) { discardProposals(); redraw(); return; }
      // Nothing was saved yet, so Undo simply puts the filled duties back.
      const kept = ['proposals', 'unfilled', 'skipped', 'scope', 'source'].map(key => [key, ui.plan[key]]);
      const plan = ui.plan;
      withUndo('Discarded ' + plural(count, 'filled duty', 'filled duties') + '.',
        () => { discardProposals(); redraw(); },
        () => {
          if (ui.plan !== plan || proposalCount()) return false;
          kept.forEach(([key, value]) => { ui.plan[key] = value; });
          redraw();
        });
    }
  },
  'plan-show': () => {
    selectDraftScope();
    ui.manageReturn = null;
    ui.scheduleReturn = null;
    ui.plan.open = '';
    ui.plan.scroll = false;
    ui.manage = 'services';
    redraw();
  }
});
