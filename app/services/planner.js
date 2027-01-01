/* The month planner's changes to duties.

   Fill's proposals wait in ui.plan until the leader saves or discards them.
   They belong to the department and month Fill ran for (ui.plan.scope), and
   the planner shows them only there. Saving sends each department's changes
   to the server in one call (saveDepartmentAssignments), which checks each
   change like a single assignment, saves the ones that pass and says why it
   skipped the others; members hear once about all their new duties. What
   was not saved stays: a change the server could not be reached for stays
   proposed, and a skipped one is marked with its reason (ui.plan.skipped)
   until the leader changes that duty.

   A single duty changed in the planner goes the same way, with the name it
   held as the expected one, so another leader's change is never written
   over. An administrator's override has its own callable, with a reason. */
import { call, problem } from '../firebase.js';
import { ui, session, nameOf, canonical } from '../store.js';
import { renderSoon } from '../render.js';
import { notice } from '../ui/banners.js';
import { departmentOf, dutyName } from '../config/duties.js';
import { serviceId } from '../lib/services.js';
import { shortDate } from '../lib/dates.js';
import { timeKey } from '../lib/availability.js';
import { reasonText } from '../lib/reasons.js';
import { loadRoster, profileNamed } from './rosters.js';
import { moment } from '../ui/moments.js';

export const keyOf = (id, duty) => id + '|' + duty;
const splitKey = key => { const at = key.indexOf('|'); return [key.slice(0, at), key.slice(at + 1)]; };
const sameScope = (a, b) => !!a && !!b && a.department === b.department && a.month === b.month;
const planOwner = (plan, userId = session.user?.uid) => () =>
  ui.plan === plan && session.status === 'verified' && !!userId && session.user?.uid === userId;

/* ---- Fill's proposals ---- */

/* 'serviceId|duty' -> { memberUid, memberName } */
export function proposals() { return ui.plan.proposals || {}; }

export function proposalCount() { return Object.keys(proposals()).length; }

/* The department and month the proposals belong to, or null when none wait. */
export function waitingScope() { return proposalCount() ? ui.plan.scope : null; }

/* The proposals to show for `scope`: all of them there, none elsewhere. */
export function proposalsIn(scope) { return sameScope(waitingScope(), scope) ? proposals() : {}; }

/* Fill's result for `scope`: proposals, and the duties it left empty with why. */
export function propose(result, scope, source = 'fill') {
  ui.plan.source = source;
  ui.plan.proposals = {};
  ui.plan.unfilled = {};
  ui.plan.skipped = {};
  ui.plan.saved = null;
  ui.plan.scope = scope;
  // `replaces` is who holds the duty now, when a proposal changes a filled one.
  result.proposals.forEach(item => { ui.plan.proposals[keyOf(item.serviceId, item.duty)] = { memberUid: item.memberUid, memberName: item.memberName, ...(item.replaces ? { replaces: item.replaces } : {}) }; });
  result.unfilled.forEach(item => { ui.plan.unfilled[keyOf(item.serviceId, item.duty)] = item.reason; });
}

/* Change one proposal: another member, or none (the duty stays empty). */
export function changeProposal(key, profile) {
  const replaces = ui.plan.proposals[key]?.replaces;
  if (profile) ui.plan.proposals[key] = { memberUid: profile.memberUid, memberName: profile.memberName, ...(replaces ? { replaces } : {}) };
  else delete ui.plan.proposals[key];
  delete ui.plan.skipped[key];
}

export function discardProposals() {
  ui.plan.proposals = {};
  ui.plan.unfilled = {};
  ui.plan.skipped = {};
}

/* Fill's notes and the save's skips belong to the month on screen. */
export function forgetNotes() {
  ui.plan.unfilled = {};
  ui.plan.skipped = {};
}

/* ---- saving ---- */

/* changes: [{ serviceId, duty, memberUid ('' to empty it), expectedMemberName }].
   Returns { saved: [...], skipped: [{ serviceId, duty, reason }], failed: [{ departmentId, message }] };
   a department whose call failed has its changes skipped with reason 'error'. */
async function saveChanges(changes, isCurrent) {
  const byDepartment = {};
  changes.forEach(change => {
    const department = departmentOf(change.duty).name;
    (byDepartment[department] = byDepartment[department] || []).push(change);
  });
  const saved = [], skipped = [], failed = [];
  for (const [departmentId, list] of Object.entries(byDepartment)) {
    for (let start = 0; start < list.length; start += 200) {
      if (!isCurrent()) return null;
      const part = list.slice(start, start + 200);
      try {
        const result = await call('saveDepartmentAssignments', { departmentId,
          changes: part.map(({ serviceId, duty, memberUid, expectedMemberName }) => ({ serviceId, duty, memberUid, expectedMemberName })) });
        if (!isCurrent()) return null;
        saved.push(...result.saved);
        skipped.push(...result.skipped);
      } catch (error) {
        if (!isCurrent()) return null;
        failed.push({ departmentId, message: problem(error) });
        skipped.push(...part.map(change => ({ serviceId: change.serviceId, duty: change.duty, reason: 'error' })));
      }
    }
  }
  if (!isCurrent()) return null;
  // A refusal about a member means the list on this device is out of date.
  const stale = new Set(skipped.filter(item => /^target-|^no-profile$/.test(item.reason)).map(item => departmentOf(item.duty).name));
  stale.forEach(department => loadRoster(department, true));
  return { saved, skipped, failed };
}

/* Two people trading duties in one service block each other: whichever goes
   first still holds the other duty. These are the refused changes that block
   only one another, as one list of steps for each service: take every duty,
   then give each one, with its old holder put back at once if the server
   refuses the new one. */
function trades(changes, skipped, uidOf) {
  const groups = new Map();
  skipped.filter(item => item.reason === 'already-serving' && item.duties?.length).forEach(item => {
    const change = changes.find(entry => entry.serviceId === item.serviceId && entry.duty === item.duty);
    const place = item.serviceId + '|' + departmentOf(item.duty).name;
    if (change?.expectedMemberName) groups.set(place, (groups.get(place) || []).concat({ ...change, blockedBy: item.duties, holderUid: uidOf(change.duty, change.expectedMemberName) }));
  });
  return Array.from(groups.values()).map(group => {
    let set = group.filter(item => item.holderUid);
    for (let size = -1; size !== set.length;) {
      size = set.length;
      set = set.filter(item => item.blockedBy.every(duty => set.some(other => other.duty === duty)));
    }
    const step = (item, memberUid, expectedMemberName) => ({ serviceId: item.serviceId, duty: item.duty, memberUid, expectedMemberName });
    return [...set.map(item => step(item, '', item.expectedMemberName)),
      ...set.flatMap(item => [step(item, item.memberUid, ''), step(item, item.holderUid, '')])];
  }).filter(steps => steps.length);
}

/* saveChanges, for changes that may depend on one another: a member can move
   to a duty only once the one they leave is given away. What was refused for
   that goes again while each round saves something. Each change also has
   `memberName`, the name going on. */
async function saveTogether(changes, isCurrent) {
  const keyFor = item => keyOf(item.serviceId, item.duty);
  const wanted = new Map(changes.map(change => [keyFor(change), change]));
  const saved = new Map(), skipped = new Map(), failed = [];
  const take = result => {
    result.saved.forEach(item => {
      const first = saved.get(keyFor(item));
      saved.set(keyFor(item), first ? { ...item, previous: first.previous } : item);
      skipped.delete(keyFor(item));
    });
    failed.push(...result.failed);
  };
  let left = changes;
  while (left.length) {
    const result = await saveChanges(left, isCurrent);
    if (!result) return null;
    take(result);
    result.skipped.forEach(item => {
      const change = wanted.get(keyFor(item));
      // Already as asked: an earlier try was saved, but its answer was lost.
      if (item.reason === 'changed' && canonical(item.memberName || '') === canonical(change.memberName || '')) {
        saved.set(keyFor(item), { serviceId: item.serviceId, duty: item.duty, memberName: item.memberName || '', previous: change.expectedMemberName });
      } else skipped.set(keyFor(item), item);
    });
    const again = left.filter(change => skipped.get(keyFor(change))?.reason === 'already-serving');
    if (!result.saved.length || !again.length) break;
    left = again;
  }
  const uidOf = (duty, name) => profileNamed(departmentOf(duty).name, name)?.memberUid || '';
  // One service's trade is never split over two calls: each call is saved as a whole.
  const calls = [];
  trades(changes, Array.from(skipped.values()), uidOf).forEach(steps => {
    const last = calls[calls.length - 1];
    if (last && last.length + steps.length <= 200 && departmentOf(last[0].duty) === departmentOf(steps[0].duty)) last.push(...steps);
    else calls.push(steps);
  });
  for (const steps of calls) {
    const result = await saveChanges(steps, isCurrent);
    if (!result) return null;
    take(result);
    // The call did not go through: these stay to be tried again.
    result.skipped.filter(item => item.reason === 'error').forEach(item => skipped.set(keyFor(item), item));
    // The new holder was refused: the old one is back, or could not go back.
    result.saved.forEach(({ serviceId, duty }) => {
      const key = keyOf(serviceId, duty);
      const name = saved.get(key).memberName || '';
      if (canonical(name) === canonical(wanted.get(key).memberName || '')) return;
      const refused = result.skipped.find(item => keyFor(item) === key);
      skipped.set(key, { serviceId, duty, reason: refused?.reason || 'changed', duties: refused?.duties, emptied: !name });
    });
  }
  // A duty taken and given back in one save did not change.
  saved.forEach((item, key) => {
    if (canonical(item.memberName || '') === canonical(item.previous || '')) saved.delete(key);
  });
  return { saved: Array.from(saved.values()), skipped: Array.from(skipped.values()), failed };
}

/* Take back the last saved import: each duty goes to who had it before, or is
   empty again. A duty someone changed since stays, and is reported. */
export async function undoSaved() {
  const plan = ui.plan;
  const last = plan.saved;
  const isCurrent = planOwner(plan);
  if (!last || plan.busy || !isCurrent()) return null;
  const gone = [];
  const changes = last.items.flatMap(item => {
    const profile = item.previous ? profileNamed(departmentOf(item.duty).name, canonical(item.previous)) : null;
    if (item.previous && !profile) { gone.push({ serviceId: item.serviceId, duty: item.duty, reason: 'no-profile', memberName: item.previous }); return []; }
    return [{ serviceId: item.serviceId, duty: item.duty, memberUid: profile ? profile.memberUid : '', memberName: item.previous || '', expectedMemberName: item.memberName }];
  });
  plan.busy = true;
  renderSoon();
  let result;
  try {
    result = changes.length ? await saveTogether(changes, isCurrent) : { saved: [], skipped: [], failed: [] };
  } finally {
    plan.busy = false;
    if (isCurrent()) renderSoon();
  }
  if (!result || !isCurrent()) return null;
  const retry = new Set(result.skipped.filter(item => item.reason === 'error').map(item => keyOf(item.serviceId, item.duty)));
  plan.saved = retry.size ? { ...last, items: last.items.filter(item => retry.has(keyOf(item.serviceId, item.duty))) } : null;
  return { ...result, skipped: result.skipped.concat(gone) };
}

/* Save every proposal. What was saved leaves the proposals; what the
   server could not be reached for stays; what it skipped is marked with the
   reason. Returns the result, with each skip's proposed member. */
export async function saveProposals() {
  if (ui.plan.busy) return null;
  const plan = ui.plan;
  const isCurrent = planOwner(plan);
  if (!isCurrent()) return null;
  const waiting = plan.proposals || {};
  const changes = Object.entries(waiting).map(([key, proposal]) => {
    const [id, duty] = splitKey(key);
    return { serviceId: id, duty, memberUid: proposal.memberUid, memberName: proposal.memberName, expectedMemberName: proposal.replaces || '' };
  });
  if (!changes.length) return null;
  plan.busy = true;
  renderSoon();
  let result;
  try {
    result = await saveTogether(changes, isCurrent);
  } catch (error) {
    if (!isCurrent()) return null;
    throw error;
  } finally {
    plan.busy = false;
    if (isCurrent()) renderSoon();
  }
  if (!result || !isCurrent()) return null;
  result.skipped.forEach(item => { item.memberName = (waiting[keyOf(item.serviceId, item.duty)] || {}).memberName || ''; });
  const kept = {};
  result.skipped.filter(item => item.reason === 'error').forEach(item => {
    const key = keyOf(item.serviceId, item.duty);
    kept[key] = waiting[key];
  });
  ui.plan.proposals = kept;
  // A second Save of the same import adds to what Undo takes back.
  if (plan.source !== 'fill') {
    const items = new Map((plan.saved?.items || []).map(item => [keyOf(item.serviceId, item.duty), item]));
    result.saved.forEach(item => {
      const key = keyOf(item.serviceId, item.duty);
      items.set(key, items.has(key) ? { ...item, previous: items.get(key).previous } : item);
    });
    ui.plan.saved = items.size ? { items: Array.from(items.values()), scope: plan.scope, source: plan.source } : null;
  } else ui.plan.saved = null;
  ui.plan.unfilled = {};
  ui.plan.skipped = {};
  result.skipped.filter(item => item.reason !== 'error').forEach(item => {
    ui.plan.skipped[keyOf(item.serviceId, item.duty)] = { reason: item.reason, memberName: item.memberName };
  });
  renderSoon();
  if (result.saved.length) moment('duty-confirmed');
  return result;
}

/* Duties being saved one at a time: 'serviceId|duty' -> the name going on
   (or '' for none), so the grid and the details show the change, dimmed,
   until the server answers. */
export function savingName(service, duty) {
  const key = keyOf(serviceId(service), duty);
  return Object.prototype.hasOwnProperty.call(ui.plan.saving, key) ? ui.plan.saving[key] : null;
}

async function whileSaving(service, duty, name, run) {
  if (ui.plan.busy || session.status !== 'verified' || !session.user?.uid) return false;
  const plan = ui.plan;
  const isCurrent = planOwner(plan);
  const key = keyOf(serviceId(service), duty);
  if (savingName(service, duty) !== null) return false;
  plan.saving[key] = name;
  delete plan.skipped[key];
  renderSoon();
  try { return await run(key, isCurrent); }
  finally {
    delete plan.saving[key];
    if (isCurrent()) renderSoon();
  }
}

const when = service => shortDate(service.date) + ' ' + service.service;

/* One duty, saved at once: `profile` takes it, or no one when null.
   Resolves to whether it was saved. Why it was not is announced, unless
   `quiet`: then the caller says it (ui/undo-duty.js, in its Retry toast)
   and reads the words from dutyProblem(). */
let lastProblem = '';
export const dutyProblem = () => lastProblem;

export function saveDuty(service, duty, profile, { quiet = false } = {}) {
  lastProblem = '';
  return whileSaving(service, duty, profile ? profile.memberName : '', async (key, isCurrent) => {
    const change = { serviceId: serviceId(service), duty, memberUid: profile ? profile.memberUid : '', expectedMemberName: (service.assignments || {})[duty] || '' };
    const result = await saveChanges([change], isCurrent);
    if (!result || !isCurrent()) return false;
    const skip = result.skipped[0];
    if (result.saved.length) service.assignments = Object.assign({}, service.assignments, { [duty]: profile ? profile.memberName : '' });
    if (!skip) return true;
    if (skip.reason !== 'error') ui.plan.skipped[key] = { reason: skip.reason, memberName: profile ? profile.memberName : '' };
    lastProblem = dutyName(duty) + ' (' + when(service) + ') was not saved: ' +
      (skip.reason === 'error' ? result.failed[0].message : reasonText(skip.reason) || 'it did not pass the checks.');
    if (!quiet) notice(lastProblem, true);
    return false;
  });
}

/* An administrator puts someone on a duty they could not normally take, with
   a reason the server keeps with the change. */
export function overrideDuty(service, duty, profile, reason) {
  return whileSaving(service, duty, profile.memberName, async (_key, isCurrent) => {
    try {
      await call('overrideDepartmentAssignment', {
        departmentId: departmentOf(duty).name, duty, serviceId: serviceId(service), serviceDate: service.date, serviceTime: timeKey(service),
        memberUid: profile.memberUid, memberName: profile.memberName, override: true, overrideReason: reason
      });
      if (!isCurrent()) return false;
      service.assignments = Object.assign({}, service.assignments, { [duty]: profile.memberName });
      notice('Override recorded: ' + nameOf(profile.memberName) + ' is on ' + dutyName(duty) + '.');
      return true;
    } catch (error) {
      if (!isCurrent()) return false;
      notice('The assignment was not saved: ' + problem(error), true);
      return false;
    }
  });
}

/* Keep the member on a duty they said they can no longer make (they will
   come after all): the flag goes, they stay on it, and their availability
   says available for that service (markedAvailable). The server refuses
   (not-holder) once someone else has the duty, even when the flag went with
   that change. */
export async function keepOnDuty(service, duty) {
  const plan = ui.plan;
  const isCurrent = planOwner(plan);
  if (!isCurrent()) return {};
  const marker = (service.needsReplacement || {})[duty] || {};
  let result;
  try {
    result = await call('resolveDutyAttention', { departmentId: departmentOf(duty).name, serviceId: serviceId(service), duty, decision: 'keep',
      expectedMemberName: marker.memberName || (service.assignments || {})[duty] || '' });
  } catch (error) {
    if (!isCurrent()) return {};
    throw error;
  }
  if (!isCurrent()) return {};
  if (result && result.markedAvailable) loadRoster(departmentOf(duty).name, true);
  return result || {};
}
