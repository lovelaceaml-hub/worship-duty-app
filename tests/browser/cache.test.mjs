import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn } from './harness.mjs';

async function checkCacheSnapshot(t, cacheScheduleLimit) {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());

  const emptyServer = cacheScheduleLimit === 0;
  const { context, page, errors } = await openPage(browser, server.url, {
    fixture: { cacheScheduleLimit, emptySchedule: emptyServer }
  });
  await unlock(page);
  await signIn(page, 'S. Naomi');

  const cacheService = {
    date: '2026-07-08', time: '09:00', service: 'Morning', worship: 'Sabbath Day',
    assignments: { 'Usher Door': 'S. Naomi' }
  };
  await context.addInitScript(service => {
    localStorage.setItem('wds-cache-v1', JSON.stringify({
      services: [service], members: [], nameMap: {}, settings: {}
    }));
  }, cacheService);
  await page.reload();
  await page.waitForFunction(async () => {
    const { loaded, data } = await import('/app/store.js');
    return loaded.schedule && data.services.some(service => service.date === '2026-07-08');
  });
  // The app shows its own saved schedule before Firebase loads; the server
  // can only be confirmed once Firestore's cached snapshot has arrived, and
  // that snapshot must not replace the app's schedule.
  await page.waitForFunction(() => window.__fake?.delivered('schedule'));
  assert.equal(await page.evaluate(async () => {
    const { data } = await import('/app/store.js');
    return data.services.some(service => service.date === '2026-07-08');
  }), true, 'a cache-only snapshot keeps the app schedule');
  await page.evaluate(() => window.__fake.confirmScheduleServer());
  await page.waitForFunction(async empty => {
    const { data } = await import('/app/store.js');
    return !data.services.some(service => service.date === '2026-07-08') &&
      (empty ? data.services.length === 0 : data.services.length > 1);
  }, emptyServer);
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  const persisted = await page.evaluate(() => JSON.parse(localStorage.getItem('wds-cache-v1')));
  assert.equal(persisted.services.some(service => service.date === '2026-07-08'), false,
    'the complete server snapshot removes stale app-cache entries');
  assert.deepEqual(errors, []);
}

test('empty and partial Firestore caches preserve the app schedule until the server is authoritative', async t => {
  await t.test('empty Firestore cache', subtest => checkCacheSnapshot(subtest, 0));
  await t.test('partial Firestore cache', subtest => checkCacheSnapshot(subtest, 1));
});
