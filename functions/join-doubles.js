'use strict';

/* ONE TIME, January 2027: joins members who are on the list twice, asked for
   by the owner. Removed again once it has run (docs/HANDOFF.md).

   It uses the same code as Manage, Data, Fix a member's name
   (rename-member.js) and runs from the 10 minute Sheet check:
   - STAGE 'check' changes no member data. It finds the pairs, keeps them in
     joinDoubles/state (closed to every client) and reports totals.
   - STAGE 'join' joins the pairs the check kept, one on each run. It copies
     every record it will touch first and checks the result after. It stops
     at the first pair that is unclear or does not check out.
   The report is app/settings.joinReport, which anyone can read: totals over
   all pairs, never a name and never one pair's details. It removes itself an
   hour after the last pair.

   A pair is one of two things: a name without a title and the only titled
   member with that name, or a titled name that was never given a duty and
   has one letter more than a titled member who has duties. */

const { FieldValue } = require('firebase-admin/firestore');

const STAGE = 'check';
// A higher number makes the check run again.
const CHECK = 1;
const EXPECTED = { untitled: 4, letter: 1 };
const HOUR = 60 * 60 * 1000;

const TITLED = /^([A-Za-z])[.,]\s*(\S.*)$/;
const UNTITLED = /^[A-Za-z]{3,}$/;

const oneLetterMore = (longer, shorter) => longer.length === shorter.length + 1
  && Array.from(longer).some((_letter, at) => longer.slice(0, at) + longer.slice(at + 1) === shorter);

function findPairs(list, dutyCount) {
  const titled = list.map(name => ({ name, match: TITLED.exec(name) })).filter(item => item.match)
    .map(item => ({ name: item.name, title: item.match[1], rest: item.match[2] }));
  const letter = [];
  titled.forEach(extra => {
    if (!UNTITLED.test(extra.rest) || dutyCount(extra.name)) return;
    const fits = titled.filter(item => item.title === extra.title && item.rest.length >= 5
      && oneLetterMore(extra.rest, item.rest) && dutyCount(item.name));
    if (fits.length === 1) letter.push({ kind: 'letter', from: extra.name, to: fits[0].name });
  });
  const untitled = [];
  list.filter(name => UNTITLED.test(name)).sort().forEach(name => {
    const fits = titled.filter(item => item.rest === name);
    if (fits.length === 1) untitled.push({ kind: 'untitled', from: name, to: fits[0].name });
  });
  return { letter, untitled };
}

const dutiesOf = (services, name) => services.reduce((total, item) =>
  total + Object.values(item.data.assignments || {}).filter(value => value === name).length, 0);

/* Any real value inside an availability record; empty lists and maps are none. */
const filled = value => Array.isArray(value) ? value.some(filled)
  : value && typeof value === 'object' ? Object.values(value).some(filled) : !!value;

function createJoinDoubles({ db, auth, renameMember, newAccount, departments, now = () => Date.now(), stage = STAGE, expected = EXPECTED, checkNumber = CHECK }) {
  const stateRef = db.collection('joinDoubles').doc('state');
  const settingsRef = db.collection('app').doc('settings');

  const readAll = async ref => (await ref.get()).docs.map(item => ({ id: item.id, path: item.ref.path, data: item.data() || {} }));
  const appDoc = async name => {
    const snap = await db.collection('app').doc(name).get();
    return { id: name, path: 'app/' + name, data: (snap.exists && snap.data()) || {} };
  };
  const report = value => settingsRef.update({ joinReport: Object.assign({ at: now(), stage }, value) });

  const uidOf = (account, name) => String((account && (account.data.authUid || account.data.uid)) || 'member:' + ((account && account.data.memberId) || name));

  /* Signed in at least once. Every sign of it counts: a PIN, a known device, a
     device that gets alerts, or Firebase Auth. An Auth error stops the run. */
  async function signedIn(account, uid, hasDevice) {
    const data = (account && account.data) || {};
    if (hasDevice || ((data.pinHash || data.pin_hash || data.passwordHash) && data.pinSetupRequired !== true)) return true;
    if (Object.keys(data.trustedDevices || {}).length) return true;
    try {
      return !!(await auth.getUser(uid)).metadata.lastSignInTime;
    } catch (error) {
      if (error && error.code === 'auth/user-not-found') return false;
      throw error;
    }
  }

  async function currentPairs(services) {
    const found = findPairs((await appDoc('members')).data.list || [], name => dutiesOf(services, name));
    return found.letter.concat(found.untitled);
  }

  /* What a join would touch, and every reason not to do it. */
  async function inspect(pair) {
    const names = [pair.from, pair.to];
    const services = await readAll(db.collection('schedule'));
    const accounts = (await readAll(db.collection('accounts')))
      .filter(item => names.includes(item.id) || ['name', 'memberName', 'memberId'].some(field => names.includes(item.data[field])));
    const [fromAccount, toAccount] = names.map(name => accounts.find(item => item.id === name));
    const [fromUid, toUid] = [uidOf(fromAccount, pair.from), uidOf(toAccount, pair.to)];
    const uids = [fromUid, toUid];

    const profiles = [];
    for (const department of departments) {
      profiles.push((await readAll(db.collection('departments').doc(department).collection('members')))
        .filter(item => names.includes(item.data.memberName) || uids.includes(item.id)));
    }
    const mentions = item => Object.values(item.data).some(value => names.includes(value) || uids.includes(value));
    const others = [];
    for (const collection of ['setlists', 'requests', 'tokens', 'notifyPrefs', 'coverAsks']) {
      others.push(...(await readAll(db.collection(collection))).filter(item => mentions(item)
        || (collection === 'coverAsks' && names.concat(uids).some(value => JSON.stringify(item.data).includes(JSON.stringify(value))))));
    }
    const inCollection = (item, collection) => item.path.startsWith(collection + '/');
    const device = name => others.some(item => inCollection(item, 'tokens') && item.data.name === name);
    const fromSignedIn = await signedIn(fromAccount, fromUid, device(pair.from));
    const toSignedIn = await signedIn(toAccount, toUid, device(pair.to));

    const reasons = {
      // The kept name's account wins, so a used old one would lose its PIN.
      accounts: (fromSignedIn && (toSignedIn || !!toAccount)) || accounts.some(item => !names.includes(item.id)) || fromUid === toUid,
      // Both names on duty in one service may be two people.
      together: services.some(item => names.every(name => Object.values(item.data.assignments || {}).includes(name))),
      // Joining two profiles drops the old one's availability.
      availability: profiles.some(list => list.some(item => item.data.memberName === pair.from && filled(item.data.availability))
        && list.some(item => item.data.memberName === pair.to)),
      profiles: profiles.some(list => list.some(item => !names.includes(item.data.memberName))
        || names.some(name => list.filter(item => item.data.memberName === name).length > 1)),
      // Swaps and cover asks addressed to the old name are not moved.
      asks: others.some(item => item.data.partnerUid === fromUid || item.data.partnerName === pair.from
        || (inCollection(item, 'coverAsks') && [fromUid, pair.from].some(value => JSON.stringify(item.data).includes(JSON.stringify(value))))),
      choices: names.every(name => others.some(item => inCollection(item, 'notifyPrefs') && item.data.name === name))
    };
    const mentionsOld = item => JSON.stringify([item.data.assignments || {}, item.data.conflictOk || {}, item.data.needsReplacement || {}]).includes(JSON.stringify(pair.from));
    return {
      reasons: Object.keys(reasons).filter(key => reasons[key]),
      fromSignedIn, toSignedIn,
      duties: names.reduce((total, name) => total + dutiesOf(services, name), 0),
      services,
      records: accounts.concat(...profiles, others, services.filter(mentionsOld))
    };
  }

  async function check() {
    const snap = await stateRef.get();
    if (snap.exists && (snap.data().check >= checkNumber || snap.data().done || snap.data().running)) return;
    const pairs = await currentPairs(await readAll(db.collection('schedule')));
    const count = kind => pairs.filter(pair => pair.kind === kind).length;
    const asExpected = count('letter') === expected.letter && count('untitled') === expected.untitled;
    const totals = { clear: 0, oldSignedIn: 0, keptSignedIn: 0, records: 0, unclear: {} };
    for (const pair of pairs) {
      const seen = await inspect(pair);
      if (!seen.reasons.length) totals.clear += 1;
      seen.reasons.forEach(reason => { totals.unclear[reason] = (totals.unclear[reason] || 0) + 1; });
      if (seen.fromSignedIn) totals.oldSignedIn += 1;
      if (seen.toSignedIn) totals.keptSignedIn += 1;
      totals.records += seen.records.length;
    }
    await report({ found: pairs.length, asExpected, totals });
    await stateRef.set({ pairs, asExpected, check: checkNumber, done: 0, running: false, stopped: false, checkedAt: now() });
  }

  async function verify(pair, duties) {
    const list = (await appDoc('members')).data.list || [];
    const map = (await appDoc('nameMap')).data.map || {};
    const services = await readAll(db.collection('schedule'));
    const old = await db.collection('accounts').doc(pair.from).get();
    return !list.includes(pair.from) && list.filter(name => name === pair.to).length === 1 && map[pair.from] === pair.to
      && dutiesOf(services, pair.from) === 0 && dutiesOf(services, pair.to) === duties
      && (!old.exists || old.data().active === false);
  }

  async function join() {
    const snap = await stateRef.get();
    if (!snap.exists) return;
    const state = snap.data();
    if (state.stopped || !state.asExpected) return;
    const at = state.done;
    const of = state.pairs.length;
    if (at >= of) {
      if (!state.reportRemoved && now() - state.finishedAt > HOUR) {
        await settingsRef.update({ joinReport: FieldValue.delete() });
        await stateRef.set({ reportRemoved: true }, { merge: true });
      }
      return;
    }
    const stop = async reason => {
      await stateRef.set({ stopped: reason }, { merge: true });
      // The reason stays in the closed state; the order of the pairs is no secret.
      await report({ done: at, of, stopped: true });
    };
    // A run that broke off is looked at by a person before anything else.
    if (state.running) return stop('unfinished');
    // The last join's changes are still on the way to the Sheet: next time.
    if ((await db.collection('sheetQueue').limit(1).get()).size) return;
    const pair = state.pairs[at];
    const seen = await inspect(pair);
    if (!(await currentPairs(seen.services)).some(item => item.from === pair.from && item.to === pair.to)) return stop('pair changed');
    if (seen.reasons.length) return stop(seen.reasons.join(', '));

    const claimed = await db.runTransaction(async transaction => {
      const current = (await transaction.get(stateRef)).data();
      if (current.running || current.stopped || current.done !== at) return false;
      transaction.set(stateRef, { running: true }, { merge: true });
      return true;
    });
    if (!claimed) return;

    // The copy: one document for each record, closed to every client.
    const app = [];
    for (const name of ['members', 'nameMap', 'departments', 'leaderConfig', 'settings']) app.push(await appDoc(name));
    const copyRef = db.collection('joinDoubles').doc('copy-' + (at + 1));
    const records = app.concat(seen.records);
    for (let index = 0; index < records.length; index += 1) {
      await copyRef.collection('records').doc(String(index)).set({ path: records[index].path, data: records[index].data });
    }
    await copyRef.set({ pair, at: now(), records: records.length });
    await renameMember(db, { from: pair.from, to: pair.to, auth, newAccount });
    if (!await verify(pair, seen.duties)) return stop('check failed');
    await stateRef.set({ running: false, done: at + 1, finishedAt: now() }, { merge: true });
    await report({ done: at + 1, of, stopped: false });
  }

  return { run: () => (stage === 'join' ? join() : check()) };
}

module.exports = { createJoinDoubles, findPairs };
