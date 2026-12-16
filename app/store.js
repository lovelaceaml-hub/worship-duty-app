/* Everything the app knows, in one place. Modules read and change these
   objects directly; a change on screen is followed by render() or
   renderSoon() from render.js.

   data     shared records loaded from Firestore
   session  who is signed in
   ui       what this device is showing
   loaded   which shared records have arrived */
import { draftOnly } from './preview.js';
import { featureOn } from './config/features.js';
import { canonicalName, displayName } from './lib/names.js';
import { addDays, todayISO } from './lib/dates.js';
import { useOkPairs } from './lib/conflicts.js';
import { useManualOnly } from './lib/manual-only.js';

export const data = {
  members: [],          // app/members.list, every member name
  services: [],         // schedule/*
  settings: {},         // app/settings (features, sitePinHash, schedulerName, sheetUrl)
  rosters: {},          // app/departments.map, department name -> member names
  leaderConfig: null,   // app/leaderConfig, who leads what (see permissions.js)
  nameMap: {},          // app/nameMap.map, old spelling -> current spelling
  requests: [],         // requests/* this member may see (change requests)
  swaps: [],            // requests/* with type 'swap' this member may see (services/swaps.js)
  setlists: {}          // setlists/* from today on, for the song status on My Duties
};

// The double-duty rule reads the always-OK pairs from the live settings.
useOkPairs(() => (data.settings || {}).okPairs || []);
useManualOnly(() => (data.settings || {}).manualOnly || {});

export const session = {
  status: 'loading',    // 'loading', 'offline' (Firebase out of reach), 'signedOut', 'forced' (must change PIN), 'verified'
  user: null,           // Firebase user
  member: null          // verified claims: memberId, memberName, roles, departments
};

export const loaded = { schedule: false, members: false, settings: false, rosters: false, requests: false };

export const ui = {
  tab: 'schedule',      // my (My Duty, and the account views), schedule, songs, manage
  account: '',          // '', 'availability', 'settings' (views opened from the side menu)
  manage: '',           // Manage page ('' until picked: home, or the duties of a leader's only department)
  manageBack: '',       // where a Manage page's back button goes ('home', or '' for its department)
  manageScope: '',      // Manage home: 'mine' or 'all' departments, for administrators
  manageDepartment: '', // department picked in Manage ('All' for administrators)
  departmentView: null, // { department, uid } while a member's profile is open
  me: '',               // signed-in member name
  banners: [],          // [{ text, alert }]
  expanded: {},         // open cards and lists, by key
  // My Duty and Schedule (screens/schedule): Week or Month
  // ('' for the device's choice), the week or month paged to ('' follows the
  // next service), the day picked in the month strip, the departments picked
  // (null for the member's own), My Duty's "Show all", the Filter open, and
  // the service whose page is open.
  // time is the service picked on that day (its serviceId), '' for none.
  schedule: { mode: '', week: '', month: '', date: '', departments: null, time: '', filters: false, detail: '', cantPick: '' },
  // Manage, month plan: the month shown and the service whose details are
  // open; Fill's proposals ('serviceId|duty' -> { memberUid, memberName })
  // with the { department, month } they belong to, the duties Fill could not
  // fill ('serviceId|duty' -> reason, see lib/fill.js) and the ones the last
  // save skipped (-> { reason, memberName }); single duties being saved
  // (-> the name going on); Fill reading the lists (filling) and what to
  // scroll to after a redraw. See services/planner.js.
  plan: { month: '', open: '', filter: 'all', query: '', service: '', member: '', row: '', proposals: {}, scope: null, unfilled: {}, skipped: {}, saving: {}, busy: false, filling: false, scroll: false, scrollTo: '', adding: false, fillMode: '' },
  accountFrom: null,    // { tab, account } the Tasks view was opened from, so leaving it returns there
  manageFeature: 0,     // index of the Manage home feature slide being shown
  manageSort: '',       // how Manage home lists departments ('' = the first sort)
  departmentMenu: '',   // the department whose menu is open on Manage home
  manageReturn: null,   // { section, month, serviceId } when opening a service from Checks
  checksFocus: '',      // service link to restore after returning from its month-plan details
  scheduleReturn: null, // Schedule view and tab to restore after editing one service
  scheduleFocus: '',    // exact Schedule edit link to focus after returning
  // Unsaved member edits. Each names its owner (the member's name), and a
  // screen drops a draft whose owner is not the member signed in now.
  requestDraft: null,   // { owner, key, note, busy } while a member writes a change request
  availabilityDraft: null, // { owner, availability } while a member edits their availability
  availabilityChanged: false,
  songService: null,    // service id the Presider planner should open
  songNav: false,       // one render after an explicit move into the planner
  songSuggestion: null, // song ids Little Assistant suggested for songService
  signIn: { member: '', busy: false, error: '' },
  sitePinError: ''
};

/* What one member left on the screen: drafts, open cards, Manage's place
   and proposals, banners, the song planner's place. It is cleared when the
   member signs out or a different member signs in, so nothing carries over
   on a shared device. Modules with their own member state register a reset
   with onMemberChange(). */
const fresh = structuredClone(ui);
const resets = [];
// One lifetime per member view, including View as and returning to the
// same account. An old asynchronous result must never own the new view.
let lifetime = new AbortController();
export const memberSignal = () => lifetime.signal;

export function onMemberChange(reset) { resets.push(reset); }

export function forgetMemberState() {
  lifetime.abort();
  lifetime = new AbortController();
  Object.keys(fresh).forEach(key => { ui[key] = structuredClone(fresh[key]); });
  resets.forEach(reset => {
    try { reset(); } catch (error) { console.warn('A reset failed:', error); }
  });
}

const unavailableInPreview = new Set(['changeRequests', 'swaps', 'calendarExport', 'reminders']);
export const feature = id => (draftOnly && id === 'songPicker') || (!(draftOnly && unavailableInPreview.has(id)) && featureOn(data.settings, id));
export const canonical = name => canonicalName(name, data.nameMap);
export const nameOf = name => displayName(name, data.members);

/* ---- device storage ---- */

const storage = () => draftOnly ? sessionStorage : localStorage;

export function readJSON(key, fallback) {
  try {
    const value = JSON.parse(storage().getItem(key));
    return value == null ? fallback : value;
  } catch (_error) {
    return fallback;
  }
}
export function writeJSON(key, value) {
  try { storage().setItem(key, JSON.stringify(value)); } catch (_error) { /* storage full or blocked */ }
}
/* The My Duty tab is in front: the member's own duty list, not a
   service's page or an account view. */
export function onMyDuties() {
  return !!ui.me && ui.tab === 'my' && !ui.account && !ui.schedule.detail;
}

export function readText(key, fallback = '') {
  try { return storage().getItem(key) ?? fallback; } catch (_error) { return fallback; }
}
export function writeText(key, value) {
  try {
    if (value == null) storage().removeItem(key);
    else storage().setItem(key, String(value));
  } catch (_error) { /* storage blocked */ }
}

/* The last schedule this device saw, painted at start-up before Firestore
   answers, and shown when the device is offline. It keeps the services
   from two months back on (the Schedule and My Duties need no older ones),
   and is written at most every few seconds, since every live update calls
   saveCache(), and at once with { now: true } (the page is closing). */
const CACHE_KEY = 'wds-cache-v1';
const CACHE_DAYS = 62;
let saving = null;
export function saveCache({ now = false } = {}) {
  if (now) {
    if (!saving) return;
    clearTimeout(saving);
  } else if (saving) return;
  else {
    saving = setTimeout(() => saveCache({ now: true }), 2000);
    return;
  }
  saving = null;
  const from = addDays(todayISO(), -CACHE_DAYS);
  writeJSON(CACHE_KEY, { services: data.services.filter(service => !(service.date < from)), members: data.members, nameMap: data.nameMap, settings: {
    features: data.settings.features || {}, sitePinHash: data.settings.sitePinHash || ''
  } });
}
export function loadCache() {
  const cached = readJSON(CACHE_KEY, null);
  if (!cached || !Array.isArray(cached.services)) return false;
  data.services = cached.services;
  data.members = Array.isArray(cached.members) ? cached.members : [];
  data.nameMap = cached.nameMap || {};
  data.settings = cached.settings || {};
  return true;
}

/* One service's names in the current spelling. Returns the service. */
export function canonicalizeService(service) {
  const assignments = service.assignments || {};
  Object.keys(assignments).forEach(duty => { assignments[duty] = canonical(assignments[duty]); });
  if (service.conflictOk) {
    const merged = {};
    Object.entries(service.conflictOk).forEach(([name, duties]) => {
      const key = canonical(name);
      merged[key] = (merged[key] || []).concat(duties || []);
    });
    service.conflictOk = merged;
  }
  return service;
}

export function canonicalizeRosters() {
  Object.keys(data.rosters).forEach(department => {
    data.rosters[department] = Array.from(new Set((data.rosters[department] || []).map(canonical).filter(Boolean))).sort();
  });
}

/* Apply the current name map to every stored name so duties, rosters and
   requests all use one spelling. */
export function canonicalizeNames() {
  data.members = Array.from(new Set(data.members.map(canonical).filter(Boolean)));
  data.services.forEach(canonicalizeService);
  canonicalizeRosters();
  data.requests.forEach(request => { request.name = canonical(request.name); });
  data.swaps.forEach(swap => { swap.name = canonical(swap.name); swap.partnerName = canonical(swap.partnerName); });
  if (data.settings.schedulerName) data.settings.schedulerName = canonical(data.settings.schedulerName);
}
