'use strict';

/* Asking a member to cover a duty, instead of assigning it straight away.

   A leader asks from a change request (the member who asked stays on the
   duty until someone accepts) or from a duty that is empty or flagged
   "needs a replacement". They ask one member ("one"), or the best few in
   order ("next"): when one declines or does not answer in time, the next is
   asked. The asked member hears by push and sees a card in My Duties.

   coverAsks/{serviceId}__{duty}: one ask per duty, written only here (the
   rules let the asked member and the department's leaders read it):
     department, svcId, date, service, worship, duty;
     requestId ('' without a request), expectedMemberName (who held the duty
     when asked, '' for an empty one);
     mode 'one' | 'next', queue [{ uid, name }] still to ask after this one;
     askedUid, askedName, askedAt, expiresAt;
     status 'asking' | 'accepted' | 'declined' | 'expired' | 'canceled' | 'closed'
     (closed: the duty changed some other way, closedReason says how);
     tried [{ uid, name, outcome: 'accepted' | 'declined' | 'timeout' | 'could-not', at }];
     createdByUid, createdByName, createdAt, updatedAt.

   Accepting hands the duty over through resolveDutyAttention (workflows.js),
   the same write a leader's approval makes, with the asking leader's current
   rights: so the member's availability, duties and the double-duty rule are
   checked as for the leader, the request (if any) is approved, and the
   schedule write reaches the Google Sheet through onScheduleWrite. The ask is
   closed in the same transaction. */

const authz = require('./department-auth.js');
const permissions = require('./permissions.js');
const { requestActor, inputData, profileRef, errorWithCode, readAccountForMemberUid } = require('./department-handlers.js');
const { serviceStart, hasStarted } = require('./time.js');
const { canonicalName } = require('./names.js');
const { loadNameMap } = require('./app-docs.js');

const HOUR_MS = 60 * 60 * 1000;
const ASK_MS = 24 * HOUR_MS;          // how long each member has to answer
const BEFORE_START_MS = 2 * HOUR_MS;  // and never later than this before the service
const MAX_QUEUE = 5;                  // "Ask the next best": at most this many, in order

/* Reasons that are about the member asked: the ask moves on to the next. */
const MEMBER_REASONS = new Set([
  'target-unavailable', 'target-ineligible', 'target-inactive', 'target-not-schedulable',
  'invalid-target-profile', 'target-profile-mismatch', 'profile-missing', 'already-serving'
]);
/* Reasons that mean the duty is no longer the one asked about: the ask closes. */
const CLOSING_REASONS = new Set([
  'not-holder', 'changed', 'request-closed', 'request-missing', 'request-mismatch',
  'service-missing', 'service-started', 'invalid-service', 'cross-department', 'sign-in-required', 'account-missing'
]);

function text(value, max = 200) {
  return String(value == null ? '' : value).trim().slice(0, max);
}

function askIdFor(serviceId, duty) {
  return serviceId + '__' + duty.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/* When the member asked stops being waited for: a day, but never later
   than two hours before the service, and at least an hour. */
function expiryFor(service, at) {
  const start = serviceStart(service || {});
  const latest = Number.isFinite(start) ? start - BEFORE_START_MS : Infinity;
  return Math.max(at + HOUR_MS, Math.min(at + ASK_MS, latest));
}

function reasonOf(error) {
  return (error && error.details && error.details.reason) || '';
}

function createCoverHandlers({ db, now = () => Date.now(), logger = console, workflows, notifier = null }) {
  if (!db || !workflows) throw new TypeError('createCoverHandlers needs a database and the workflow handlers.');
  const asks = () => db.collection('coverAsks');

  /* Pushes never stop the change they follow. */
  async function tell(kind, ask) {
    if (!notifier) return;
    try {
      if (kind === 'ask') await notifier.alertCoverAsk(ask);
      else await notifier.alertCoverOutcome(ask);
    } catch (error) {
      logger.error('cover: push failed', { kind, ask: ask && ask.id, error: String(error && error.message || error) });
    }
  }

  /* ---- a leader asks ---- */

  async function askToCover(request) {
    const actor = requestActor(request);
    const data = inputData(request);
    const allowed = new Set(['departmentId', 'serviceId', 'duty', 'requestId', 'candidateUids', 'mode']);
    const unknown = Object.keys(data).find(key => !allowed.has(key));
    if (unknown) throw errorWithCode('invalid-argument', `Field is not allowed: ${unknown}.`);
    const departmentId = text(data.departmentId);
    const serviceId = text(data.serviceId);
    const duty = authz.exactDuty(data.duty);
    const requestId = text(data.requestId);
    const mode = data.mode === 'next' ? 'next' : data.mode === 'one' || data.mode == null ? 'one' : '';
    if (!permissions.DEPARTMENTS.includes(departmentId)) throw errorWithCode('invalid-argument', 'departmentId is required.');
    if (!serviceId || serviceId.includes('/')) throw errorWithCode('invalid-argument', 'serviceId is required.');
    if (!duty) throw errorWithCode('invalid-argument', 'duty must be one of the duties.');
    if (requestId.includes('/')) throw errorWithCode('invalid-argument', 'requestId is not valid.');
    if (!mode) throw errorWithCode('invalid-argument', "mode must be 'one' or 'next'.");
    if (authz.departmentForDuty(duty) !== departmentId) {
      throw errorWithCode('failed-precondition', 'That duty belongs to another department.', { reason: 'duty-department-mismatch' });
    }
    const uids = Array.isArray(data.candidateUids) ? data.candidateUids.map(uid => text(uid)) : [];
    if (!uids.length || uids.length > (mode === 'one' ? 1 : MAX_QUEUE) || uids.some(uid => !uid || uid.includes('/')) || new Set(uids).size !== uids.length) {
      throw errorWithCode('invalid-argument', mode === 'one' ? 'Choose one member to ask.' : `Choose 1 to ${MAX_QUEUE} members to ask, in order.`);
    }
    if (!authz.isAdministrator(actor) && !authz.managesDepartment(actor, departmentId)) {
      throw errorWithCode('permission-denied', 'You do not lead that department.', { reason: 'cross-department' });
    }

    const nameMap = await loadNameMap(db);
    const canonical = name => canonicalName(name, nameMap);
    const okPairs = permissions.okPairsOf((await db.collection('app').doc('settings').get()).data() || {});
    const askReference = asks().doc(askIdFor(serviceId, duty));
    const at = now();
    let ask = null;

    await db.runTransaction(async transaction => {
      const scheduleSnapshot = await transaction.get(db.collection('schedule').doc(serviceId));
      const requestSnapshot = requestId ? await transaction.get(db.collection('requests').doc(requestId)) : null;
      const askSnapshot = await transaction.get(askReference);
      const profileSnapshots = await transaction.getAll(...uids.map(uid => profileRef(db, departmentId, uid)));

      if (!scheduleSnapshot.exists) throw errorWithCode('not-found', 'That service was moved or deleted.', { reason: 'service-missing' });
      const service = scheduleSnapshot.data() || {};
      if (hasStarted(service, at)) throw errorWithCode('failed-precondition', 'That service has already started. Its duties stay as they are.', { reason: 'service-started' });
      const holderRaw = String((service.assignments || {})[duty] || '');
      const holder = canonical(holderRaw);
      let requesterName = '';
      if (requestSnapshot) {
        if (!requestSnapshot.exists) throw errorWithCode('not-found', 'The request was not found.', { reason: 'request-missing' });
        const requestData = requestSnapshot.data() || {};
        if (requestData.status !== 'pending') throw errorWithCode('failed-precondition', 'The request was already answered or withdrawn.', { reason: 'request-closed' });
        if (requestData.svcId !== serviceId || authz.exactDuty(requestData.duty) !== duty) {
          throw errorWithCode('failed-precondition', 'The request does not match this service and duty.', { reason: 'request-mismatch' });
        }
        if (!holder || holder !== canonical(requestData.name)) {
          throw errorWithCode('failed-precondition', 'The member who asked is no longer on that duty.', { reason: 'not-holder', memberName: holderRaw });
        }
        requesterName = holder;
      } else {
        const flag = (service.needsReplacement || {})[duty];
        const flagged = !!flag && !!holder && canonical(flag.memberName) === holder;
        if (holder && !flagged) {
          throw errorWithCode('failed-precondition', 'That duty already has someone. Ask from a change request, or when it is empty.', { reason: 'not-open', memberName: holderRaw });
        }
      }
      if (askSnapshot.exists && (askSnapshot.data() || {}).status === 'asking') {
        throw errorWithCode('failed-precondition', 'Someone is already being asked for this duty. Stop asking first.', { reason: 'already-asking' });
      }

      const slot = { departmentId, duty, serviceId, serviceDate: String(service.date || ''), serviceTime: authz.serviceTimeKey(service) };
      const people = profileSnapshots.map((snapshot, index) => {
        if (!snapshot.exists) throw errorWithCode('not-found', 'That member is not in this department.', { reason: 'profile-missing' });
        const profile = snapshot.data() || {};
        const name = canonical(profile.memberName || profile.member);
        if (name && name === holder) throw errorWithCode('invalid-argument', 'Ask someone other than the member on the duty.');
        let decision;
        try {
          decision = authz.authorizeAssignment(actor, Object.assign({ memberUid: uids[index] }, slot), profile);
        } catch (_error) {
          decision = { allowed: false, reason: 'invalid-assignment' };
        }
        if (!decision.allowed) {
          throw errorWithCode('failed-precondition', name + ' cannot take that duty then.', { reason: decision.reason, memberName: name });
        }
        // The double-duty rule, as the hand-over checks it.
        const held = {};
        Object.entries(service.assignments || {}).forEach(([key, value]) => { held[key] = canonical(value); });
        const blocking = permissions.blockingDuties(held, name, duty, okPairs);
        if (blocking.length) {
          throw errorWithCode('failed-precondition', name + ' already serves in this service.', { reason: 'already-serving', duties: blocking, memberName: name });
        }
        return { uid: uids[index], name };
      });

      ask = {
        id: askReference.id,
        department: departmentId,
        svcId: serviceId,
        date: String(service.date || ''),
        service: String(service.service || ''),
        worship: String(service.worship || ''),
        duty,
        requestId,
        requesterName,
        expectedMemberName: holderRaw,
        mode,
        queue: people.slice(1),
        askedUid: people[0].uid,
        askedName: people[0].name,
        askedAt: at,
        expiresAt: expiryFor(service, at),
        status: 'asking',
        tried: [],
        createdByUid: actor.uid,
        createdByName: text(actor.token.memberName || actor.token.member || actor.uid, 80),
        createdAt: at,
        updatedAt: at
      };
      transaction.set(askReference, ask, { merge: false });
    });

    await tell('ask', ask);
    return { ok: true, askId: ask.id, askedName: ask.askedName, mode: ask.mode };
  }

  /* ---- moving on: a decline, a timeout, or a member who cannot take it ---- */

  /* The next member in the queue is asked, or the ask ends. `byUid`, when
     given, must still be the member asked (two answers cannot both count).
     Returns the ask as written, or null when it was not asking any more. */
  async function moveOn(askReference, outcome, byUid = '') {
    const at = now();
    let written = null;
    await db.runTransaction(async transaction => {
      const snapshot = await transaction.get(askReference);
      if (!snapshot.exists) return;
      const ask = snapshot.data() || {};
      if (ask.status !== 'asking' || (byUid && ask.askedUid !== byUid)) return;
      const scheduleSnapshot = await transaction.get(db.collection('schedule').doc(String(ask.svcId || '-')));
      const service = scheduleSnapshot.exists ? scheduleSnapshot.data() || {} : null;
      const tried = (Array.isArray(ask.tried) ? ask.tried : []).concat({ uid: ask.askedUid, name: ask.askedName, outcome, at });
      const queue = Array.isArray(ask.queue) ? ask.queue : [];
      let patch;
      if (ask.mode === 'next' && queue.length && service && !hasStarted(service, at)) {
        patch = { askedUid: queue[0].uid, askedName: queue[0].name, askedAt: at, expiresAt: expiryFor(service, at), queue: queue.slice(1), tried, updatedAt: at };
      } else {
        patch = { status: outcome === 'timeout' ? 'expired' : 'declined', tried, closedAt: at, updatedAt: at };
      }
      transaction.set(askReference, patch, { merge: true });
      written = Object.assign({ id: askReference.id }, ask, patch);
    });
    if (written) await tell(written.status === 'asking' ? 'ask' : 'outcome', written);
    return written;
  }

  async function close(askReference, reason) {
    const at = now();
    await db.runTransaction(async transaction => {
      const snapshot = await transaction.get(askReference);
      if (!snapshot.exists || (snapshot.data() || {}).status !== 'asking') return;
      transaction.set(askReference, { status: 'closed', closedReason: reason, closedAt: at, updatedAt: at }, { merge: true });
    });
  }

  /* ---- the member asked answers ---- */

  async function answerCoverAsk(request) {
    const actor = requestActor(request);
    const data = inputData(request);
    const allowed = new Set(['askId', 'decision']);
    const unknown = Object.keys(data).find(key => !allowed.has(key));
    if (unknown) throw errorWithCode('invalid-argument', `Field is not allowed: ${unknown}.`);
    const askId = text(data.askId);
    const decision = data.decision;
    if (!askId || askId.includes('/')) throw errorWithCode('invalid-argument', 'askId is required.');
    if (decision !== 'accept' && decision !== 'decline') throw errorWithCode('invalid-argument', "decision must be 'accept' or 'decline'.");

    const askReference = asks().doc(askId);
    const snapshot = await askReference.get();
    if (!snapshot.exists) throw errorWithCode('not-found', 'That ask was not found.', { reason: 'ask-missing' });
    const ask = Object.assign({ id: askId }, snapshot.data() || {});
    if (ask.askedUid !== actor.uid) throw errorWithCode('permission-denied', 'You were not asked to cover this duty.', { reason: 'not-asked' });
    if (ask.status !== 'asking') throw errorWithCode('failed-precondition', 'That ask was already answered or stopped.', { reason: 'ask-closed', status: String(ask.status || '') });
    if (now() >= Number(ask.expiresAt || 0)) {
      await moveOn(askReference, 'timeout', actor.uid);
      throw errorWithCode('failed-precondition', 'The time to answer has passed, so your leader is asking someone else.', { reason: 'ask-expired' });
    }

    if (decision === 'decline') {
      const written = await moveOn(askReference, 'declined', actor.uid);
      if (!written) throw errorWithCode('failed-precondition', 'That ask was already answered or stopped.', { reason: 'ask-closed' });
      return { ok: true, status: 'declined' };
    }

    // Accept: the hand-over with the asking leader's rights as they are now.
    let authority;
    try {
      const account = await readAccountForMemberUid(db, String(ask.createdByUid || ''));
      authority = { uid: ask.createdByUid, token: Object.assign({}, account.data, { memberId: account.id, memberName: account.data.memberName || account.id }) };
    } catch (_error) {
      await close(askReference, 'leader-changed');
      throw errorWithCode('failed-precondition', 'The leader who asked can no longer give this duty. Ask them about it.', { reason: 'leader-changed' });
    }
    const payload = { departmentId: ask.department, serviceId: ask.svcId, duty: ask.duty, replacementMemberUid: actor.uid };
    if (ask.requestId) Object.assign(payload, { requestId: ask.requestId, decision: 'approved' });
    else payload.expectedMemberName = String(ask.expectedMemberName || '');
    let tried = [];
    const within = {
      reference: askReference,
      verify: current => {
        const value = current && current.exists ? current.data() || {} : {};
        if (value.status !== 'asking' || value.askedUid !== actor.uid) {
          throw errorWithCode('failed-precondition', 'That ask was already answered or stopped.', { reason: 'ask-closed' });
        }
        tried = (Array.isArray(value.tried) ? value.tried : []).concat({ uid: value.askedUid, name: value.askedName, outcome: 'accepted', at: now() });
      },
      patch: () => ({ status: 'accepted', tried, closedAt: now(), updatedAt: now() })
    };
    let result;
    try {
      result = await workflows.resolveDutyAttention({ auth: authority, data: payload }, { within });
    } catch (error) {
      const reason = reasonOf(error);
      if (MEMBER_REASONS.has(reason)) await moveOn(askReference, 'could-not', actor.uid);
      else if (CLOSING_REASONS.has(reason)) await close(askReference, reason === 'cross-department' || reason === 'sign-in-required' ? 'leader-changed' : reason);
      throw error;
    }
    await tell('outcome', Object.assign({}, ask, { status: 'accepted', tried }));
    return { ok: true, status: 'accepted', memberName: result.memberName, requestStatus: result.requestStatus };
  }

  /* ---- the leader stops asking ---- */

  async function cancelCoverAsk(request) {
    const actor = requestActor(request);
    const data = inputData(request);
    const unknown = Object.keys(data).find(key => key !== 'askId');
    if (unknown) throw errorWithCode('invalid-argument', `Field is not allowed: ${unknown}.`);
    const askId = text(data.askId);
    if (!askId || askId.includes('/')) throw errorWithCode('invalid-argument', 'askId is required.');
    const askReference = asks().doc(askId);
    const at = now();
    let status = '';
    await db.runTransaction(async transaction => {
      const snapshot = await transaction.get(askReference);
      if (!snapshot.exists) throw errorWithCode('not-found', 'That ask was not found.', { reason: 'ask-missing' });
      const ask = snapshot.data() || {};
      if (!authz.isAdministrator(actor) && !authz.managesDepartment(actor, ask.department)) {
        throw errorWithCode('permission-denied', 'You do not lead that department.', { reason: 'cross-department' });
      }
      status = ask.status;
      if (ask.status !== 'asking') return;
      transaction.set(askReference, { status: 'canceled', closedAt: at, updatedAt: at, canceledByUid: actor.uid }, { merge: true });
      status = 'canceled';
    });
    return { ok: true, status };
  }

  /* ---- every 30 minutes: asks not answered in time move on ---- */

  async function expireCoverAsks() {
    const at = now();
    const snapshot = await asks().where('status', '==', 'asking').get();
    let moved = 0;
    for (const document of snapshot.docs) {
      const ask = document.data() || {};
      if (Number(ask.expiresAt || 0) > at) continue;
      try {
        if (await moveOn(asks().doc(document.id), 'timeout', String(ask.askedUid || ''))) moved += 1;
      } catch (error) {
        logger.error('cover: timeout failed', { ask: document.id, error: String(error && error.message || error) });
      }
    }
    logger.info('cover: timeouts done', { waiting: snapshot.docs.length, moved });
    return { moved };
  }

  return Object.freeze({ askToCover, answerCoverAsk, cancelCoverAsk, expireCoverAsks });
}

module.exports = { createCoverHandlers, askIdFor, expiryFor, ASK_MS, MAX_QUEUE };
