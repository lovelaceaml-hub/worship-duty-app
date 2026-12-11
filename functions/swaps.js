'use strict';

/* Swaps with a named teammate. A member who holds a duty asks a teammate in
   the same department to take it, and may name one of the teammate's own
   duties to take in return. The swap is a request document (requests/{id},
   type 'swap'): the teammate accepts or declines it in the app (the
   Firestore rules allow only them), then a leader of the department
   approves or declines it through resolveDutyAttention (workflows.js
   approveSwap), which exchanges the duties through the same writes as any
   replacement.

   listSwapPartners gives the member the teammates who can take their duty,
   with the planner's rule (app/lib/availability.js whyNot, the server's
   authorizeAssignment): an active, schedulable profile in the department
   that lists the duty, available at that service, and no double duty in
   the service as it will be after the swap. For each teammate it lists the
   duties of theirs, in services still to come, that the member could take
   in return by the same rule. Members cannot read rosters, so the list
   carries only names, uids and those duties. */
const authz = require('./department-auth.js');
const permissions = require('./permissions.js');
const { requestActor, inputData, profileRef, errorWithCode } = require('./department-handlers.js');
const { canonicalName } = require('./names.js');
const { loadNameMap } = require('./app-docs.js');
const { hasStarted } = require('./time.js');
const replacements = require('./replacements.js');

const MAX_RETURNS = 6; // duties offered in return, per teammate

/* Why the member of `profile` cannot take `duty` at `service`, or '': the
   checks of authorizeAssignment in its order, then the pair rule on
   `assignments` (the service's duties as they will be, current spelling). */
function whyNot(profile, service, duty, assignments, okPairs, canonical) {
  const target = authz.profileForScheduling(profile);
  if (!target) return 'invalid-target-profile';
  if (target.status !== 'active') return 'target-inactive';
  const wanted = duty.toLocaleLowerCase();
  if (!target.eligibleDuties.some(item => String(item).trim().toLocaleLowerCase() === wanted)) return 'target-ineligible';
  if (target.schedulable !== true) return 'target-not-schedulable';
  if (authz.effectiveAvailability(target, String(service.date || ''), authz.serviceTimeKey(service)) !== 'available') return 'target-unavailable';
  const name = canonical(target.memberName || target.member);
  if (permissions.blockingDuties(assignments, name, duty, okPairs).length) return 'already-serving';
  return '';
}

function canonicalAssignments(assignments, canonical) {
  const out = {};
  Object.keys(assignments || {}).forEach(duty => { out[duty] = canonical(assignments[duty]); });
  return out;
}

/* The swap options for one duty, from data already read:
   - requester: the member's profile in the department;
   - service: { id, data } of the service with their duty;
   - profiles: the department's profiles;
   - services: [{ id, data }] still to come.
   Returns [{ memberUid, memberName, oneWay, returns: [{ serviceId, duty,
   date, service, worship }] }], teammates with at least one way to swap,
   by name. */
function swapOptions({ departmentId, requester, service, duty, profiles, services, okPairs = [], canonical = name => name, at = Date.now() }) {
  const own = permissions.DEPARTMENT_DUTIES[departmentId] || [];
  const me = canonical(requester.memberName || requester.member);
  const base = canonicalAssignments(service.data.assignments, canonical);
  const out = [];
  profiles.forEach(profile => {
    const uid = String(profile.memberUid || profile.uid || '');
    const name = canonical(profile.memberName || profile.member);
    if (!uid || !name || uid === String(requester.memberUid || requester.uid || '') || name === me) return;
    // One way: the teammate takes the duty, and nothing else changes.
    const oneWay = !whyNot(profile, service.data, duty, Object.assign({}, base, { [duty]: name }), okPairs, canonical);
    const returns = [];
    services.forEach(item => {
      if (hasStarted(item.data, at)) return;
      const same = item.id === service.id;
      const theirs = canonicalAssignments(item.data.assignments, canonical);
      own.forEach(other => {
        if (returns.length >= MAX_RETURNS || theirs[other] !== name || (same && other === duty)) return;
        // Both services as they will be after the exchange.
        const first = Object.assign({}, base, { [duty]: name });
        const second = same ? first : Object.assign({}, theirs);
        second[other] = me;
        if (whyNot(profile, service.data, duty, first, okPairs, canonical)) return;
        if (whyNot(requester, item.data, other, second, okPairs, canonical)) return;
        returns.push({ serviceId: item.id, duty: other, date: String(item.data.date || ''),
          service: String(item.data.service || ''), worship: String(item.data.worship || '') });
      });
    });
    if (oneWay || returns.length) out.push({ memberUid: uid, memberName: name, oneWay, returns });
  });
  return out.sort((a, b) => a.memberName.localeCompare(b.memberName));
}

function createSwapHandlers({ db, now = () => Date.now() }) {
  /* The teammates who can take the caller's duty at a service. The caller
     must hold that duty, in a service that has not started, and be in its
     department. */
  async function listSwapPartners(request) {
    const actor = requestActor(request);
    const data = inputData(request);
    const unknown = Object.keys(data).find(key => !['serviceId', 'duty'].includes(key));
    if (unknown) throw errorWithCode('invalid-argument', `Field is not allowed: ${unknown}.`);
    const serviceId = String(data.serviceId || '').trim();
    const duty = authz.exactDuty(data.duty);
    if (!serviceId || !duty) throw errorWithCode('invalid-argument', 'serviceId and duty are required.');
    const departmentId = authz.departmentForDuty(duty);
    const at = now();
    const nameMap = await loadNameMap(db);
    const canonical = name => canonicalName(name, nameMap);

    const snapshot = await db.collection('schedule').doc(serviceId).get();
    if (!snapshot.exists) throw errorWithCode('not-found', 'That service was moved or deleted.', { reason: 'service-missing' });
    const service = { id: serviceId, data: snapshot.data() || {} };
    if (hasStarted(service.data, at)) throw errorWithCode('failed-precondition', 'That service has already started.', { reason: 'service-started' });
    const own = await profileRef(db, departmentId, actor.uid).get();
    if (!own.exists) throw errorWithCode('not-found', 'You are not in this department.', { reason: 'profile-missing' });
    const requester = own.data() || {};
    const me = canonical(actor.token.memberName || requester.memberName);
    if (canonical((service.data.assignments || {})[duty]) !== me) {
      throw errorWithCode('failed-precondition', 'You are no longer on that duty.', { reason: 'not-holder' });
    }
    const [roster, services, settings] = await Promise.all([
      db.collection('departments').doc(departmentId).collection('members').get(),
      replacements.upcomingServices(db, at),
      db.collection('app').doc('settings').get()
    ]);
    const partners = swapOptions({
      departmentId, requester: Object.assign({ memberUid: actor.uid }, requester), service, duty,
      profiles: roster.docs.map(document => Object.assign({ memberUid: document.id }, document.data() || {})),
      services, okPairs: permissions.okPairsOf(settings.data() || {}), canonical, at
    });
    return { ok: true, serviceId, duty, departmentId, partners };
  }

  return Object.freeze({ listSwapPartners });
}

module.exports = { createSwapHandlers, swapOptions };
