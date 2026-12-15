/* The Presider planner on Hosting's draft-only profile. Firebase is replaced
   by tests/fake; the production profile remains covered by flows.test.mjs and
   core.test.mjs. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn, tab, section, DESKTOP } from './harness.mjs';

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
  await row.waitFor();
  assert.equal(await row.locator('.duty-chip').count(), 0, 'no "No songs yet" chip');
  if (await row.getAttribute('aria-expanded') !== 'true') await row.click();
  await page.locator('#view .duty-item [data-act="open-songs"][data-service="' + id + '"]').click();

  // The prompt opens Home's guided Pick step for that service.
  const planner = page.locator('#song-root');
  const guide = planner.locator('.guide');
  await guide.waitFor();
  await planner.getByText(/Draft only|drafts/).first().waitFor();
  await planner.locator('.guide-row.is-current[data-id="' + id + '"]').waitFor();
  assert.equal(await guide.locator('.guide-prep li').count(), 0);
  for (const number of ['001', '002']) {
    await guide.locator('.guide-search').fill(number);
    await guide.locator('.guide-result[data-id="' + number + '"]').click();
    await guide.locator('.guide-prep .num', { hasText: number }).waitFor();
  }
  // The choir song is the schedule's: no Pick for it in a draft.
  assert.equal(await guide.locator('[data-act="song-slot"][data-slot="choir"]').count(), 0);
  await guide.locator('[data-act="song-step"][data-step="confirm"]').click();
  await guide.getByText('Draft only. Songs are not confirmed or shared in this preview.').waitFor();
  assert.equal(await guide.locator('[data-act="song-confirm"]').count(), 0);
  assert.equal(await page.locator('[data-act="song-past-date"]').count(), 0);
  await guide.locator('[data-act="song-step"][data-step="pick"]').click();

  await planner.locator('.guide-runsheet').click();
  await planner.locator('.runsheet').waitFor();
  assert.match(await planner.locator('.runsheet').innerText(), /Morning/);
  await planner.locator('[data-act="song-runsheet-close"]').click();
  await tab(page, 'schedule');
  await tab(page, 'songs');
  await planner.locator('.guide-prep .num', { hasText: '002' }).waitFor();
  await section(page, 'song-section', 'services');
  const returnedCard = planner.locator('.svc-card', { has: page.locator('[data-act="song-edit"][data-id="' + id + '"]') });
  await returnedCard.locator('.tag', { hasText: 'Draft' }).waitFor();
  await returnedCard.locator('[data-act="song-edit"][data-id="' + id + '"]').click();
  // Edit songs opens the list on Home (Anthony, 2026-12-12), with the draft.
  await planner.locator('.guide-row.is-current[data-id="' + id + '"]').waitFor();
  await guide.locator('.guide-prep .num', { hasText: '002' }).waitFor();
  assert.equal(await guide.locator('.guide-prep li').count(), 2);

  assert.deepEqual(await fakeDoc(page, 'setlists/' + id), sourceSetlist, 'the Firestore fixture remains unchanged');
  assert.equal((await fakeDoc(page, 'schedule/' + id)).choirSong, sourceChoirSong, 'the choir field remains unchanged');
  assert.equal(await page.evaluate(() => window.__fake.writes.length), 0, 'no Firestore writes');
  assert.deepEqual(errors, []);
  await context.close();
});
