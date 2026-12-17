/* Optional Messaging must not delay normal startup. All push delivery and
   permissions below are simulated, without reaching Firebase or the OS. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn } from './harness.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser?.close(); server?.stop(); });

function fakePush() {
  window.FCM_VAPID_KEY = 'test-vapid';
  window.__pushCalls = [];
  window.Notification = class {
    static permission = 'granted';
    static requestPermission = async () => 'granted';
    constructor() { window.__pushCalls.push('notification'); }
  };
  Object.defineProperty(navigator.serviceWorker, 'ready', {
    configurable: true,
    value: Promise.resolve({ showNotification() { window.__pushCalls.push('notification'); } })
  });
}

const MESSAGING = `
  export async function isSupported() {
    window.__pushCalls.push('supported');
    if (window.__waitForPush) await window.__waitForPush;
    if (window.__pushFailure) throw new Error('Messaging temporarily unavailable');
    return window.__pushSupported !== false;
  }
  export function getMessaging() {
    window.__pushCalls.push('initialize');
    return {};
  }
  export async function getToken() {
    window.__pushCalls.push('getToken');
    return 'test-push-token';
  }
  export async function deleteToken() { window.__pushCalls.push('deleteToken'); }
`;

async function open() {
  const opened = await openPage(browser, server.url);
  // The fake Firestore module publishes __fake before the other three
  // SDK modules have necessarily loaded. Messaging needs connect() to
  // finish assigning the Firebase application first.
  await opened.page.waitForFunction(async () => {
    const { fb } = await import('/app/firebase.js');
    return Boolean(window.__fake && fb.db);
  });
  await opened.context.addInitScript(fakePush);
  await opened.page.evaluate(fakePush);
  let requests = 0;
  await opened.page.route('**/firebase-messaging.js', route => {
    requests++;
    return route.fulfill({ contentType: 'text/javascript', body: MESSAGING });
  });
  return { ...opened, requests: () => requests };
}

const turnOn = page => page.evaluate(() => import('/app/services/notifications.js').then(module => module.turnOn()));
const pushCalls = page => page.evaluate(() => window.__pushCalls);

// The page notification and Messaging registration run independently. Keep
// the SDK ordering assertion, but wait for the actual notification callback.
async function expectAlerts(page, count, messaging) {
  await page.waitForFunction(n => window.__pushCalls.filter(call => call === 'notification').length >= n, count);
  const calls = await pushCalls(page);
  assert.equal(calls.filter(call => call === 'notification').length, count);
  assert.deepEqual(calls.filter(call => call !== 'notification'), messaging);
}

test('ordinary startup and sign-in never request the optional Messaging SDK', async () => {
  const { context, page, errors } = await open();
  let requests = 0;
  page.on('request', request => { if (request.url().includes('firebase-messaging.js')) requests++; });
  await page.reload();
  await unlock(page);
  await signIn(page, 'S. Naomi');
  await page.locator('.schedule-calendar').waitFor();
  assert.equal(requests, 0);
  assert.deepEqual(await pushCalls(page), []);
  assert.deepEqual(errors, []);
  await context.close();
});

test('enabling push loads Messaging once and reopening refreshes the saved token', async () => {
  const { context, page, errors, requests } = await open();
  await unlock(page);
  await signIn(page, 'S. Naomi');
  await turnOn(page);
  assert.equal(requests(), 1);
  await expectAlerts(page, 1, ['supported', 'initialize', 'getToken']);
  assert.equal(await page.evaluate(() => window.__fake.get('tokens/test-push-token').name), 'S. Naomi');
  await page.evaluate(() => {
    window.__fake.set('tokens/test-push-token', { name: 'S. Naomi', lastSeenAt: 1 });
    localStorage.removeItem('wds-reminded');
  });
  await page.reload();
  // Firebase loads after the page does, so __fake is missing for a moment.
  await page.waitForFunction(() => window.__fake?.get('tokens/test-push-token')?.lastSeenAt > 1);
  assert.deepEqual(await pushCalls(page), ['supported', 'initialize', 'getToken']);
  assert.equal(await page.evaluate(() => localStorage.getItem('wds-fcm-token')), 'test-push-token');
  assert.deepEqual(errors, []);
  await context.close();
});

test('concurrent callers initialize once and failed initialization can be retried', async () => {
  const { context, page, errors, requests } = await open();
  const result = await page.evaluate(async () => {
    const { ensureMessaging } = await import('/app/firebase.js');
    window.__pushFailure = true;
    const first = await Promise.allSettled([ensureMessaging(), ensureMessaging()]);
    window.__pushFailure = false;
    const retry = await Promise.all([ensureMessaging(), ensureMessaging()]);
    return { first: first.map(item => item.status), retry };
  });
  assert.deepEqual(result, { first: ['rejected', 'rejected'], retry: [true, true] });
  assert.equal(requests(), 1);
  assert.deepEqual(await pushCalls(page), ['supported', 'supported', 'initialize']);
  assert.deepEqual(errors, []);
  await context.close();
});

test('unsupported browsers keep local alerts and do not register a push token', async () => {
  const { context, page, errors } = await open();
  await unlock(page);
  await signIn(page, 'S. Naomi');
  await page.evaluate(() => { window.__pushSupported = false; });
  await turnOn(page);
  await page.locator('#banners', { hasText: 'Alerts show while the app is open' }).waitFor();
  await expectAlerts(page, 1, ['supported']);
  assert.equal(await page.evaluate(() => localStorage.getItem('wds-fcm-token')), null);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a Messaging failure is reported and enabling push again retries it', async () => {
  const { context, page, errors } = await open();
  await unlock(page);
  await signIn(page, 'S. Naomi');
  await page.evaluate(() => { window.__pushFailure = true; });
  await turnOn(page);
  await page.locator('#banners', { hasText: 'Alerts show while the app is open' }).waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem('wds-fcm-token')), null);
  await expectAlerts(page, 1, ['supported']);
  await page.evaluate(() => {
    window.__pushFailure = false;
    // Reproduce a service-worker lookup finishing after the token is saved.
    const late = Promise.withResolvers();
    navigator.serviceWorker.getRegistration = () => late.promise;
    window.__releaseRegistration = late.resolve;
  });
  await turnOn(page);
  assert.equal(await page.evaluate(() => window.__fake.get('tokens/test-push-token').name), 'S. Naomi');
  const messaging = ['supported', 'supported', 'initialize', 'getToken'];
  await expectAlerts(page, 1, messaging);
  await page.evaluate(() => window.__releaseRegistration());
  await expectAlerts(page, 2, messaging);
  assert.deepEqual(errors, []);
  await context.close();
});

test('signing out before optional initialization finishes does not register a token', async () => {
  const { context, page, errors } = await open();
  await unlock(page);
  await signIn(page, 'S. Naomi');
  await page.evaluate(() => {
    localStorage.setItem('wds-fcm-token', 'test-push-token');
    window.__fake.set('tokens/test-push-token', { name: 'S. Naomi' });
    window.__waitForPush = new Promise(resolve => { window.__finishPush = resolve; });
    window.__turningOn = import('/app/services/notifications.js').then(module => module.turnOn());
  });
  await page.waitForFunction(() => window.__pushCalls.includes('supported'));
  await page.evaluate(async () => {
    const { signOut } = await import('/app/services/session.js');
    window.__signingOut = signOut();
  });
  await page.evaluate(async () => {
    window.__finishPush();
    await Promise.all([window.__turningOn, window.__signingOut]);
  });
  assert.equal(await page.evaluate(() => window.__fake.get('tokens/test-push-token')), undefined);
  assert.equal(await page.evaluate(() => localStorage.getItem('wds-fcm-token')), null);
  assert.ok(!(await pushCalls(page)).includes('getToken'));
  assert.deepEqual(errors, []);
  await context.close();
});

test('saved token cleanup loads Messaging even before push registration', async () => {
  const { context, page, errors, requests } = await open();
  await page.evaluate(async () => {
    localStorage.setItem('wds-fcm-token', 'test-push-token');
    window.__fake.set('tokens/test-push-token', { name: 'S. Naomi' });
    const { unregisterPush } = await import('/app/services/notifications.js');
    await unregisterPush();
  });
  assert.equal(requests(), 1);
  assert.deepEqual(await pushCalls(page), ['supported', 'initialize', 'deleteToken']);
  assert.equal(await page.evaluate(() => window.__fake.get('tokens/test-push-token')), undefined);
  assert.equal(await page.evaluate(() => localStorage.getItem('wds-fcm-token')), null);
  assert.deepEqual(errors, []);
  await context.close();
});

test('signing out during View as removes the real push record', async t => {
  const { context, page, errors } = await open();
  t.after(() => context.close());
  await unlock(page);
  await signIn(page, 'B. Adam');
  await turnOn(page);
  const result = await page.evaluate(async () => {
    const { startViewAs } = await import('/app/services/view-as.js');
    const { signOut } = await import('/app/services/session.js');
    const owner = window.__fake.get('tokens/test-push-token')?.name;
    const switched = startViewAs('B. Amos');
    await signOut();
    return { owner, switched, deleted: !window.__fake.get('tokens/test-push-token') };
  });
  assert.deepEqual(result, { owner: 'B. Adam', switched: true, deleted: true });
  assert.deepEqual(errors, []);
});

test('a pending push cleanup cannot hold the device or delete a later sign-in’s token', async t => {
  const { context, page, errors } = await open();
  t.after(() => context.close());
  const result = await page.evaluate(async () => {
    const { unregisterPush } = await import('/app/services/notifications.js');
    const { fb } = await import('/app/firebase.js');
    const late = Promise.withResolvers();
    window.__waitForPush = late.promise;
    localStorage.setItem('wds-fcm-token', 'old');
    const slow = Promise.withResolvers();
    fb.deleteDoc = () => slow.promise;
    await unregisterPush(25);
    const cleared = localStorage.getItem('wds-fcm-token') === null;
    localStorage.setItem('wds-fcm-token', 'new');
    slow.resolve();
    late.resolve();
    await (await import('/app/firebase.js')).ensureMessaging();
    return { cleared, token: localStorage.getItem('wds-fcm-token'), deleted: window.__pushCalls.includes('deleteToken') };
  });
  assert.deepEqual(result, { cleared: true, token: 'new', deleted: false });
  assert.deepEqual(errors, []);
});
