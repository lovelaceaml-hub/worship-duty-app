/* Swaps with a named teammate: the rules, with no side effects. A swap is a
   request (requests/{id}) with type 'swap'. It goes:
     pending           sent; waits for the teammate it names
     accepted          the teammate agreed; waits for a leader
     approved          a leader approved; the duties were exchanged
   or ends early as partner-declined (the teammate said no), declined (a
   leader said no) or withdrawn (the member who asked cancelled it, which
   they may do until a leader approves). A swap whose service has started
   unanswered is past. The server checks the same (functions/swaps.js,
   workflows.js approveSwap). */
import { whyNot } from './availability.js';
import { serviceId } from './services.js';
import { requestId, hasStarted } from './requests.js';

const WAITING = ['pending', 'accepted'];

/* The status to show: 'past' once a waiting swap's service has started,
   else the stored one. */
export function swapStatus(swap, services, now = new Date()) {
  if (!WAITING.includes(swap.status)) return swap.status;
  if (hasStarted(swap, services, now)) return 'past';
  // The server can only exchange duties while both services are ahead.
  if (swap.returnDuty && hasStarted({
    svcId: swap.returnSvcId, date: swap.returnDate, service: swap.returnService
  }, services, now)) return 'past';
  return swap.status;
}

export function isWaiting(swap, services, now = new Date()) {
  return !!swap && WAITING.includes(swapStatus(swap, services, now));
}

/* Swap document id: 'swap_' and the change request id of the same duty. */
export function swapId(id, duty, createdAt) {
  return 'swap_' + requestId(id, duty, createdAt);
}

/* Who can take `duty` at `service` from `requester`, and which of their
   duties `requester` could take in return: the planner's rule (whyNot) on
   each service as it will be after the swap. `profiles` is the
   department's roster, `services` the ones still to come. Returns
   [{ memberUid, memberName, oneWay, returns: [{ serviceId, duty, date,
   service, worship }] }], as the server's listSwapPartners does. */
export function swapOptions({ requester, service, duty, profiles, services, dutiesOf = () => [], limit = 6 }) {
  const me = requester.memberName;
  const id = serviceId(service);
  const base = Object.assign({}, service.assignments);
  const own = dutiesOf(duty);
  const out = [];
  profiles.forEach(profile => {
    const name = profile.memberName;
    if (!profile.memberUid || !name || profile.memberUid === requester.memberUid || name === me) return;
    const first = Object.assign({}, base, { [duty]: name });
    const oneWay = !whyNot(profile, service, duty, first);
    const returns = [];
    services.forEach(item => {
      const same = serviceId(item) === id;
      own.forEach(other => {
        if (returns.length >= limit || (item.assignments || {})[other] !== name || (same && other === duty)) return;
        const mine = Object.assign({}, base, { [duty]: name });
        const theirs = same ? mine : Object.assign({}, item.assignments);
        theirs[other] = me;
        if (whyNot(profile, service, duty, mine) || whyNot(requester, item, other, theirs)) return;
        returns.push({ serviceId: serviceId(item), duty: other, date: item.date, service: item.service, worship: item.worship || '' });
      });
    });
    if (oneWay || returns.length) out.push({ memberUid: profile.memberUid, memberName: name, oneWay, returns });
  });
  return out.sort((a, b) => a.memberName.localeCompare(b.memberName));
}
