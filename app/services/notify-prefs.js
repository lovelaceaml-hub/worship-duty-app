/* The signed-in member's notification choices, in notifyPrefs/{memberId}:
   which kinds of alert they hear and when their duty reminder comes. The
   server (functions/notify-prefs.js) reads them before every push. The
   kinds and defaults are in lib/notify-prefs.js. */
import { fb, write } from '../firebase.js';
import { data, session, ui, feature, onMemberChange } from '../store.js';
import { renderSoon } from '../render.js';
import { notice } from '../ui/banners.js';
import { dutiesOf, upcoming } from '../lib/services.js';
import { canManageAnyDepartment, isAdmin } from './access.js';
import { normalizePrefs, typesFor } from '../lib/notify-prefs.js';

export const notifyPrefs = { owner: '', loading: false, saved: null, error: '' };

onMemberChange(() => Object.assign(notifyPrefs, { owner: '', loading: false, saved: null, error: '' }));

const memberId = () => (session.status === 'verified' && session.member && session.member.memberId) || '';

/* The current choices, read once per member. */
export function currentPrefs() {
  const id = memberId();
  if (id && notifyPrefs.owner !== id && !notifyPrefs.loading && fb.db) load(id);
  return normalizePrefs(notifyPrefs.owner === id ? notifyPrefs.saved : null);
}

async function load(id) {
  notifyPrefs.loading = true;
  try {
    const snapshot = await fb.getDoc(fb.doc(fb.db, 'notifyPrefs', id));
    if (memberId() !== id) return;
    Object.assign(notifyPrefs, { owner: id, saved: snapshot.exists() ? snapshot.data() : null, error: '' });
  } catch (error) {
    console.warn('Notification choices could not be read:', error);
    Object.assign(notifyPrefs, { owner: id, saved: null, error: 'Your notification choices could not be loaded.' });
  } finally {
    notifyPrefs.loading = false;
    renderSoon();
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

/* Save one change. Shown at once; put back if the save fails. */
export async function savePrefs(change) {
  const id = memberId();
  if (!id) return false;
  const before = notifyPrefs.saved;
  const next = Object.assign(normalizePrefs(before), change, { name: session.member.memberName, updatedAt: Date.now() });
  Object.assign(notifyPrefs, { owner: id, saved: next });
  renderSoon();
  try {
    await write(() => fb.setDoc(fb.doc(fb.db, 'notifyPrefs', id), next));
    return true;
  } catch (error) {
    if (memberId() === id) notifyPrefs.saved = before;
    notice('Your notification choice was not saved. Try again.', true);
    renderSoon();
    return false;
  }
}

/* What Settings shows this member. */
export function myNotifyTypes() {
  const presider = dutiesOf(ui.me, upcoming(data.services)).some(item => item.duty === 'Presider') ||
    ((data.rosters || {}).Worship || []).includes(ui.me);
  return typesFor({ presider, requests: feature('changeRequests'), reminders: feature('reminders'), songs: feature('songPicker') });
}

export const leadsRequests = () => isAdmin() || canManageAnyDepartment() || (data.settings || {}).schedulerName === ui.me;
