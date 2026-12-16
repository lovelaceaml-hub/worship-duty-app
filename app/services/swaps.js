/* Swaps with a named teammate (the steps are in lib/swaps.js). The member
   sends one from My Duties; the teammate accepts or declines it there; a
   leader of the department approves or declines it in Manage, Requests,
   through the same server call as a change request (resolveDutyAttention),
   which exchanges the duties and writes them back to the Sheet. The swaps
   arrive with the change requests (services/requests.js puts them in
   data.swaps). */
import { fb, call, write, problem } from '../firebase.js';
import { data, session, ui } from '../store.js';
import { notice } from '../ui/banners.js';
import { departmentForDuty } from './access.js';
import { sendingSwap } from './requests.js';
import { serviceId } from '../lib/services.js';
import { swapId, isWaiting } from '../lib/swaps.js';
import { dutyName } from '../config/duties.js';
import { moment } from '../ui/moments.js';
import { personalUid as myUid } from './member-lists.js';

/* The teammates who can take this duty, with the duties they could give
   in return: [{ memberUid, memberName, oneWay, returns }]. */
export async function findPartners(service, duty) {
  const result = await call('listSwapPartners', { serviceId: serviceId(service), duty });
  return Array.isArray(result && result.partners) ? result.partners : [];
}

/* Stores a new swap; true once it is saved. `back` is one of the partner's
   returns, or null for a one-way hand-off. */
export async function sendSwap(service, duty, partner, back, note) {
  const createdAt = Date.now();
  const id = serviceId(service);
  const swap = {
    id: swapId(id, duty, createdAt),
    type: 'swap',
    name: ui.me,
    memberId: session.member.memberId,
    requesterUid: myUid(),
    svcId: id,
    date: service.date,
    service: service.service,
    worship: service.worship || '',
    duty,
    department: departmentForDuty(duty),
    note: String(note || '').trim().slice(0, 500),
    status: 'pending',
    createdAt,
    partnerName: partner.memberName,
    partnerUid: partner.memberUid,
    returnSvcId: back ? back.serviceId : '',
    returnDate: back ? back.date : '',
    returnService: back ? back.service : '',
    returnDuty: back ? back.duty : ''
  };
  sendingSwap(swap, true);
  try {
    await write(() => fb.setDoc(fb.doc(fb.db, 'requests', swap.id), swap));
    notice('Swap sent to ' + partner.memberName + '. Your leader approves it after they accept.');
    moment('request-sent');
    return true;
  } catch (error) {
    notice('Your swap was not sent: ' + problem(error), true);
    return false;
  } finally {
    sendingSwap(swap, false);
  }
}

/* A status change the app writes itself: the teammate's answer or the
   requester's cancel. The swap shows the new status at once. */
async function setStatus(swap, status, done, failed) {
  const before = swap.status;
  swap.status = status;
  try {
    await write(() => fb.updateDoc(fb.doc(fb.db, 'requests', swap.id), { status, updatedAt: Date.now() }));
    notice(done);
    if (status === 'accepted') moment('swap-done');
    return true;
  } catch (error) {
    swap.status = before;
    notice(failed + problem(error), true);
    return false;
  }
}

/* The teammate's answer. */
export function answerSwap(swap, accept) {
  return accept
    ? setStatus(swap, 'accepted', 'Accepted. Your leader approves the swap next.', 'Your answer was not saved: ')
    : setStatus(swap, 'partner-declined', 'Declined. ' + swap.name + ' keeps ' + dutyName(swap.duty) + '.', 'Your answer was not saved: ');
}

/* The member who asked takes the swap back before a leader approves it. */
export function cancelSwap(swap) {
  return setStatus(swap, 'withdrawn', 'Swap cancelled. You stay on ' + dutyName(swap.duty) + '.', 'The swap was not cancelled: ');
}

/* A leader's answer: 'approved' or 'declined'. */
export function decideSwap(swap, decision) {
  return call('resolveDutyAttention', {
    departmentId: swap.department || departmentForDuty(swap.duty),
    serviceId: swap.svcId,
    duty: swap.duty,
    requestId: swap.id,
    decision
  });
}

/* Swaps waiting for this member's answer. */
export function incomingSwaps() {
  if (!myUid()) return [];
  return data.swaps.filter(swap => swap.partnerUid === myUid() && swap.status === 'pending' && isWaiting(swap, data.services))
    .sort((a, b) => a.createdAt - b.createdAt);
}

/* This member's own swaps still waiting. */
export function sentSwaps() {
  if (!myUid()) return [];
  return data.swaps.filter(swap => swap.requesterUid === myUid() && isWaiting(swap, data.services))
    .sort((a, b) => a.createdAt - b.createdAt);
}

/* This member's waiting swap for one duty, if any. */
export function sentSwapFor(service, duty) {
  const id = serviceId(service);
  return sentSwaps().find(swap => swap.svcId === id && swap.duty === duty) || null;
}
