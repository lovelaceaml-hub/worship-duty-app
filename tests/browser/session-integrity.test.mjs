/* Interleavings that ordinary click-throughs miss. Only the in-memory Firebase is used. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn } from './harness.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser?.close(); server?.stop(); });

async function signedIn(t, member = 'B. Adam') {
  const { page, context, errors } = await openPage(browser, server.url);
  t.after(async () => {
    await context.close();
    assert.deepEqual(errors, []);
  });
  await unlock(page);
  await signIn(page, member);
  return page;
}

test('the schedule, department lists and leaders are read only while a member is signed in', async t => {
  const { page, context, errors } = await openPage(browser, server.url);
  t.after(async () => {
    await context.close();
    assert.deepEqual(errors, []);
  });
  const read = () => page.evaluate(() => ['schedule', 'app/departments', 'app/leaderConfig'].map(path => window.__fake.delivered(path)));
  await unlock(page);
  await page.locator('#sign-in-member').waitFor();
  assert.deepEqual(await read(), [false, false, false]);
  await signIn(page, 'B. Adam');
  await page.waitForFunction(() => ['schedule', 'app/departments', 'app/leaderConfig'].every(path => window.__fake.delivered(path)));
  // A fresh sign-in gets its leader tools without a reload.
  assert.equal(await page.evaluate(async () => (await import('/app/services/access.js')).isAdmin()), true);
  await page.evaluate(async () => (await import('/app/services/session.js')).signOut());
  await page.locator('#sign-in-member').waitFor();
  assert.deepEqual(await read(), [false, false, false]);
  assert.equal(await page.evaluate(async () => (await import('/app/store.js')).data.leaderConfig), null);
});

test('a move uses fresh assignments and cannot replace a service missing from a stale screen', async t => {
  const page = await signedIn(t);
  const result = await page.evaluate(async () => {
    const { updateService } = await import('/app/services/schedule.js');
    const { data } = await import('/app/store.js');
    const fake = window.__fake;
    const from = 'schedule/2026-07-18_morning';
    const to = 'schedule/2026-07-19_morning';
    const stale = fake.get(from);
    const fresh = structuredClone(stale);
    fresh.assignments.Presider = 'B. Amos';
    fresh.sheetSeen = { Presider: 'B. Adam' };
    fake.set(from, fresh);
    const moved = await updateService(stale, 'date', '2026-07-19');
    const gone = !fake.get(from);
    const latest = fake.get(to);
    const other = { ...fresh, time: '08:15' };
    fake.set(from, other);
    data.services = data.services.filter(s => s.date !== fresh.date);
    const replaced = await updateService(latest, 'date', fresh.date);
    return { moved, gone, assigned: latest.assignments.Presider, marker: 'sheetSeen' in latest,
      replaced, time: fake.get(from).time, sourceRetained: !!fake.get(to) };
  });
  assert.deepEqual(result, { moved: true, gone: true, assigned: 'B. Amos', marker: false, replaced: false, time: '08:15', sourceRetained: true });
});

test('View as discards late administrative reads and cancels offline writes but retains shared song status', async t => {
  const page = await signedIn(t);
  const result = await page.evaluate(async () => {
    const { fb, write } = await import('/app/firebase.js');
    const { startViewAs, stopViewAs } = await import('/app/services/view-as.js');
    const { data } = await import('/app/store.js');
    const { feedback, loadFeedback } = await import('/app/services/feedback.js');
    const { departments, loadRoster } = await import('/app/services/rosters.js');
    const { saving } = await import('/app/services/saving.js');
    const id = '2026-07-18_morning';
    window.__fake.set('setlists/' + id, { id, status: 'planned', date: '2026-07-18' });
    const reads = Promise.withResolvers();
    const profiles = Promise.withResolvers();
    const original = { getDocs: fb.getDocs, callable: fb.callable };
    fb.getDocs = () => reads.promise;
    fb.callable = name => name === 'listDepartmentRoster' ? () => profiles.promise : original.callable(name);
    const notes = loadFeedback(true);
    const roster = loadRoster('Worship', true);
    Object.assign(fb, original);
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    let sent = 0;
    const queued = [write(() => ++sent), saving(() => ++sent)].map(job => job.catch(error => error.code));
    const switched = startViewAs('B. Amos');
    delete navigator.onLine;
    window.dispatchEvent(new Event('online'));
    reads.resolve({ docs: [{ id: 'old', data: () => ({ message: 'private' }) }] });
    profiles.resolve({ data: { departmentId: 'Worship', members: [{ memberName: 'B. Adam' }] } });
    await Promise.all([notes, roster]);
    const snapshot = { switched, sent, results: await Promise.all(queued), list: feedback.list,
      rosterLoaded: !!departments.rosters.Worship, status: data.setlists[id]?.status };
    stopViewAs();
    return { ...snapshot, restored: data.setlists[id]?.status };
  });
  assert.deepEqual(result, { switched: true, sent: 0, results: ['cancelled', 'cancelled'], list: null,
    rosterLoaded: false, status: 'planned', restored: 'planned' });
});

test('two rapid notification choices preserve another device’s change and no late error follows a sign-in change', async t => {
  const page = await signedIn(t);
  await page.waitForFunction(async () => {
    const { currentPrefs, prefsKnown } = await import('/app/services/notify-prefs.js');
    currentPrefs();
    return prefsKnown();
  });
  const result = await page.evaluate(async () => {
    const { currentPrefs, savePrefs, notifyPrefs } = await import('/app/services/notify-prefs.js');
    const { fb } = await import('/app/firebase.js');
    const { startViewAs } = await import('/app/services/view-as.js');
    const path = 'notifyPrefs/B. Adam';
    window.__fake.set(path, { name: 'B. Adam', requests: false });
    const saved = await Promise.all([savePrefs({ dutyChanges: true }), savePrefs({ reminderTime: 'morningOf' })]);
    const record = window.__fake.get(path);
    const late = Promise.withResolvers();
    const original = fb.getDoc;
    fb.getDoc = () => late.promise;
    notifyPrefs.owner = '';
    currentPrefs();
    fb.getDoc = original;
    startViewAs('B. Amos');
    late.reject(new Error('previous member'));
    await late.promise.catch(() => {});
    return { saved, requests: record.requests, changed: record.dutyChanges, when: record.reminderTime,
      owner: notifyPrefs.owner, error: notifyPrefs.error, loading: notifyPrefs.loading };
  });
  assert.deepEqual(result, { saved: [true, true], requests: false, changed: true, when: 'morningOf', owner: '', error: '', loading: false });
});

test('Tasks counts each cover once and keeps sent swaps visible as the decision moves to the leader', async t => {
  const page = await signedIn(t, 'B. Amos');
  const result = await page.evaluate(async () => {
    const { render } = await import('/app/screens/tasks.js');
    const { session } = await import('/app/store.js');
    const uid = session.user.uid;
    const fake = window.__fake;
    const common = { date: '2026-07-18', service: 'Morning', svcId: '2026-07-18_morning', duty: 'Usher Door' };
    const swap = { ...common, type: 'swap', status: 'pending', requesterUid: uid, name: 'B. Amos', partnerName: 'S. Leah' };
    fake.set('requests/abc', swap);
    fake.set('coverAsks/ask', { ...common, status: 'asking', askedUid: uid, expiresAt: Date.now() + 86400000 });
    const read = () => {
      const page = document.createElement('template');
      page.innerHTML = String(render());
      const header = key => page.content.querySelector('.tk-head[data-key=' + key + '] span')?.textContent;
      return [header('needs'), header('partner') || '', header('waiting'), page.content.querySelectorAll('[data-swap=abc]').length];
    };
    const asking = read();
    fake.remove('coverAsks/ask');
    const outgoing = read();
    fake.set('requests/abc', { ...swap, status: 'accepted' });
    return [asking, outgoing, read()];
  });
  assert.deepEqual(result, [
    ['Needs you · 1', 'Waiting on a teammate · 1', 'Waiting on your leader', 1],
    ['Needs you', 'Waiting on a teammate · 1', 'Waiting on your leader', 1],
    ['Needs you', '', 'Waiting on your leader · 1', 1]
  ]);
});

test('the song catalog retries a failed request and shares one successful download across screens', async t => {
  const { context, page } = await openPage(browser, server.url);
  t.after(() => context.close());
  let requests = 0;
  await page.route('**/song-seed.js*', route => ++requests === 1 ? route.abort() : route.continue());
  const result = await page.evaluate(async () => {
    const { loadSongSeed, loadPlannerAssets } = await import('/app/presider/assets.js');
    const first = await Promise.allSettled([loadSongSeed(), loadSongSeed()]);
    await Promise.all([loadSongSeed(), loadPlannerAssets(), loadPlannerAssets()]);
    return { first: first.map(r => r.status), ready: window.SONG_SEED.songs.length > 0,
      scripts: document.querySelectorAll('script[src*="song-seed.js"]').length,
      styles: document.querySelectorAll('link[href*="styles/presider.css"]').length };
  });
  assert.equal(requests, 2);
  assert.deepEqual(result, { first: ['rejected', 'rejected'], ready: true, scripts: 1, styles: 1 });
});

test('a double-duty decision merges other marks and cannot approve a changed combination', async t => {
  const page = await signedIn(t);
  const result = await page.evaluate(async () => {
    const { markDoubleDuty } = await import('/app/services/schedule.js');
    const fake = window.__fake;
    const path = 'schedule/2026-07-11_morning';
    const old = fake.get(path);
    const other = { 'S. Leah': ['Usher Door', 'Usher Front'] };
    fake.set(path, { ...old, conflictOk: other });
    await markDoubleDuty(old, 'B. Adam', true);
    const saved = fake.get(path);
    await markDoubleDuty(old, 'B. Adam', false);
    const cleared = fake.get(path);
    const changed = { ...cleared.assignments, 'Media Booth #2': 'B. Adam' };
    fake.set(path, { ...cleared, assignments: changed });
    await markDoubleDuty(old, 'B. Adam', true);
    return { other, saved: saved.conflictOk, cleared: cleared.conflictOk, after: fake.get(path).conflictOk };
  });
  assert.deepEqual(result.saved, { ...result.other, 'B. Adam': ['Presider', 'Media Booth #1'] });
  assert.deepEqual(result.cleared, result.other);
  assert.deepEqual(result.after, result.other);
});

test('a failed delete cannot resurrect a stale service over a newer snapshot', async t => {
  const page = await signedIn(t);
  const times = await page.evaluate(async () => {
    const { deleteService } = await import('/app/services/schedule.js');
    const { data } = await import('/app/store.js');
    const { fb } = await import('/app/firebase.js');
    const original = fb.deleteDoc;
    const late = Promise.withResolvers();
    fb.deleteDoc = () => late.promise;
    const service = data.services.find(row => row.date === '2026-07-11' && row.service === 'Morning');
    const pending = deleteService(service);
    data.services = [...data.services, { ...service, time: '08:22' }];
    late.reject(Object.assign(new Error('Test failure'), { code: 'unavailable' }));
    await pending;
    fb.deleteDoc = original;
    return data.services.filter(row => row.date === '2026-07-11' && row.service === 'Morning').map(row => row.time);
  });
  assert.deepEqual(times, ['08:22']);
});

test('a late service creation or duty-pair response cannot navigate or replace the next member’s settings', async t => {
  const page = await signedIn(t);
  const result = await page.evaluate(async () => {
    const { addService, setOkPair } = await import('/app/services/schedule.js');
    const { startViewAs } = await import('/app/services/view-as.js');
    const { data } = await import('/app/store.js');
    const { fb } = await import('/app/firebase.js');
    const late = Promise.withResolvers(), added = Promise.withResolvers();
    const saved = { callable: fb.callable, runTransaction: fb.runTransaction };
    fb.callable = () => () => late.promise;
    fb.runTransaction = () => added.promise;
    const pair = setOkPair(['Media Booth #1', 'Translation #1'], true);
    const made = addService({ date: '2026-08-20', time: '11:00', service: 'Morning' });
    Object.assign(fb, saved);
    const switched = startViewAs('B. Amos');
    data.settings.okPairs = ['newer choice'];
    late.resolve({ data: { okPairs: ['old choice'] } });
    added.resolve();
    return { switched, pair: await pair, made: await made, current: data.settings.okPairs };
  });
  assert.deepEqual(result, { switched: true, pair: false, made: null, current: ['newer choice'] });
});
