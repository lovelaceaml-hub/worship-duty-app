/* The Presider's Pick search also matches song lyrics (Anthony, 2026-12-12),
   with the matching words shown under the title. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn, tab } from './harness.mjs';

test('Pick finds a song by a line of its lyrics and shows that line', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url);
  await unlock(page);
  await signIn(page, 'B. Adam');
  await tab(page, 'songs');
  const guide = page.locator('#song-root .guide');
  await guide.waitFor();
  // Empty, the whole song list shows.
  assert.ok(await guide.locator('.guide-result').count() > 400, 'the whole list');
  await guide.locator('.guide-search').fill('resting on the seventh day');
  const hit = guide.locator('.guide-result[data-id="002"]');
  await hit.waitFor();
  assert.match(await hit.locator('.guide-lyric').innerText(), /resting on the seventh day/);
  assert.deepEqual(errors, []);
});
