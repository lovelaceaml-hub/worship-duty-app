/* The Presider planner on Hosting's draft-only profile. Firebase is replaced
   by tests/fake; the production profile remains covered by flows.test.mjs and
   core.test.mjs. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn, tab, DESKTOP } from './harness.mjs';

let server, browser;
before(async () => {
  server = await startServer('.', { draftOnly: true });
  browser = await launch();
});
after(async () => {
  await browser?.close();
  server?.stop();
});

async function as(member, now = '2026-07-11T10:00:00-07:00', viewport) {
  const opened = await openPage(browser, server.url, { now, ...(viewport ? { viewport } : {}) });
  await unlock(opened.page);
  await signIn(opened.page, member);
  return opened;
}

const fakeDoc = (page, docPath) => page.evaluate(docPath => window.__fake.get(docPath), docPath);

test('an ordinary member does not see the Presider section', async () => {
  const { context, page, errors } = await as('S. Leah');
  assert.equal(await page.locator('nav.tabs [data-tab="songs"]').isVisible(), false);
  await tab(page, 'my');
  assert.equal(await page.locator('#view [data-act="open-songs"]').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a Presider drafts songs locally, opens the runsheet and keeps the draft on a tab round trip', async () => {
  const { context, page, errors } = await as('B. Adam', undefined, DESKTOP);
  const id = '2026-07-18_morning';
  const sourceSetlist = await fakeDoc(page, 'setlists/' + id);
  const sourceChoirSong = (await fakeDoc(page, 'schedule/' + id)).choirSong;

  assert.equal(await page.locator('nav.tabs [data-tab="songs"]').isVisible(), true);
  await tab(page, 'my');
  // The Presider row says where the songs stand and opens to plan them.
  const row = page.locator('#view [data-act="duty-row"][data-key="' + id + ':Presider"]');
  await row.locator('.duty-chip').waitFor();
  await row.click();
  await page.locator('#view .duty-item [data-act="open-songs"][data-service="' + id + '"]').click();

  const planner = page.locator('#song-root');
  await planner.locator('.builder').waitFor();
  await planner.getByText(/Draft only/).waitFor();

  const builder = planner.locator('.builder');
  await builder.waitFor();
  await builder.locator('.total', { hasText: '0 songs' }).waitFor();
  await planner.locator('[data-act="song-add"][data-id="001"]').click();
  await planner.locator('[data-act="song-add"][data-id="002"]').click();
  await builder.locator('.total', { hasText: '2 songs' }).waitFor();
  assert.equal(await builder.locator('[data-act="song-confirm"]').count(), 0);
  assert.equal(await builder.locator('[data-act="song-delete"]').count(), 0);
  assert.equal(await page.locator('[data-act="song-past-date"]').count(), 0);

  await planner.locator('[data-act="song-section"][data-section="home"]').click();
  const card = planner.locator('.svc-card').filter({ has: page.locator('[data-act="song-edit"][data-id="' + id + '"]') });
  await card.locator('[data-act="song-runsheet"]').click();
  await planner.locator('.runsheet').waitFor();
  assert.match(await planner.locator('.runsheet').innerText(), /Morning/);
  await planner.locator('[data-act="song-runsheet-close"]').click();
  await tab(page, 'schedule');
  await tab(page, 'songs');
  const returnedCard = planner.locator('.svc-card', { has: page.locator('[data-act="song-edit"][data-id="' + id + '"]') });
  await returnedCard.locator('.tag', { hasText: 'Draft' }).waitFor();
  await returnedCard.locator('[data-act="song-edit"][data-id="' + id + '"]').click();
  await planner.locator('.builder .total', { hasText: '2 songs' }).waitFor();

  assert.deepEqual(await fakeDoc(page, 'setlists/' + id), sourceSetlist, 'the Firestore fixture remains unchanged');
  assert.equal((await fakeDoc(page, 'schedule/' + id)).choirSong, sourceChoirSong, 'the choir field remains unchanged');
  assert.equal(await page.evaluate(() => window.__fake.writes.length), 0, 'no Firestore writes');
  assert.deepEqual(errors, []);
  await context.close();
});
