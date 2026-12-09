/* Song lists (setlists/{service id}) and times sung (songStats/{song id}).
   Counting uses song-lib.js, the same code the Signal ingest uses, so a song
   marked sung here and one marked from Signal count the same way.

   A song list is "confirmed" when confirmedAt is at least updatedAt: any
   later change, from here or from Signal, moves updatedAt ahead of it. */
import { fb } from '../firebase.js';
import { draftOnly } from '../preview.js';
import { data, ui, onMemberChange } from '../store.js';
import { renderSoon } from '../render.js';
import { notice } from '../ui/banners.js';
import { planner } from './state.js';
import { canEdit } from './access.js';
import { serviceId, isUpcoming, isInProgress, byStart } from '../lib/services.js';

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
let listenGeneration = 0;

onMemberChange(() => {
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
  creating[id] = fb.runTransaction(fb.db, async transaction => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) transaction.set(ref, planner.setlists[id] || setlist);
  }).catch(error => {
    delete pending[id];
    failed('That service could not be opened for songs.')(error);
  }).finally(() => { delete creating[id]; });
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
  // A missing list may have been recreated between the failed update and
  // the retry. Check again inside the transaction before writing a full list.
  const run = () => fb.updateDoc(ref, patch).catch(error => {
    if (String(error && error.code || '').replace(/^firestore\//, '') !== 'not-found') throw error;
    return fb.runTransaction(fb.db, async transaction => {
      const snapshot = await transaction.get(ref);
      if (snapshot.exists()) transaction.update(ref, patch);
      else transaction.set(ref, { ...setlist });
    });
  });
  (creating[id] ? creating[id].then(run) : run()).catch(failed('That change was not saved.'));
}

export function addSong(id, songId) {
  const setlist = planner.setlists[id];
  if (setlist && canEdit(setlist)) change(id, { songs: (setlist.songs || []).concat(songId) });
}

export function removeSong(id, index) {
  const setlist = planner.setlists[id];
  if (!setlist || !canEdit(setlist)) return;
  const songs = (setlist.songs || []).slice();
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
  if (!setlist || !canEdit(setlist) || to < 0 || to >= songs.length) return;
  [songs[from], songs[to]] = [songs[to], songs[from]];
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
  try { await fb.deleteDoc(fb.doc(fb.db, 'setlists', id)); }
  catch (error) { failed('The song list was not deleted.')(error); }
}

/* ---- song history (song editors and administrators) ---- */

export async function addPastDate(songId, date) {
  if (draftOnly) return false;
  const changeBy = { by: ui.me || 'Someone', markedAt: Date.now() };
  try {
    const ref = fb.doc(fb.db, 'songStats', songId);
    await fb.runTransaction(fb.db, async transaction => {
      const snapshot = await transaction.get(ref);
      const doc = lib().applyBackfill({ [songId]: snapshot.data() }, songId, date, changeBy);
      if (doc) transaction.set(ref, doc, { merge: true });
    });
    return true;
  } catch (error) {
    failed('The past date was not saved.')(error);
    return false;
  }
}

export async function removePastEntry(songId, service) {
  if (draftOnly) return;
  try {
    const ref = fb.doc(fb.db, 'songStats', songId);
    await fb.runTransaction(fb.db, async transaction => {
      const snapshot = await transaction.get(ref);
      const result = lib().removeHistoryEntry({ [songId]: snapshot.data() }, songId, service);
      if (result.removed) transaction.delete(ref);
      else if (result.changed) transaction.set(ref, result.changed);
    });
  } catch (error) {
    failed('That entry was not removed.')(error);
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
