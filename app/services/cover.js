/* Asks to cover a duty. Instead of assigning straight away, a leader asks a
   member ("Ask S. Naomi to cover"), or the best few in turn ("Ask the next
   best"), from a change request or an empty or flagged duty. The member asked
   sees a card at the top of My Duties and accepts or declines; the server
   (functions/cover.js) hands the duty over on accept, through the same write
   as a leader's approval, and moves on to the next member, or tells the
   leader, on a decline or after a day without an answer.

   coverAsks/{serviceId}__{duty}: read here by the member asked and by the
   department's leaders; written only by the server. The leader's row shows
   the ask's state: "Asked S. Naomi, waiting", "S. Naomi accepted",
   "S. Naomi declined". */
import { call } from '../firebase.js';
import { data, canonical, nameOf, onMemberChange } from '../store.js';
import { renderSoon } from '../render.js';
import { draftOnly } from '../preview.js';
import { departmentOf, dutyName } from '../config/duties.js';
import { serviceId, isUpcoming } from '../lib/services.js';
import { openRequestFor } from '../lib/requests.js';
import { workload, suggestReplacements } from '../lib/workload.js';
import { todayISO } from '../lib/dates.js';
import { NEXT_BEST, askIdFor, askLine as lineOf, waitsFor } from '../lib/cover.js';
import { canEditDuty } from './access.js';
import { roster, rosterLoaded, loadRoster } from './rosters.js';
import { memberList, personalUid } from './member-lists.js';

let asks = new Map();
const busy = new Set();      // ask ids, or 'svc|duty' while an ask is being sent

onMemberChange(() => busy.clear());

const watch = memberList('coverAsks', ['askedUid'], {
  reset() { asks.clear(); },
  receive(records) { asks = records; renderSoon(); },
  failed(error) { console.warn('Asks to cover are not available:', error); }
});

export function watchCoverAsks() { watch(!draftOnly); }

/* ---- the member asked ---- */

/* Asks waiting for this member's answer, soonest service first. */
export function incomingAsks() {
  const uid = personalUid();
  if (!uid) return [];
  return Array.from(asks.values()).filter(ask => waitsFor(ask, uid) && isUpcoming(data.services.find(service => serviceId(service) === ask.svcId) || ask))
    .sort((a, b) => (a.date + a.service).localeCompare(b.date + b.service));
}

/* decision: 'accept' or 'decline'. Resolves to the server's answer. */
export async function answerAsk(ask, decision) {
  if (busy.has(ask.id)) return null;
  busy.add(ask.id);
  renderSoon();
  try {
    return await call('answerCoverAsk', { askId: ask.id, decision });
  } finally {
    busy.delete(ask.id);
    renderSoon();
  }
}

export const isBusy = key => busy.has(key);

/* ---- the leader ---- */

/* The latest ask for a duty this session can see, or null. */
export function askFor(svcId, duty) {
  return asks.get(askIdFor(svcId, duty)) || null;
}

/* The ask's state in a few words for the request or duty row. */
export const askLine = ask => lineOf(ask, name => nameOf(canonical(name)));

/* What the leader can ask about here: the open request for the duty (when
   one waits), the member on it now, and whether the duty may be asked
   about at all (it waits on a request, is empty, or is flagged). */
export function coverTarget(service, duty, request = null) {
  if (draftOnly || !service || !isUpcoming(service) || !canEditDuty(duty)) return null;
  const id = serviceId(service);
  const holder = canonical((service.assignments || {})[duty] || '');
  const open = request || (holder ? openRequestFor(data.requests, data.services, id, duty, holder) : null);
  const flag = (service.needsReplacement || {})[duty];
  const flagged = !!flag && !!holder && canonical(flag.memberName) === holder;
  return { id, duty, department: departmentOf(duty).name, holder, request: open, askable: !!open || !holder || flagged };
}

/* The members to ask, best first, by the same ranking as the request's
   "Suggested" list. Empty while the department's list loads. */
export function coverCandidates(service, target) {
  loadRoster(target.department);
  if (!rosterLoaded(target.department)) return null;
  return suggestReplacements(service, target.duty, roster(target.department), workload(data.services, data.members, todayISO()),
    { exclude: target.holder, limit: NEXT_BEST });
}

/* Ask one member (mode 'one') or the best few in turn ('next'). */
export async function askToCover(service, target, people, mode) {
  const key = target.id + '|' + target.duty;
  if (busy.has(key) || !people.length) return null;
  busy.add(key);
  renderSoon();
  const payload = { departmentId: target.department, serviceId: target.id, duty: target.duty, mode,
    candidateUids: (mode === 'one' ? people.slice(0, 1) : people).map(profile => profile.memberUid) };
  if (target.request) payload.requestId = target.request.id;
  try {
    return await call('askToCover', payload);
  } finally {
    busy.delete(key);
    renderSoon();
  }
}

export async function stopAsking(ask) {
  if (busy.has(ask.id)) return null;
  busy.add(ask.id);
  renderSoon();
  try {
    return await call('cancelCoverAsk', { askId: ask.id });
  } finally {
    busy.delete(ask.id);
    renderSoon();
  }
}

/* "Usher Door" as members read it. */
export const askDuty = ask => dutyName(ask.duty);
