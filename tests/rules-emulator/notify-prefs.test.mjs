/* A member's own notification choices (notifyPrefs/{memberId}, written from
   Settings by app/services/notify-prefs.js): only that member, in their own
   name, with nothing but the choices in it. */
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';
import { startRules } from './harness.mjs';

let h;
before(async () => { h = await startRules(); });
after(() => h.cleanup());
beforeEach(() => h.reset({ 'notifyPrefs/B. Levi': { name: 'B. Levi', newDuty: true, updatedAt: 1 } }));

const prefs = (who, id) => doc(h.as(who), 'notifyPrefs', id);
const choices = (name, extra = {}) => Object.assign({
  name, newDuty: true, reminder: false, dutyChanges: true, requests: true, songs: false, reminderTime: 'morningOf', updatedAt: Date.now()
}, extra);

describe('notification choices (app/services/notify-prefs.js)', () => {
  it('a member saves and reads their own', async () => {
    await assertSucceeds(setDoc(prefs('S. Leah', 'S. Leah'), choices('S. Leah')));
    await assertSucceeds(getDoc(prefs('S. Leah', 'S. Leah')));
    await assertSucceeds(updateDoc(prefs('B. Levi', 'B. Levi'), { reminderTime: 'dayBefore', updatedAt: 2 }));
  });

  it('not someone else\'s, nor in someone else\'s name', async () => {
    await assertFails(setDoc(prefs('S. Leah', 'B. Levi'), choices('B. Levi')));
    await assertFails(setDoc(prefs('S. Leah', 'B. Levi'), choices('S. Leah')));
    await assertFails(setDoc(prefs('S. Leah', 'S. Leah'), choices('B. Levi')));
    await assertFails(getDoc(prefs('S. Leah', 'B. Levi')));
    await assertFails(updateDoc(prefs('S. Leah', 'B. Levi'), { newDuty: false }));
  });

  it('only the choices, each of its kind', async () => {
    await assertFails(setDoc(prefs('S. Leah', 'S. Leah'), choices('S. Leah', { topics: ['all'] })));
    await assertFails(setDoc(prefs('S. Leah', 'S. Leah'), choices('S. Leah', { newDuty: 'yes' })));
    await assertFails(setDoc(prefs('S. Leah', 'S. Leah'), choices('S. Leah', { reminderTime: 'midnight' })));
    await assertFails(setDoc(prefs('S. Leah', 'S. Leah'), choices('S. Leah', { updatedAt: 'now' })));
  });

  it('no one signed out, with a stale session, or listing them all; no one deletes them', async () => {
    await assertFails(setDoc(prefs('nobody', 'S. Leah'), choices('S. Leah')));
    await assertFails(setDoc(prefs('B. Isaac', 'B. Isaac'), choices('B. Isaac')));
    await assertFails(getDocs(collection(h.as('B. Adam'), 'notifyPrefs')));
    await assertFails(deleteDoc(prefs('B. Levi', 'B. Levi')));
    assert.ok(true);
  });
});
