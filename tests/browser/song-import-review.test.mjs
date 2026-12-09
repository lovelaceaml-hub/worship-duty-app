import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn } from './harness.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser?.close(); server?.stop(); });

async function signedIn(member) {
  const opened = await openPage(browser, server.url);
  await unlock(opened.page);
  await signIn(opened.page, member);
  return opened;
}

test('song import review checks catalog and authorization without creating a setlist', async () => {
  const { context, page, errors } = await signedIn('M. Ruth');
  const writesBefore = await page.evaluate(() => window.__fake.writes.length);
  const result = await page.evaluate(async () => {
    const { data } = await import('/app/store.js');
    const target = data.services.find(service => service.date === '2026-07-11' && service.service === 'Morning');
    const { prepareSongImportReview } = await import('/app/presider/import-review.js');
    return prepareSongImportReview([{ date: target.date, service: target.service, songNumber: '001', songTitle: 'Holy and Honorable Day' }]);
  });
  assert.equal(result.ok, true);
  assert.equal(result.review.serviceId, '2026-07-11_morning');
  assert.equal(result.review.rows[0].status, 'matched');
  assert.equal(await page.evaluate(() => window.__fake.writes.length), writesBefore);
  assert.deepEqual(errors, []);
  await context.close();
});

test('song import review denies a leader without song access and requires exact service context', async () => {
  const { context, page, errors } = await signedIn('S. Grace');
  const denied = await page.evaluate(async () => {
    const { data } = await import('/app/store.js');
    const target = data.services.find(service => service.date === '2026-07-11' && service.service === 'Morning');
    const { prepareSongImportReview } = await import('/app/presider/import-review.js');
    return prepareSongImportReview([{ date: target.date, service: target.service, songNumber: '001', songTitle: 'A song' }]);
  });
  assert.equal(denied.ok, false);
  assert.match(denied.reason, /Only the assigned Presider or a song editor/);
  const incomplete = await page.evaluate(async () => {
    const { prepareSongImportReview } = await import('/app/presider/import-review.js');
    return prepareSongImportReview([{ date: '2026-07-11', service: '', songNumber: '001', songTitle: 'A song' }]);
  });
  assert.equal(incomplete.ok, false);
  assert.match(incomplete.reason, /exact date and service/);
  assert.deepEqual(errors, []);
  await context.close();
});
