import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn } from './harness.mjs';

test('song history transactions preserve concurrent entries and metadata', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url, {
    fixture: { patch: { 'songStats/001': {
      songId: '001', timesSung: 1, lastSung: '2026-01-01', metadata: 'preserve me',
      history: [{ date: '2026-01-01', service: 'original', by: 'S. Grace' }]
    } } }
  });
  await unlock(page);
  await signIn(page, 'M. Ruth');
  await page.locator('nav.tabs [data-tab="songs"]').click();
  // The planner (and song-lib.js, which these helpers use) is loaded once it
  // has mounted, not when its placeholder shows.
  await page.locator('#song-root[data-mounted]').waitFor();

  const result = await page.evaluate(async () => {
    const { fb } = await import('/app/firebase.js');
    const { addPastDate, removePastEntry } = await import('/app/presider/data.js');
    const transaction = fb.runTransaction;
    let concurrentEntry = 0;
    fb.runTransaction = (db, operation) => transaction(db, tx => operation({
      ...tx,
      get: async ref => {
        const current = window.__fake.get(ref.path);
        window.__fake.set(ref.path, {
          ...current,
          history: current.history.concat({ date: '2026-02-01', service: 'external-' + ++concurrentEntry, by: 'Signal' })
        });
        return tx.get(ref);
      }
    }));
    const add = await addPastDate('001', '2026-06-01');
    const afterAdd = window.__fake.get('songStats/001');
    const raceTransaction = fb.runTransaction;
    fb.runTransaction = transaction;
    const duplicate = await addPastDate('001', '2026-06-01');
    const invalidDate = await addPastDate('001', '2026-02-31');
    const futureDate = await addPastDate('001', '2026-07-08');
    fb.runTransaction = raceTransaction;
    await removePastEntry('001', 'original');
    const runTransaction = fb.runTransaction;
    fb.runTransaction = async () => { throw new Error('simulated write failure'); };
    const failedAdd = await addPastDate('001', '2026-06-02');
    fb.runTransaction = runTransaction;
    return { add, afterAdd, duplicate, invalidDate, futureDate, afterRemove: window.__fake.get('songStats/001'), failedAdd };
  });
  assert.equal(result.add, 'saved');
  assert.equal(result.duplicate, 'exists', 'the same song and date are idempotent');
  assert.equal(result.invalidDate, false);
  assert.equal(result.futureDate, false);
  assert.equal(result.failedAdd, false, 'transaction failures are reported without throwing from the error handler');
  assert.equal(result.afterAdd.metadata, 'preserve me');
  assert.deepEqual(result.afterAdd.history.map(entry => entry.service), ['original', 'external-1', 'backfill-2026-06-01-001']);
  assert.equal(result.afterRemove.metadata, 'preserve me');
  assert.deepEqual(result.afterRemove.history.map(entry => entry.service), ['external-1', 'backfill-2026-06-01-001', 'external-2']);
  assert.deepEqual(errors, []);
});

test('non-song-editors cannot call history mutation helpers directly', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url);
  await unlock(page);
  await signIn(page, 'S. Leah');
  const result = await page.evaluate(async () => {
    const { addPastDate, removePastEntry } = await import('/app/presider/data.js');
    const before = window.__fake.writes.length;
    const added = await addPastDate('001', '2026-06-01');
    await removePastEntry('001', 'original');
    return { added, writes: window.__fake.writes.length - before };
  });
  assert.equal(result.added, false);
  assert.equal(result.writes, 0);
  assert.deepEqual(errors, []);
});
