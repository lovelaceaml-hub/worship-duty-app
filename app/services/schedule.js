/* Direct edits to schedule/{service}: adding and deleting services, changing
   a service's date, time, worship name or choir song, and marking a double
   duty as OK. Duty assignments go through services/departments.js. */
import { fb, write, problem, call } from '../firebase.js';
import { data, memberSignal } from '../store.js';
import { renderSoon } from '../render.js';
import { notice } from '../ui/banners.js';
import { serviceId } from '../lib/services.js';
import { doubleDuties, okPairKey } from '../lib/conflicts.js';
import { dutyName, departmentOf, DUTY_DEFAULTS, dutyDefault } from '../config/duties.js';
import { canManageDepartment } from './access.js';

/* The local schedule can be a cached copy. Check the destination on the
   server, and move both documents in one transaction. A retry must carry
   the most recent assignments, never the older copy on the screen. */
function createService(service, oldId = '') {
  const signal = memberSignal();
  const { date, service: label } = service;
  const id = serviceId(service);
  return write(() => fb.runTransaction(fb.db, async transaction => {
    const target = fb.doc(fb.db, 'schedule', id);
    if ((await transaction.get(target)).exists()) {
      throw Object.assign(new Error('There is already a ' + label + ' service on that date.'), { code: 'already-exists' });
    }
    if (signal.aborted) throw new Error('Sign-in changed.');
    if (!oldId) {
      transaction.set(target, service);
      return;
    }
    const original = fb.doc(fb.db, 'schedule', oldId);
    const snapshot = await transaction.get(original);
    if (signal.aborted) throw new Error('Sign-in changed.');
    if (!snapshot.exists()) throw Object.assign(new Error('This service was moved or deleted.'), { code: 'not-found' });
    // The Sheet must treat this as a new row, independent of the old date.
    const { sheetSyncedAt, sheetSeen, planBatch, ...record } = snapshot.data();
    transaction.set(target, { ...record, date, service: label });
    transaction.delete(original);
  }));
}

/* Change only the given fields, so the rules see exactly what changed (a
   leader may mark a double duty OK; a song editor may set the choir song). */
function patch(service, fields) {
  return write(() => fb.updateDoc(fb.doc(fb.db, 'schedule', serviceId(service)), fields));
}

/* A new service starts with each duty's default member on it (Opening
   Prayer: see DUTY_DEFAULTS). */
export async function addService(fields) {
  const assignments = {};
  Object.keys(DUTY_DEFAULTS).forEach(duty => { const name = dutyDefault(data.settings, duty); if (name) assignments[duty] = name; });
  const service = { date: fields.date, time: fields.time, service: fields.service, worship: fields.worship || 'Sabbath Day', choirSong: '', assignments };
  if (data.services.some(item => serviceId(item) === serviceId(service))) {
    notice('There is already a ' + service.service + ' service on that date.', true);
    return null;
  }
  data.services.push(service);
  renderSoon();
  try {
    await createService(service);
    return service;
  } catch (error) {
    data.services = data.services.filter(item => item !== service);
    notice('The service was not added: ' + problem(error), true);
    renderSoon();
    return null;
  }
}

/* Date and service label make up the service id, so changing either moves
   the record to a new id. */
export async function updateService(service, field, value) {
  const signal = memberSignal();
  const oldId = serviceId(service);
  const next = { ...service, [field]: value };
  const newId = serviceId(next);
  if (newId !== oldId && data.services.some(item => item !== service && serviceId(item) === newId)) {
    notice('There is already a ' + next.service + ' service on that date.', true);
    renderSoon();
    return false;
  }
  try {
    // Keep the old card and its id together until the move commits.
    if (newId !== oldId) await createService(next, oldId);
    else {
      const previous = service[field];
      service[field] = value;
      renderSoon();
      try { await patch(service, { [field]: value }); }
      catch (error) {
        if (service[field] === value) service[field] = previous;
        throw error;
      }
    }
    return !signal.aborted;
  } catch (error) {
    if (!signal.aborted) notice('The change was not saved: ' + problem(error), true);
    return false;
  } finally {
    renderSoon();
  }
}

export async function deleteService(service) {
  const at = data.services.indexOf(service);
  data.services = data.services.filter(item => item !== service);
  renderSoon();
  try {
    await write(() => fb.deleteDoc(fb.doc(fb.db, 'schedule', serviceId(service))));
  } catch (error) {
    if (at !== -1) data.services.splice(at, 0, service);
    notice('The service was not deleted: ' + problem(error), true);
    renderSoon();
  }
}

/* Mark a person's double duty as OK, or show the warning again (ok false).
   Only that person's mark changes: the rules let a leader change the marks of
   their own department's members and no one else's. A mark stops counting by
   itself once the person's duties change (see isMarkedOk). */
export async function markDoubleDuty(service, name, ok) {
  const before = service.conflictOk;
  const conflict = doubleDuties(service).find(item => item.name === name);
  const next = Object.assign({}, service.conflictOk);
  if (ok && conflict) next[name] = conflict.duties;
  else delete next[name];
  service.conflictOk = next;
  renderSoon();
  try {
    await patch(service, { conflictOk: next });
  } catch (error) {
    service.conflictOk = before;
    notice('That was not saved: ' + problem(error), true);
    renderSoon();
  }
}

/* Two duties always OK together, for anyone, or no longer (ok false). The
   server saves it in app/settings okPairs, which every device then reads. */
export const canSetOkPair = duties => duties.length === 2 && duties.some(duty => canManageDepartment((departmentOf(duty) || {}).name));

export async function setOkPair(duties, ok, { quiet = false } = {}) {
  const [a, b] = duties;
  const key = okPairKey(a, b);
  const before = data.settings.okPairs;
  const saved = Array.isArray(before) ? before : [];
  data.settings.okPairs = ok ? Array.from(new Set(saved.concat(key))).sort() : saved.filter(item => item !== key);
  renderSoon();
  try {
    const result = await call('setOkPair', { duties: [a, b], ok });
    data.settings.okPairs = result.okPairs;
    if (!quiet) notice(ok ? dutyName(a) + ' and ' + dutyName(b) + ' are OK together for anyone now.'
      : dutyName(a) + ' and ' + dutyName(b) + ' together are a double duty again.');
    renderSoon();
    return true;
  } catch (error) {
    data.settings.okPairs = before;
    notice('That was not saved: ' + problem(error), true);
    renderSoon();
    return false;
  }
}
