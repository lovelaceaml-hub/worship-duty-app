/* The signed-in member's notification choices, in notifyPrefs/{memberId}:
   which kinds of alert they hear and when their duty reminder comes. The
   server (functions/notify-prefs.js) reads them before every push. The
   kinds and defaults are in lib/notify-prefs.js. */
import { fb, write } from '../firebase.js';
import { data, session, ui, feature, memberSignal, onMemberChange } from '../store.js';
import { renderSoon } from '../render.js';
import { notice } from '../ui/banners.js';
import { dutiesOf, upcoming } from '../lib/services.js';
import { canManageAnyDepartment, isAdmin } from './access.js';
import { normalizePrefs, preferenceRecord, typesFor } from '../lib/notify-prefs.js';

export const notifyPrefs = { owner: '', loading: false, saved: null, error: '' };

let pending = [];
let lastSave = Promise.resolve();

onMemberChange(() => {
  pending = [];
  lastSave = Promise.resolve();
  Object.assign(notifyPrefs, { owner: '', loading: false, saved: null, error: '' });
});

const memberId = () => (session.status === 'verified' && !session.member?.viewOnly && session.member?.memberId) || '';

/* The current choices, read once per member. */
export function currentPrefs() {
  const id = memberId();
  if (id && notifyPrefs.owner !== id && !notifyPrefs.loading && fb.db) load(id);
  return Object.assign(normalizePrefs(notifyPrefs.owner === id ? notifyPrefs.saved : null), ...pending);
}

async function load(id) {
  const signal = memberSignal();
  notifyPrefs.loading = true;
  try {
    const snapshot = await fb.getDoc(fb.doc(fb.db, 'notifyPrefs', id));
    if (signal.aborted || memberId() !== id) return;
    Object.assign(notifyPrefs, { owner: id, saved: snapshot.exists() ? snapshot.data() : null, error: '' });
  } catch (error) {
    if (signal.aborted || memberId() !== id) return;
    console.warn('Notification choices could not be read:', error);
    Object.assign(notifyPrefs, { owner: id, saved: null, error: 'Your notification choices could not be loaded.' });
  } finally {
    if (!signal.aborted) {
      notifyPrefs.loading = false;
      renderSoon();
    }
  }
  if (memberId() === id) loadedListeners.forEach(listener => { try { listener(); } catch (error) { console.warn(error); } });
}

/* Whether this member's saved choices have been read (or could not be,
   which falls back to the defaults). */
export function prefsKnown() {
  const id = memberId();
  return !id || !fb.db || notifyPrefs.owner === id;
}

/* Run after a member's choices are read (the device's own reminder check
   waits for them). */
const loadedListeners = [];
export function onPrefsLoaded(listener) { loadedListeners.push(listener); }

/* Whether the member wants this kind, for the alerts this device shows
   itself when the server cannot reach it. */
export function wantsNotification(type) {
  return currentPrefs()[type] === true;
}

/* Display queued choices immediately. Save them in order against the
   current document so another device's choices survive a stale screen. */
export function savePrefs(change) {
  const id = memberId();
  if (!id || notifyPrefs.loading) return Promise.resolve(false);
  const signal = memberSignal();
  const name = session.member.memberName;
  pending.push(change);
  renderSoon();
  lastSave = lastSave.then(async () => {
    if (signal.aborted) return false;
    try {
      const saved = await write(() => fb.runTransaction(fb.db, async transaction => {
        const ref = fb.doc(fb.db, 'notifyPrefs', id);
        const snapshot = await transaction.get(ref);
        if (signal.aborted) throw new Error('Sign-in changed.');
        const next = preferenceRecord(snapshot.data(), change, name);
        transaction.set(ref, next);
        return next;
      }));
      if (signal.aborted) return false;
      Object.assign(notifyPrefs, { owner: id, saved, error: '' });
      return true;
    } catch (error) {
      if (!signal.aborted) notice('Your notification choice was not saved. Try again.', true);
      return false;
    } finally {
      if (!signal.aborted) {
        pending.shift();
        renderSoon();
      }
    }
  });
  return lastSave;
}

/* What Settings shows this member. */
export function myNotifyTypes() {
  const presider = dutiesOf(ui.me, upcoming(data.services)).some(item => item.duty === 'Presider') ||
    ((data.rosters || {}).Worship || []).includes(ui.me);
  return typesFor({ presider, requests: feature('changeRequests'), reminders: feature('reminders'), songs: feature('songPicker') });
}

export const leadsRequests = () => isAdmin() || canManageAnyDepartment() || (data.settings || {}).schedulerName === ui.me;
