import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn, openAssistant } from './harness.mjs';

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

test('assistant renders catalog-verified song review in place without a Firestore write', async () => {
  const { context, page, errors } = await signedIn('B. Adam');
  await page.evaluate(async () => {
    const { fb } = await import('/app/firebase.js');
    const original = fb.callable;
    fb.callable = name => name !== 'plannerAssistant' ? original(name) : async () => ({ data: {
      kind: 'import', documentType: 'songs', rows: [], skipped: 0,
      items: [{ date: '2026-07-11', service: 'Morning', songNumber: '001', songTitle: 'Holy and Honorable Day' },
        { date: '2026-07-11', service: 'Morning', songNumber: '', songTitle: 'A second song for the same service' }]
    } });
  });
  const writesBefore = await page.evaluate(() => window.__fake.writes.length);
  await openAssistant(page);
  const assistant = page.getByRole('dialog', { name: 'Little Assistant' });
  await assistant.getByRole('button', { name: 'Add attachment' }).click();
  await assistant.locator('#assistant-file').setInputFiles({
    name: 'songs.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWBkAAAAASUVORK5CYII=', 'base64')
  });
  await assistant.getByRole('button', { name: 'Check against song catalog' }).waitFor();
  await assistant.getByRole('button', { name: 'Check against song catalog' }).click();
  await assistant.getByText('Catalog 001 · Holy and Honorable Day', { exact: true }).waitFor();
  assert.equal(await assistant.getByText('2026-07-11 · Morning', { exact: true }).count(), 1);
  assert.equal(await page.evaluate(() => window.__fake.writes.length), writesBefore);
  assert.deepEqual(errors, []);
  await context.close();
});
