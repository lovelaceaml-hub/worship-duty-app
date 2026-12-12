/* Song lists (setlists/{service id}) and times sung (songStats/{song id}).
   Counting uses song-lib.js, the same code the Signal ingest uses, so a song
   marked sung here and one marked from Signal count the same way.

   A song list is "confirmed" when confirmedAt is at least updatedAt: any
   later change, from here or from Signal, moves updatedAt ahead of it. */
import { fb } from '../firebase.js';
import { draftOnly } from '../preview.js';
import { data, ui, session, onMemberChange } from '../store.js';
import { renderSoon } from '../render.js';
import { notice } from '../ui/banners.js';
import { planner } from './state.js';
import { canEdit, canManageSongs } from './access.js';
import { serviceId, isUpcoming, isInProgress, byStart } from '../lib/services.js';
import { todayISO } from '../lib/dates.js';

export function getSetlist(id) {
  if (draftOnly) {
    return planner.drafts.setlists[id] || planner.setlists[id] || data.setlists[id] || null;
  }
  return planner.setlists[id] || data.setlists[id] || null;
}

export function isDraftSetlist(id) {
  return draftOnly && !!planner.drafts.setlists[id];
}

const lib = () => window.SongLib;

/* Lists made on this device that the next snapshot may not include yet. */
const pending = {};
const creating = {};
let memberGeneration = 0;
const captureOwner = () => ({ generation: memberGeneration, uid: session.user?.uid });
const ownsCurrentSession = owner => !!owner.uid && owner.generation === memberGeneration && owner.uid === session.user?.uid;
let listenGeneration = 0;

onMemberChange(() => {
  memberGeneration += 1;
  listenGeneration += 1;
  stopListening.forEach(stop => stop());
  stopListening = [];
  planner.listening = false;
  planner.setlists = {};
  data.setlists = {};
  planner.stats = {};
  planner.loaded = { setlists: false, stats: false };
  planner.drafts = { setlists: {} };
  Object.keys(pending).forEach(id => delete pending[id]);
  Object.keys(creating).forEach(id => delete creating[id]);
});

function displayedSetlists(serverSetlists) {
  if (!draftOnly) return serverSetlists;
  return Object.assign({}, serverSetlists, planner.drafts.setlists);
}


/* Only signed-in members may read the song data. When either listener
   fails (the session ended), both stop, and the next time the planner is
   shown they start again. */
let stopListening = [];
export function listen() {
  if (planner.listening || !fb.db) return;
  planner.listening = true;
  const generation = ++listenGeneration;
  const stopped = message => error => {
    if (generation !== listenGeneration) return;
    console.warn(message, error);
    stopListening.forEach(stop => stop());
    stopListening = [];
    planner.listening = false;
  };
  stopListening = [
    fb.onSnapshot(fb.collection(fb.db, 'setlists'), snapshot => {
      if (generation !== listenGeneration) return;
      const setlists = {};
      snapshot.docs.forEach(doc => { setlists[doc.id] = doc.data(); });
      Object.keys(pending).forEach(id => { if (setlists[id]) delete pending[id]; else setlists[id] = pending[id]; });
      planner.setlists = displayedSetlists(setlists);
      planner.loaded.setlists = true;
      createMine();
      renderSoon();
    }, stopped('Song lists stopped updating:')),
    fb.onSnapshot(fb.collection(fb.db, 'songStats'), snapshot => {
      if (generation !== listenGeneration) return;
      const stats = {};
      snapshot.docs.forEach(doc => { stats[doc.id] = doc.data(); });
      planner.stats = stats;
      planner.loaded.stats = true;
      renderSoon();
    }, stopped('Song counts stopped updating:'))
  ];
}

function stamp(patch) {
  patch.updatedAt = Date.now();
  patch.updatedBy = ui.me || 'Someone';
  return patch;
}

function failed(message) {
  return error => {
    console.warn(message, error);
    notice(message + ' Check your connection and try again.', true);
  };
}

/* ---- the song list for one service ---- */

/* Make the list if it does not exist yet. The document is only created when
   it is truly missing, so opening a service never blanks a list someone
   else already filled. */
export function ensureSetlist(service, source = 'manual', { noService = false } = {}) {
  const id = serviceId(service);
  const existing = getSetlist(id);
  if (existing) {
    planner.setlists[id] = existing;
    return id;
  }
  if (draftOnly && !planner.loaded.setlists) return id;
  const setlist = stamp(Object.assign({
    id, date: service.date, worshipType: service.worship || 'Sabbath Day', serviceLabel: service.service,
    // Only the service's own Presider: a song editor who makes the list is not one.
    presider: (service.assignments || {}).Presider || '', notes: '', songs: [], status: 'planned', sungAt: null, source
  // A list made with "Plan another date" says whether its date has a
  // scheduled service; one without is counted at its own date
  // (functions/workflows.js recordSongHistory).
  }, source === 'manual' ? { noService } : {}));
  planner.setlists[id] = setlist;
  if (draftOnly) {
    planner.drafts.setlists[id] = setlist;
    renderSoon();
    return id;
  }
  pending[id] = setlist;
  const ref = fb.doc(fb.db, 'setlists', id);
  const owner = captureOwner();
  const creation = fb.runTransaction(fb.db, async transaction => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists() && ownsCurrentSession(owner)) {
      transaction.set(ref, planner.setlists[id] || setlist);
    }
  }).catch(error => {
    if (pending[id] === setlist) delete pending[id];
    if (ownsCurrentSession(owner)) failed('That service could not be opened for songs.')(error);
  }).finally(() => { if (creating[id] === creation) delete creating[id]; });
  creating[id] = creation;
  return id;
}

/* Every change to a list: wait for its creation, update it, or write it
   whole if the document went missing. A `quiet` change (who presides) is
   not a change to the songs, so it leaves updatedAt and a confirmation be. */
function change(id, patch, { quiet = false } = {}) {
  const setlist = planner.setlists[id];
  if (!setlist) return;
  if (patch.updatedAt == null && !quiet) stamp(patch); // a confirm stamps its own, equal to confirmedAt
  if (draftOnly) {
    const draft = Object.assign({}, setlist, patch, { songs: patch.songs || (setlist.songs || []).slice() });
    planner.drafts.setlists[id] = draft;
    planner.setlists[id] = draft;
    renderSoon();
    return;
  }
  Object.assign(setlist, patch);
  renderSoon();
  const ref = fb.doc(fb.db, 'setlists', id);
  const owner = captureOwner();
  // Another editor may have recreated the list after the failed update.
  // Recheck the document and session before restoring a missing list.
  const run = () => fb.updateDoc(ref, patch).catch(error => {
    if (String(error && error.code || '').replace(/^firestore\//, '') !== 'not-found') throw error;
    if (!ownsCurrentSession(owner)) throw error;
    return fb.runTransaction(fb.db, async transaction => {
      const snapshot = await transaction.get(ref);
      if (!ownsCurrentSession(owner)) return;
      if (snapshot.exists()) transaction.update(ref, patch);
      else transaction.set(ref, { ...setlist });
    });
  });
  const save = () => {
    if (!ownsCurrentSession(owner)) return;
    return run();
  };
  const writing = creating[id] ? creating[id].then(save) : save();
  writing?.catch(error => { if (ownsCurrentSession(owner)) failed('That change was not saved.')(error); });
}

export function addSong(id, songId) {
  const setlist = planner.setlists[id];
  if (setlist && canEdit(setlist)) change(id, { songs: (setlist.songs || []).concat(songId) });
}

/* Several songs at once (Little Assistant's suggestion), skipping any already
   on the list. Returns how many were added. */
export function addSongs(id, songIds) {
  const setlist = planner.setlists[id];
  if (!setlist || !canEdit(setlist)) return 0;
  const current = setlist.songs || [];
  const fresh = songIds.filter((songId, index) => planner.songById[songId] && !current.includes(songId) && songIds.indexOf(songId) === index);
  if (fresh.length) change(id, { songs: current.concat(fresh) });
  return fresh.length;
}

export function removeSong(id, index) {
  const setlist = planner.setlists[id];
  if (!setlist || !canEdit(setlist)) return;
  const songs = (setlist.songs || []).slice();
  if (!Number.isInteger(index) || index < 0 || index >= songs.length) return;
  const [removed] = songs.splice(index, 1);
  const patch = { songs };
  if (!songs.includes(removed)) {
    if (setlist.glorySong === removed) patch.glorySong = null;
    if (setlist.thanksSong === removed) patch.thanksSong = null;
  }
  change(id, patch);
}

export function moveSong(id, from, to) {
  const setlist = planner.setlists[id];
  const songs = setlist ? (setlist.songs || []).slice() : [];
  if (!setlist || !canEdit(setlist) || !Number.isInteger(from) || !Number.isInteger(to) ||
    from < 0 || from >= songs.length || to < 0 || to >= songs.length || from === to) return;
  // The song leaves its place and lands at `to`, so the others shift.
  songs.splice(to, 0, songs.splice(from, 1)[0]);
  change(id, { songs });
}

export function setSlot(id, slot, songId) {
  const setlist = planner.setlists[id];
  if (!setlist || !canEdit(setlist)) return;
  const patch = { [slot === 'glory' ? 'glorySong' : 'thanksSong']: songId };
  if (!(setlist.songs || []).includes(songId)) patch.songs = (setlist.songs || []).concat(songId);
  change(id, patch);
}

/* Take the Glory or Thanks song off the list. */
export function clearSlot(id, slot) {
  const setlist = planner.setlists[id];
  const field = slot === 'glory' ? 'glorySong' : 'thanksSong';
  const other = slot === 'glory' ? 'thanksSong' : 'glorySong';
  const songId = setlist && setlist[field];
  if (!songId || !canEdit(setlist)) return;
  const patch = { [field]: null };
  if (setlist[other] !== songId) patch.songs = (setlist.songs || []).filter(item => item !== songId);
  change(id, patch);
}

export function confirmSongs(id) {
  const setlist = planner.setlists[id];
  if (draftOnly || !setlist || !canEdit(setlist) || !(setlist.songs || []).length) return;
  const patch = stamp({ confirmedBy: ui.me });
  patch.confirmedAt = patch.updatedAt;
  change(id, patch);
}

export function isConfirmed(setlist) {
  return !!(setlist && setlist.confirmedAt && setlist.confirmedAt >= (setlist.updatedAt || 0));
}
export function changedSinceConfirmed(setlist) {
  return !!(setlist && setlist.confirmedAt && setlist.confirmedAt < (setlist.updatedAt || 0));
}

export async function deleteSetlist(id) {
  const setlist = planner.setlists[id];
  if (!setlist || !canEdit(setlist)) return;
  if (draftOnly) return;
  const owner = captureOwner();
  try {
    if (creating[id]) await creating[id];
    if (!ownsCurrentSession(owner) || !canEdit(setlist)) return;
    await fb.deleteDoc(fb.doc(fb.db, 'setlists', id));
  }
  catch (error) { if (ownsCurrentSession(owner)) failed('The song list was not deleted.')(error); }
}

/* ---- song history (song editors and administrators) ---- */

export async function addPastDate(songId, date) {
  if (draftOnly || !canManageSongs() || !validPastDate(date)) return false;
  const owner = captureOwner();
  try {
    const ref = fb.doc(fb.db, 'songStats', songId);
    return await fb.runTransaction(fb.db, async transaction => {
      const snapshot = await transaction.get(ref);
      if (!ownsCurrentSession(owner) || !canManageSongs()) return false;
      const current = snapshot.exists() ? { [songId]: snapshot.data() } : {};
      const doc = lib().applyBackfill(current, songId, date, { by: ui.me || 'Someone', markedAt: Date.now() });
      if (!doc) return 'exists';
      transaction.set(ref, doc, { merge: true });
      return 'saved';
    });
  } catch (error) {
    if (ownsCurrentSession(owner)) failed('The past date was not saved.')(error);
    return false;
  }
}

function validPastDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value > todayISO()) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export async function removePastEntry(songId, service) {
  if (draftOnly || !canManageSongs()) return;
  const owner = captureOwner();
  try {
    const ref = fb.doc(fb.db, 'songStats', songId);
    await fb.runTransaction(fb.db, async transaction => {
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists() || !ownsCurrentSession(owner) || !canManageSongs()) return;
      const result = lib().removeHistoryEntry({ [songId]: snapshot.data() }, songId, service);
      if (result.removed) transaction.delete(ref);
      else if (result.changed) transaction.set(ref, result.changed, { merge: true });
    });
  } catch (error) {
    if (ownsCurrentSession(owner)) failed('That entry was not removed.')(error);
  }
}

/* ---- services ---- */

/* A service stays current for three hours after it starts, so the runsheet
   works during it. The server counts a confirmed list as sung after that. */
export function current(service) { return isUpcoming(service) || isInProgress(service); }

export function myServices() {
  return data.services.filter(service => current(service) && (service.assignments || {}).Presider === ui.me).sort(byStart);
}

/* Each presider's own upcoming services get a song list as soon as they
   open the planner, so their name is on it before anyone picks songs. */
function createMine() {
  if (!planner.loaded.setlists || !ui.me) return;
  myServices().forEach(service => {
    const id = serviceId(service);
    const setlist = planner.setlists[id];
    if (!setlist) { ensureSetlist(service, 'schedule'); return; }
    if (setlist.presider !== ui.me && canEdit(setlist)) change(id, { presider: ui.me }, { quiet: true });
  });
}

export function totalTime(setlist) {
  return lib().totalDuration(lib().countedSongIds(setlist), planner.songById);
}
export function countedSongs(setlist) { return lib().countedSongIds(setlist); }
