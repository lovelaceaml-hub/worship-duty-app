'use strict';

/* ONE TIME, January 2027: joins members who are on the list twice, asked for
   by the owner. Removed again once it has run (docs/HANDOFF.md).

   It uses the same code as Manage, Data, Fix a member's name
   (rename-member.js) and runs from the 10 minute Sheet check:
   - STAGE 'check' changes no member data. It finds the pairs, keeps them in
     joinDoubles/state (closed to every client) and reports counts.
   - STAGE 'join' joins the pairs the check kept, one on each run. It copies
     every record it will touch first and checks the result after. It stops
     at the first pair that is unclear or does not check out.
   The report is app/settings.joinReport: counts and yes or no, never a name.
   It removes itself an hour after the last pair.

   A pair is one of two things: a name without a title and the only titled
   member with that name, or a titled name that was never given a duty and
   has one letter more than a titled member who has duties. */

const { FieldValue } = require('firebase-admin/firestore');

const STAGE = 'check';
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

function createJoinDoubles({ db, auth, renameMember, newAccount, departments, now = () => Date.now(), stage = STAGE, expected = EXPECTED }) {
  const stateRef = db.collection('joinDoubles').doc('state');
  const settingsRef = db.collection('app').doc('settings');

  const readAll = async ref => (await ref.get()).docs.map(item => ({ path: item.ref.path, data: item.data() || {} }));
  const readDoc = async ref => {
    const snap = await ref.get();
    return snap.exists ? { path: ref.path, data: snap.data() || {} } : null;
  };
  const appDoc = name => readDoc(db.collection('app').doc(name));
  const memberList = async () => ((await appDoc('members')) || { data: {} }).data.list || [];
  const report = value => settingsRef.set({ joinReport: Object.assign({ at: now(), stage }, value) }, { merge: true });

  /* Signed in at least once, from Firebase Auth or the account's own PIN. */
  async function signedIn(account, name) {
    const data = (account && account.data) || {};
    if (data.pinSetupRequired === false && (data.pinHash || data.pin_hash || data.passwordHash)) return true;
    const uid = String(data.authUid || data.uid || 'member:' + (data.memberId || name));
    try {
      return !!(await auth.getUser(uid)).metadata.lastSignInTime;
    } catch (error) {
      if (error && error.code === 'auth/user-not-found') return false;
      throw error;
    }
  }

  async function inspect(pair) {
    const services = await readAll(db.collection('schedule'));
    const accounts = {};
    const sides = {};
    for (const side of ['from', 'to']) {
      accounts[side] = await readDoc(db.collection('accounts').doc(pair[side]));
      sides[side] = {
        account: !!accounts[side],
        signedIn: await signedIn(accounts[side], pair[side]),
        duties: dutiesOf(services, pair[side])
      };
    }
    const names = [pair.from, pair.to];
    const profiles = [];
    for (const department of departments) {
      const all = await readAll(db.collection('departments').doc(department).collection('members'));
      profiles.push(...all.filter(item => names.includes(item.data.memberName)));
    }
    const touched = [];
    const keep = async (collection, uses) => touched.push(...(await readAll(db.collection(collection))).filter(item => uses(item.data)));
    const anyName = data => Object.values(data).some(value => names.includes(value));
    for (const collection of ['setlists', 'requests', 'tokens', 'notifyPrefs']) await keep(collection, anyName);
    const uses = (data, name) => JSON.stringify([data.assignments || {}, data.conflictOk || {}, data.needsReplacement || {}]).includes(JSON.stringify(name));
    const ownServices = services.filter(item => uses(item.data, pair.from));
    // Both names on duty in one service may be two people.
    const together = services.filter(item => names.every(name => Object.values(item.data.assignments || {}).includes(name))).length;
    const choices = names.map(name => touched.some(item => item.path.startsWith('notifyPrefs/') && item.data.name === name));
    const summary = {
      kind: pair.kind, from: sides.from, to: sides.to, together,
      profiles: profiles.length, services: ownServices.length, others: touched.length,
      clear: !(sides.from.signedIn && sides.to.signedIn) && !together && !choices.every(Boolean)
    };
    return { summary, records: { accounts: [accounts.from, accounts.to].filter(Boolean), profiles, touched, services: ownServices } };
  }

  async function check() {
    if ((await stateRef.get()).exists) return;
    const list = await memberList();
    const services = await readAll(db.collection('schedule'));
    const { letter, untitled } = findPairs(list, name => dutiesOf(services, name));
    const pairs = letter.concat(untitled);
    const asExpected = letter.length === expected.letter && untitled.length === expected.untitled;
    const summaries = [];
    for (const pair of pairs) summaries.push((await inspect(pair)).summary);
    await stateRef.set({ pairs, asExpected, done: 0, running: false, stopped: false, checkedAt: now() });
    await report({ found: { letter: letter.length, untitled: untitled.length }, asExpected, pairs: summaries });
  }

  async function verify(pair, dutiesBefore) {
    const list = await memberList();
    const map = ((await appDoc('nameMap')) || { data: {} }).data.map || {};
    const services = await readAll(db.collection('schedule'));
    const old = await readDoc(db.collection('accounts').doc(pair.from));
    return !list.includes(pair.from) && list.filter(name => name === pair.to).length === 1 && map[pair.from] === pair.to
      && dutiesOf(services, pair.from) === 0 && dutiesOf(services, pair.to) === dutiesBefore
      && (!old || old.data.active === false);
  }

  async function join() {
    const snap = await stateRef.get();
    if (!snap.exists) return;
    const state = snap.data();
    if (state.stopped || !state.asExpected) return;
    if (state.done >= state.pairs.length) {
      if (!state.reportRemoved && now() - state.finishedAt > HOUR) {
        await settingsRef.update({ joinReport: FieldValue.delete() });
        await stateRef.set({ reportRemoved: true }, { merge: true });
      }
      return;
    }
    const at = state.done;
    const stop = async reason => {
      await stateRef.set({ stopped: reason }, { merge: true });
      await report({ done: at, of: state.pairs.length, stopped: reason });
    };
    // A run that broke off is looked at by a person before anything else.
    if (state.running) return stop('unfinished');
    const pair = state.pairs[at];
    const list = await memberList();
    if (!list.includes(pair.from) || !list.includes(pair.to)) return stop('list changed');
    const { summary, records } = await inspect(pair);
    if (!summary.clear) return stop('unclear');
    const app = [];
    for (const name of ['members', 'nameMap', 'departments', 'leaderConfig', 'settings']) app.push(await appDoc(name));
    await db.collection('joinDoubles').doc('copy-' + (at + 1)).set(Object.assign({ pair, at: now(), app: app.filter(Boolean) }, records));
    await stateRef.set({ running: true }, { merge: true });
    await renameMember(db, { from: pair.from, to: pair.to, auth, newAccount });
    if (!await verify(pair, summary.from.duties + summary.to.duties)) return stop('check failed');
    await stateRef.set({ running: false, done: at + 1, finishedAt: now() }, { merge: true });
    await report({ done: at + 1, of: state.pairs.length, stopped: false });
  }

  return { run: () => (stage === 'join' ? join() : check()) };
}

module.exports = { createJoinDoubles, findPairs };
