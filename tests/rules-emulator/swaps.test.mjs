/* requests/{id} with type 'swap': a member asks a named teammate to take a
   duty they hold (app/services/swaps.js sendSwap), optionally for one of
   the teammate's own duties; only that teammate accepts or declines it;
   only the member who asked cancels it, until a leader approves; leaders
   read their departments' swaps and answer through resolveDutyAttention. */
import { after, before, beforeEach, describe, it } from 'node:test';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from 'firebase/firestore';
import { EVENING, SERVICES, SVC, startRules, uidOf } from './harness.mjs';

let h;
before(async () => { h = await startRules(); });
after(() => h.cleanup());

const NAOMI = 'departments/Usher Sisters/members/' + uidOf('S. Naomi');
const naomi = { memberUid: uidOf('S. Naomi'), memberName: 'S. Naomi', departmentId: 'Usher Sisters', status: 'active' };
const withNaomi = (extra = {}) => Object.assign({ [NAOMI]: naomi }, extra);
beforeEach(() => h.reset(withNaomi()));

/* A swap as sendSwap writes it: S. Leah asks S. Naomi to take Usher Door. */
function swap(fields = {}) {
  const service = SERVICES[fields.svcId || SVC];
  const createdAt = fields.createdAt || 1790000000000;
  return Object.assign({
    id: 'swap_' + (fields.svcId || SVC) + '_usher-door_' + createdAt, type: 'swap',
    name: 'S. Leah', memberId: 'S. Leah', requesterUid: uidOf('S. Leah'), svcId: SVC,
    date: service.date, service: service.service, worship: service.worship,
    duty: 'Usher Door', department: 'Usher Sisters', note: '', status: 'pending', createdAt,
    partnerName: 'S. Naomi', partnerUid: uidOf('S. Naomi'),
    returnSvcId: '', returnDate: '', returnService: '', returnDuty: ''
  }, fields);
}
const back = (svcId, duty) => ({ returnSvcId: svcId, returnDate: SERVICES[svcId].date, returnService: SERVICES[svcId].service, returnDuty: duty });
const send = (who, data) => setDoc(doc(h.as(who), 'requests', data.id), data);
const stored = (fields = {}) => Object.assign(swap({ id: 'swap-1' }), fields);
const ref = (who, id = 'swap-1') => doc(h.as(who), 'requests', id);

describe('sending a swap', () => {
  it('a member asks a teammate to take a duty they hold', async () => {
    await assertSucceeds(send('S. Leah', swap()));
  });

  it('for one of the teammate\'s duties in return, in the same or another service', async () => {
    await assertSucceeds(send('S. Leah', swap(back(SVC, 'Usher Front'))));
    await assertSucceeds(send('S. Leah', swap(Object.assign({ createdAt: 1790000000002 }, back(EVENING, 'Usher Door')))));
  });

  it('not for a duty in return the teammate does not hold, of another department, or the same duty', async () => {
    await assertFails(send('S. Leah', swap(back(SVC, 'Usher Back'))));
    await assertFails(send('S. Leah', swap(back(SVC, 'Media Booth #2'))));
    await assertFails(send('S. Leah', swap(back(SVC, 'Usher Door'))));
    await assertFails(send('S. Leah', swap(Object.assign(back(EVENING, 'Usher Door'), { returnDate: '2026-10-07' }))));
    await assertFails(send('S. Leah', swap({ returnSvcId: EVENING })), 'a service without a duty');
  });

  it('only to a teammate in the department, by their profile there', async () => {
    await h.reset();
    await assertFails(send('S. Leah', swap()));
    await h.reset(withNaomi());
    await assertFails(send('S. Leah', swap({ partnerName: 'S. Grace' })));
    await assertFails(send('S. Leah', swap({ partnerUid: uidOf('B. Levi'), partnerName: 'B. Levi' })));
    await assertFails(send('S. Leah', swap({ partnerUid: uidOf('S. Leah'), partnerName: 'S. Leah' })));
  });

  it('only for the member\'s own duty, in their own name', async () => {
    await assertFails(send('S. Leah', swap({ duty: 'Usher Front' })));
    await assertFails(send('B. Levi', swap()));
    await assertFails(send('B. Levi', swap({ requesterUid: uidOf('B. Levi') })));
    await assertFails(send('S. Naomi', swap({ name: 'S. Naomi', memberId: 'S. Naomi', requesterUid: uidOf('S. Naomi') })));
  });

  it('pending, of type swap, with the service\'s own date, and nothing extra', async () => {
    await assertFails(send('S. Leah', swap({ status: 'accepted' })));
    await assertFails(send('S. Leah', swap({ type: 'change' })));
    await assertFails(send('S. Leah', swap({ date: '2026-10-11' })));
    await assertFails(send('S. Leah', swap({ note: 'x'.repeat(501) })));
    await assertFails(send('S. Leah', swap({ approvedBy: 'S. Grace' })));
    await assertFails(setDoc(doc(h.as('S. Leah'), 'requests', 'another-id'), swap()));
  });

  it('not without a current member session', async () => {
    await assertFails(send('nobody', swap()));
    await assertFails(send('stranger', swap()));
  });
});

describe('who reads swaps', () => {
  beforeEach(() => h.reset(withNaomi({ 'requests/swap-1': stored() })));

  it('the member who asked, the teammate named, and the department\'s leaders', async () => {
    await assertSucceeds(getDoc(ref('S. Leah')));
    await assertSucceeds(getDoc(ref('S. Naomi')));
    await assertSucceeds(getDoc(ref('S. Grace')));
    await assertSucceeds(getDocs(query(collection(h.as('S. Naomi'), 'requests'), where('partnerUid', '==', uidOf('S. Naomi')))));
    await assertSucceeds(getDocs(query(collection(h.as('S. Grace'), 'requests'), where('department', 'in', ['Usher Sisters']))));
  });

  it('no one else', async () => {
    await assertFails(getDoc(ref('B. Levi')));
    await assertFails(getDocs(query(collection(h.as('B. Levi'), 'requests'), where('partnerUid', '==', uidOf('S. Naomi')))));
    await assertFails(getDoc(ref('E. Joseph')));
    await assertFails(getDoc(ref('nobody')));
  });
});

describe('answering and cancelling', () => {
  it('the teammate accepts or declines a pending swap, and changes nothing else', async () => {
    await h.reset(withNaomi({ 'requests/swap-1': stored() }));
    await assertFails(updateDoc(ref('S. Naomi'), { status: 'accepted', note: 'Sure' }));
    await assertFails(updateDoc(ref('S. Naomi'), { status: 'approved' }));
    await assertSucceeds(updateDoc(ref('S. Naomi'), { status: 'accepted', updatedAt: Date.now() }));
    await h.reset(withNaomi({ 'requests/swap-1': stored() }));
    await assertSucceeds(updateDoc(ref('S. Naomi'), { status: 'partner-declined', updatedAt: Date.now() }));
  });

  it('no one else answers for the teammate, and an accepted swap is not answered again', async () => {
    await h.reset(withNaomi({ 'requests/swap-1': stored() }));
    await assertFails(updateDoc(ref('S. Leah'), { status: 'accepted' }));
    await assertFails(updateDoc(ref('S. Grace'), { status: 'accepted' }));
    await assertFails(updateDoc(ref('B. Adam'), { status: 'accepted' }));
    await h.reset(withNaomi({ 'requests/swap-1': stored({ status: 'accepted' }) }));
    await assertFails(updateDoc(ref('S. Naomi'), { status: 'partner-declined' }));
  });

  it('the member who asked cancels it while it waits for the teammate or the leader', async () => {
    for (const status of ['pending', 'accepted']) {
      await h.reset(withNaomi({ 'requests/swap-1': stored({ status }) }));
      await assertFails(updateDoc(ref('S. Naomi'), { status: 'withdrawn' }), status);
      await assertSucceeds(updateDoc(ref('S. Leah'), { status: 'withdrawn', updatedAt: Date.now() }), status);
    }
  });

  it('not once a leader answered, and a change request still only while pending', async () => {
    for (const status of ['approved', 'declined', 'partner-declined']) {
      await h.reset(withNaomi({ 'requests/swap-1': stored({ status }) }));
      await assertFails(updateDoc(ref('S. Leah'), { status: 'withdrawn' }), status);
    }
    await h.reset(withNaomi({ 'requests/req-x': Object.assign(stored({ status: 'accepted' }), { id: 'req-x', type: 'change' }) }));
    await assertFails(updateDoc(ref('S. Leah', 'req-x'), { status: 'withdrawn' }));
  });

  it('leaders approve through the server; no one deletes a swap', async () => {
    await h.reset(withNaomi({ 'requests/swap-1': stored({ status: 'accepted' }) }));
    await assertFails(updateDoc(ref('S. Grace'), { status: 'approved' }));
    await assertFails(updateDoc(ref('B. Adam'), { status: 'approved' }));
    await assertFails(deleteDoc(ref('S. Leah')));
    await assertFails(deleteDoc(ref('S. Naomi')));
  });
});
