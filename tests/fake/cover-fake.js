/* TEST ONLY. Stand-ins for the asks-to-cover callables (functions/cover.js)
   on the fake Firestore data, for --fake mode and the browser tests. They
   make the real ones' checks that the screens depend on and refuse the same
   way. Accepting runs the fake resolveDutyAttention as the leader who asked,
   as the real one hands the duty over with that leader's rights. There is no
   timeout job here: an answer after the time to answer counts as none. */
import { doc, getDoc, setDoc } from './firebase-firestore.js';

const DAY = 24 * 3600 * 1000;
const askIdFor = (svcId, duty) => svcId + '__' + String(duty).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const askRef = id => doc(null, 'coverAsks', id);

/* `tools` are the fake functions' own helpers: fail, me, mustLead, refusal,
   hasStarted, serviceFor, profileRef, runAs (a handler as another member)
   and resolve (the fake resolveDutyAttention). */
export function coverHandlers({ fail, me, mustLead, refusal, hasStarted, serviceFor, profileRef, runAs, resolve }) {
  async function read(id) {
    const snapshot = await getDoc(askRef(id));
    if (!snapshot.exists()) fail('not-found', 'That ask was not found.', 'ask-missing');
    return snapshot.data();
  }

  /* The next member asked, or the ask ends. */
  async function moveOn(ask, outcome) {
    const at = Date.now();
    const tried = (ask.tried || []).concat({ uid: ask.askedUid, name: ask.askedName, outcome, at });
    const queue = ask.queue || [];
    const next = ask.mode === 'next' && queue.length
      ? { askedUid: queue[0].uid, askedName: queue[0].name, askedAt: at, expiresAt: at + DAY, queue: queue.slice(1), tried, updatedAt: at }
      : { status: outcome === 'timeout' ? 'expired' : 'declined', tried, closedAt: at, updatedAt: at };
    await setDoc(askRef(ask.id), next, { merge: true });
    return Object.assign({}, ask, next);
  }

  return {
    async askToCover(data) {
      mustLead(data.departmentId);
      const service = await serviceFor(data.serviceId);
      if (!service) fail('not-found', 'That service was moved or deleted.', 'service-missing');
      if (hasStarted(service)) fail('failed-precondition', 'That service has already started.', 'service-started');
      const holder = (service.assignments || {})[data.duty] || '';
      let requesterName = '';
      if (data.requestId) {
        const snapshot = await getDoc(doc(null, 'requests', data.requestId));
        if (!snapshot.exists()) fail('not-found', 'The request was not found.', 'request-missing');
        const request = snapshot.data();
        if (request.status !== 'pending') fail('failed-precondition', 'That request was already answered or withdrawn.', 'request-closed');
        if (holder !== request.name) fail('failed-precondition', 'That member is no longer on that duty.', 'not-holder');
        requesterName = request.name;
      } else {
        const flag = (service.needsReplacement || {})[data.duty];
        if (holder && !(flag && flag.memberName === holder)) fail('failed-precondition', 'That duty already has someone.', 'not-open');
      }
      const id = askIdFor(data.serviceId, data.duty);
      const before = (await getDoc(askRef(id))).data();
      if (before && before.status === 'asking') fail('failed-precondition', 'Someone is already being asked for this duty.', 'already-asking');
      const uids = data.candidateUids || [];
      if (!uids.length || uids.length > (data.mode === 'next' ? 5 : 1)) fail('invalid-argument', 'Choose who to ask.', 'invalid-input');
      const people = [];
      for (const uid of uids) {
        const person = (await getDoc(profileRef(data.departmentId, uid))).data() || null;
        const why = refusal(person, service, data.duty, service.assignments || {});
        if (why) fail(why === 'no-profile' ? 'not-found' : 'failed-precondition', 'That member cannot take that duty then.', why === 'no-profile' ? 'profile-missing' : why);
        people.push({ uid, name: person.memberName });
      }
      const at = Date.now();
      const ask = {
        id, department: data.departmentId, svcId: data.serviceId, date: service.date, service: service.service, worship: service.worship || '',
        duty: data.duty, requestId: data.requestId || '', requesterName, expectedMemberName: holder, mode: data.mode === 'next' ? 'next' : 'one',
        queue: people.slice(1), askedUid: people[0].uid, askedName: people[0].name, askedAt: at, expiresAt: at + DAY,
        status: 'asking', tried: [], createdByUid: 'member:' + me(), createdByName: me(), createdAt: at, updatedAt: at
      };
      await setDoc(askRef(id), ask);
      return { ok: true, askId: id, askedName: ask.askedName, mode: ask.mode };
    },

    async answerCoverAsk(data) {
      const ask = await read(data.askId);
      if (ask.askedUid !== 'member:' + me()) fail('permission-denied', 'You were not asked to cover this duty.', 'not-asked');
      if (ask.status !== 'asking') fail('failed-precondition', 'That ask was already answered or stopped.', 'ask-closed');
      if (Date.now() >= ask.expiresAt) {
        await moveOn(ask, 'timeout');
        fail('failed-precondition', 'The time to answer has passed.', 'ask-expired');
      }
      if (data.decision === 'decline') {
        await moveOn(ask, 'declined');
        return { ok: true, status: 'declined' };
      }
      const payload = { departmentId: ask.department, serviceId: ask.svcId, duty: ask.duty, replacementMemberUid: ask.askedUid };
      if (ask.requestId) Object.assign(payload, { requestId: ask.requestId, decision: 'approved' });
      else payload.expectedMemberName = ask.expectedMemberName;
      let result;
      try {
        result = await runAs(ask.createdByName, () => resolve(payload));
      } catch (error) {
        const reason = error.details && error.details.reason;
        if (['target-unavailable', 'target-ineligible', 'target-inactive', 'target-not-schedulable', 'already-serving', 'profile-missing'].includes(reason)) await moveOn(ask, 'could-not');
        else await setDoc(askRef(ask.id), { status: 'closed', closedReason: reason || 'changed', updatedAt: Date.now() }, { merge: true });
        throw error;
      }
      const at = Date.now();
      await setDoc(askRef(ask.id), { status: 'accepted', tried: (ask.tried || []).concat({ uid: ask.askedUid, name: ask.askedName, outcome: 'accepted', at }), closedAt: at, updatedAt: at }, { merge: true });
      return { ok: true, status: 'accepted', requestStatus: result.requestStatus };
    },

    async cancelCoverAsk(data) {
      const ask = await read(data.askId);
      mustLead(ask.department);
      if (ask.status !== 'asking') return { ok: true, status: ask.status };
      await setDoc(askRef(ask.id), { status: 'canceled', updatedAt: Date.now() }, { merge: true });
      return { ok: true, status: 'canceled' };
    }
  };
}
