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
  const debug = await page.evaluate(async () => ({
    services: (await import('/app/store.js')).data.services.map(service => service.date),
    cached: JSON.parse(localStorage.getItem('wds-cache-v1')).services.map(service => service.date),
    limit: window.__fixture.cacheScheduleLimit,
    paths: window.__fake.paths('schedule/').length
  }));
  assert.ok(debug.services.includes('2026-07-08'), 'partial cache did not retain the custom schedule: ' + JSON.stringify(debug));

  await page.evaluate(() => window.__fake.confirmScheduleServer());
  await page.waitForFunction(async () => {
    const { data } = await import('/app/store.js');
    return !data.services.some(service => service.date === '2026-07-08') &&
      (window.__fixture.emptySchedule ? data.services.length === 0 : data.services.length > 1);
  });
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
