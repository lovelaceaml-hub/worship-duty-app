/* coverAsks/{id}: an ask to cover a duty. Only the callables write it
   (functions/cover.js). The member asked reads it, and so do the leaders of
   its department and administrators; no one else does. */
import { after, before, beforeEach, describe, it } from 'node:test';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from 'firebase/firestore';
import { SVC, startRules, uidOf } from './harness.mjs';

let h;
before(async () => { h = await startRules(); });
after(() => h.cleanup());

const ID = SVC + '__Usher-Door';
const ask = (fields = {}) => Object.assign({
  id: ID, department: 'Usher Sisters', svcId: SVC, date: '2026-10-10', service: 'Morning', worship: 'Sabbath Day',
  duty: 'Usher Door', requestId: 'req-leah', requesterName: 'S. Leah', expectedMemberName: 'S. Leah', mode: 'next',
  queue: [{ uid: uidOf('S. Joanna'), name: 'S. Joanna' }], askedUid: uidOf('B. Caleb'), askedName: 'B. Caleb',
  askedAt: 1, expiresAt: 2, status: 'asking', tried: [], createdByUid: uidOf('S. Grace'), createdByName: 'S. Grace', createdAt: 1, updatedAt: 1
}, fields);
const WORSHIP_ID = SVC + '__Sermon';

beforeEach(() => h.reset({
  ['coverAsks/' + ID]: ask(),
  ['coverAsks/' + WORSHIP_ID]: ask({ id: WORSHIP_ID, department: 'Worship', duty: 'Sermon', askedUid: uidOf('S. Leah'), askedName: 'S. Leah' })
}));

const asks = who => collection(h.as(who), 'coverAsks');
const one = (who, id = ID) => doc(h.as(who), 'coverAsks', id);

describe('who reads asks to cover (app/services/cover.js)', () => {
  it('the member asked reads theirs, with the listener the app uses', async () => {
    await assertSucceeds(getDoc(one('B. Caleb')));
    await assertSucceeds(getDocs(query(asks('B. Caleb'), where('askedUid', '==', uidOf('B. Caleb')))));
    await assertSucceeds(getDocs(query(asks('S. Leah'), where('askedUid', '==', uidOf('S. Leah')))));
  });

  it('no other member reads them, even one waiting in the queue', async () => {
    await assertFails(getDoc(one('S. Joanna')));
    await assertFails(getDoc(one('B. Caleb', WORSHIP_ID)));
    await assertFails(getDocs(query(asks('S. Joanna'), where('askedUid', '==', uidOf('B. Caleb')))));
    await assertFails(getDocs(asks('S. Joanna')));
  });

  it('a department\'s leaders read its asks; not another department\'s', async () => {
    await assertSucceeds(getDoc(one('S. Grace')));
    await assertSucceeds(getDocs(query(asks('S. Grace'), where('department', 'in', ['Usher Sisters']))));
    await assertSucceeds(getDocs(query(asks('E. Joseph'), where('department', 'in', ['Worship', 'Media']))));
    await assertFails(getDoc(one('E. Joseph')));
    await assertFails(getDocs(query(asks('S. Grace'), where('department', 'in', ['Usher Sisters', 'Worship']))));
    await assertFails(getDocs(asks('S. Grace')));
  });

  it('an administrator reads all', async () => {
    await assertSucceeds(getDocs(asks('B. Adam')));
  });

  it('not a removed leader, a stale session, or anyone not signed in', async () => {
    await assertFails(getDocs(query(asks('S. Naomi'), where('department', 'in', ['Usher Sisters']))));
    await assertFails(getDoc(one('nobody')));
    await assertFails(getDoc(one('stranger')));
    await h.reset({ ['coverAsks/' + ID]: ask({ askedUid: uidOf('B. Isaac'), askedName: 'B. Isaac' }) });
    await assertFails(getDoc(one('B. Isaac')));
  });
});

describe('only the callables write asks to cover', () => {
  it('the member asked cannot accept, decline or delete it directly', async () => {
    await assertFails(updateDoc(one('B. Caleb'), { status: 'accepted' }));
    await assertFails(updateDoc(one('B. Caleb'), { status: 'declined' }));
    await assertFails(deleteDoc(one('B. Caleb')));
  });

  it('a leader or an administrator cannot write one directly either', async () => {
    await assertFails(setDoc(doc(h.as('S. Grace'), 'coverAsks', SVC + '__Usher-Back'), ask({ id: SVC + '__Usher-Back', duty: 'Usher Back' })));
    await assertFails(updateDoc(one('S. Grace'), { status: 'canceled' }));
    await assertFails(updateDoc(one('B. Adam'), { askedUid: uidOf('B. Adam') }));
    await assertFails(deleteDoc(one('B. Adam')));
  });

  it('no one asks themselves in', async () => {
    await assertFails(updateDoc(one('S. Joanna'), { askedUid: uidOf('S. Joanna') }));
    await assertFails(setDoc(doc(h.as('S. Joanna'), 'coverAsks', 'mine'), ask({ id: 'mine', askedUid: uidOf('S. Joanna') })));
  });
});
