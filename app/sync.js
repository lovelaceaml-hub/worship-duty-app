/* Live data. Each Firestore listener copies its documents into the store
   and asks for a redraw. The schedule is also saved on the device so the
   next start-up can show it at once, and offline. */
import { fb } from './firebase.js';
import { data, session, loaded, canonicalizeNames, canonicalizeService, canonicalizeRosters, saveCache } from './store.js';
import { renderSoon } from './render.js';
import { notice } from './ui/banners.js';
import { afterScheduleChange, afterDutySettings } from './services/notifications.js';
import { todayISO } from './lib/dates.js';
import { serviceId } from './lib/services.js';

function listen(path, apply, failed = () => {}) {
  const target = path.includes('/') ? fb.doc(fb.db, ...path.split('/')) : fb.collection(fb.db, path);
  return fb.onSnapshot(target, snapshot => { apply(snapshot); renderSoon(); },
    error => { console.warn('Listener stopped: ' + path, error); failed(); renderSoon(); });
}

/* The schedule, the department lists and who leads what. Only signed-in
   members read them, so this starts at sign-in (`on` true) and stops at
   sign-out. What this device has saved of the schedule stays, for offline
   viewing. A listener that failed starts again at the next sign-in. */
let dutyWatch = null;
export function watchDuties(on) {
  const uid = on && fb.db && session.user?.uid;
  if (uid && dutyWatch?.uid === uid && !dutyWatch.failed) return;
  dutyWatch?.stop.forEach(stop => stop());
  dutyWatch = null;
  if (!uid) {
    data.rosters = {};
    data.leaderConfig = null;
    loaded.schedule = false;
    loaded.rosters = false;
    return;
  }
  const watch = { uid, failed: false, stop: [] };
  dutyWatch = watch;
  const failed = () => { watch.failed = true; };
  watch.stop.push(watchSchedule(() => dutyWatch === watch, failed));
  watch.stop.push(listen('app/departments', snapshot => {
    data.rosters = snapshot.exists() ? (snapshot.data().map || {}) : {};
    canonicalizeRosters();
    loaded.rosters = true;
  }, failed));
  watch.stop.push(listen('app/leaderConfig', snapshot => {
    data.leaderConfig = snapshot.exists() ? snapshot.data() : null;
  }, failed));
}

/* Services by document id. A snapshot after the first carries only the
   services that changed, so only those are read and respelled. */
function watchSchedule(current, failed) {
  const services = new Map();
  let seen = false;
  let lastFromCache = false;
  return fb.onSnapshot(fb.collection(fb.db, 'schedule'), { includeMetadataChanges: true }, snapshot => {
    if (!current()) return;
    const fromCache = snapshot.metadata?.fromCache === true;
    const changes = snapshot.docChanges();
    const sourceChanged = !seen || fromCache !== lastFromCache;
    if (!changes.length && !sourceChanged) return;
    changes.forEach(change => {
      if (change.type === 'removed') services.delete(change.doc.id);
      else services.set(change.doc.id, canonicalizeService(change.doc.data()));
    });
    const received = Array.from(services.values());
    if (fromCache) {
      const merged = new Map(data.services.map(service => [serviceId(service), service]));
      received.forEach(service => merged.set(serviceId(service), service));
      data.services = Array.from(merged.values());
    } else {
      data.services = received;
      saveCache();
    }
    seen = true;
    lastFromCache = fromCache;
    loaded.schedule = true;
    afterScheduleChange(!fromCache);
    renderSoon();
  }, error => {
    if (!current()) return;
    failed();
    afterScheduleChange(false);
    console.warn('Schedule listener stopped:', error);
    notice('The shared schedule could not be reached. Showing the copy saved on this device.', true);
    renderSoon();
  });
}

/* What the sign-in screen needs: the names to choose from, the settings and
   the spelling corrections. */
export function startSync() {
  listen('app/members', snapshot => {
    data.members = snapshot.exists() ? (snapshot.data().list || []) : [];
    canonicalizeNames();
    loaded.members = true;
  });
  // Settled either way, so the passcode screen does not wait for ever.
  listen('app/settings', snapshot => {
    data.settings = snapshot.exists() ? snapshot.data() : {};
    loaded.settings = true;
    saveCache();
    afterDutySettings();
  }, () => { loaded.settings = true; afterDutySettings(); });
  listen('app/nameMap', snapshot => {
    data.nameMap = snapshot.exists() ? (snapshot.data().map || {}) : {};
    canonicalizeNames();
  });
}

/* Song lists from today on, for the song status on My Duties. Only signed-in
   members may read them, so this starts at sign-in (`on` true) and stops at
   sign-out; a listener that failed starts again at the next sign-in. */
let setlistWatch = null;
export function watchSetlists(on) {
  const uid = on && fb.db && session.user?.uid;
  if (uid && setlistWatch?.uid === uid) return;
  setlistWatch?.stop();
  setlistWatch = null;
  data.setlists = {};
  if (!uid) return;

  // View as retains the real sign-in and its read-only schedule. Only an
  // actual change of sign-in should discard this subscription.
  const watch = { uid };
  setlistWatch = watch;
  watch.stop = fb.onSnapshot(fb.query(fb.collection(fb.db, 'setlists'), fb.where('date', '>=', todayISO())), snapshot => {
    if (setlistWatch !== watch) return;
    data.setlists = Object.fromEntries(snapshot.docs.map(doc => [doc.id, doc.data()]));
    renderSoon();
  }, error => {
    if (setlistWatch !== watch) return;
    console.warn('Setlist listener stopped:', error);
    setlistWatch = null;
    data.setlists = {};
    renderSoon();
  });
}
