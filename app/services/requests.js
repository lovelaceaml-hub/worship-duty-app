/* Change requests. Members send them from My Duties and may withdraw one
   while it waits; leaders answer them in Manage, Requests. Approving can hand
   the duty to someone else, or leave it open, in the same step (the
   server's resolveDutyAttention function). */
import { fb, call, write, problem } from '../firebase.js';
import { data, loaded, session, ui, canonical } from '../store.js';
import { renderSoon } from '../render.js';
import { notice } from '../ui/banners.js';
import { departmentForDuty } from './access.js';
import { serviceId } from '../lib/services.js';
import { requestId } from '../lib/requests.js';
import { dutyName } from '../config/duties.js';
import { moment } from '../ui/moments.js';
import { memberList } from './member-lists.js';

let received = new Map();
const sending = new Map(); // id -> request written but not yet back from a listener

/* Requests from every listener, each once, plus any still being sent.
   Swaps (type 'swap') go to data.swaps (services/swaps.js), the rest are
   change requests. */
function merge() {
  const byId = new Map(received);
  sending.forEach((request, id) => { if (!byId.has(id)) byId.set(id, request); });
  const all = Array.from(byId.values());
  data.requests = all.filter(request => request.type !== 'swap');
  data.swaps = all.filter(request => request.type === 'swap');
}

/* A swap being written: shown at once, like a change request (swaps.js). */
export function sendingSwap(swap, on) {
  if (on) sending.set(swap.id, swap); else sending.delete(swap.id);
  merge();
  renderSoon();
}

/* Administrators see every request, leaders their departments' and their
   own in any department, and a member their own. Called at every sign-in
   and token change, so the scope follows the member's roles. */
export const watchRequests = memberList('requests', ['requesterUid', 'partnerUid'], {
  reset() {
    received.clear();
    sending.clear();
    loaded.requests = false;
    merge();
  },
  receive(records, complete) {
    received = records;
    for (const request of received.values()) {
      request.name = canonical(request.name);
      if (request.partnerName) request.partnerName = canonical(request.partnerName);
    }
    loaded.requests = complete;
    merge();
    renderSoon();
  },
  failed(error, wide) {
    console.warn('Requests are not available:', error);
    if (wide) notice('Change requests for your departments could not be loaded. Open the app again to retry.', true);
  }
});

/* Stores a new request; true once it is saved. The member stays on the duty
   until a leader answers. */
export async function sendRequest(service, duty, note) {
  const createdAt = Date.now();
  const id = serviceId(service);
  const request = {
    id: requestId(id, duty, createdAt),
    name: ui.me,
    memberId: session.member.memberId,
    requesterUid: session.user ? session.user.uid : '',
    svcId: id,
    date: service.date,
    service: service.service,
    worship: service.worship || '',
    duty,
    department: departmentForDuty(duty),
    note: String(note || '').trim().slice(0, 500),
    status: 'pending',
    createdAt
  };
  sending.set(request.id, request);
  merge();
  renderSoon();
  try {
    await write(() => fb.setDoc(fb.doc(fb.db, 'requests', request.id), request));
    notice('Your request was sent to your leader.');
    moment('request-sent');
    return true;
  } catch (error) {
    notice('Your request was not sent: ' + problem(error), true);
    return false;
  } finally {
    sending.delete(request.id);
    merge();
    renderSoon();
  }
}

/* The member takes back a request that is still waiting. Leaders keep it in
   their history as withdrawn. */
export async function withdrawRequest(request) {
  if (!request || request.status !== 'pending') return false;
  const updatedAt = Date.now();
  request.status = 'withdrawn';
  renderSoon();
  try {
    await write(() => fb.updateDoc(fb.doc(fb.db, 'requests', request.id), { status: 'withdrawn', updatedAt }));
    notice('Request withdrawn. You stay on ' + dutyName(request.duty) + '.');
    return true;
  } catch (error) {
    request.status = 'pending';
    notice('Your request was not withdrawn: ' + problem(error), true);
    return false;
  } finally {
    renderSoon();
  }
}

/* decision: 'approved' or 'declined'. For an approval, replacementUid picks
   who takes the duty; leave it empty to leave the duty open. */
export async function answerRequest(request, decision, replacementUid, acknowledgeConflict = false) {
  const payload = {
    departmentId: request.department || departmentForDuty(request.duty),
    serviceId: request.svcId,
    duty: request.duty,
    requestId: request.id,
    decision
  };
  if (decision === 'approved' && replacementUid) payload.replacementMemberUid = replacementUid;
  if (acknowledgeConflict) payload.acknowledgeConflict = true;
  return call('resolveDutyAttention', payload);
}

/* Fill or open a duty flagged "needs replacement" without a request. The
   name on it as the leader saw it goes along, so the server refuses
   (changed) once someone else has it, instead of replacing them. */
export async function replaceDuty(service, duty, replacementUid, acknowledgeConflict = false) {
  const payload = { departmentId: departmentForDuty(duty), serviceId: serviceId(service), duty,
    expectedMemberName: (service.assignments || {})[duty] || '' };
  if (replacementUid) payload.replacementMemberUid = replacementUid;
  if (acknowledgeConflict) payload.acknowledgeConflict = true;
  return call('resolveDutyAttention', payload);
}
