import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn, tab } from './harness.mjs';

/* Countdown pills (app/ui/countdown.js): the selected pill fills left to
   right, then the next one is selected. Hover pauses it, a tap stops it for
   good, and Reduce Motion draws no fill and never moves on by itself. The
   tests shorten the 6s fill so they run quickly. Fake data only. */
let server, browser;
before(async () => {
  server = await startServer('.');
  browser = await launch();
});
after(async () => {
  await browser?.close();
  server?.stop();
});

const presiderFixture = { patch: { 'schedule/2026-07-18_morning': { assignments: { Presider: 'B. Adam' } } } };
const waitingFixture = { patch: {
  'schedule/2026-07-18_morning': { assignments: { 'Usher Door': 'S. Leah' }, needsReplacement: { 'Usher Door': { memberName: 'S. Leah', at: 1 } } },
  'requests/2026-07-25_morning_adam': { id: '2026-07-25_morning_adam', svcId: '2026-07-25_morning', name: 'B. Adam', memberId: 'B. Adam',
    requesterUid: 'member:B. Adam', date: '2026-07-25', service: 'Morning', duty: 'Usher Door', department: 'Usher Brothers', note: '', status: 'approved', createdAt: 1 }
} };

async function open(fixture, motion) {
  const opened = await openPage(browser, server.url, { fixture });
  await opened.page.emulateMedia({ reducedMotion: motion });
  await opened.page.addStyleTag({ content: ':root { --dur-countdown: .9s !important; }' });
  await unlock(opened.page);
  await signIn(opened.page, 'B. Adam');
  return opened;
}

const pagerText = page => page.locator('#song-root .guide-pager-text').innerText();

test('the Presider pager fills its bar, moves on, pauses on hover and stops after a tap', async () => {
  const { context, page, errors } = await open(presiderFixture, 'no-preference');
  await tab(page, 'songs');
  const pager = page.locator('#song-root .guide-pager .dp');
  await pager.waitFor();
  // The screen entrance holds other animations for a moment.
  await page.waitForFunction(() => !document.getElementById('view').hasAttribute('data-enter'));
  assert.match(await pagerText(page), /^Service 1 of [2-9]$/);
  assert.equal(await pager.getAttribute('data-countdown'), 'presider-guide');
  const fill = await page.locator('.dp-bar .countdown-fill').evaluate(el => {
    const style = getComputedStyle(el);
    return { name: style.animationName, origin: style.transformOrigin.split(' ')[0], position: style.position };
  });
  assert.deepEqual(fill, { name: 'countdown-fill', origin: '0px', position: 'absolute' });

  await page.waitForFunction(() => /^Service 2 of/.test(document.querySelector('#song-root .guide-pager-text')?.textContent || ''), null, { timeout: 5000 });

  // Hovering the pager holds it where it is.
  await pager.hover();
  const held = await pagerText(page);
  await page.waitForTimeout(1600);
  assert.equal(await pagerText(page), held, 'paused while hovered');

  // A tap on an arrow moves at once and stops the countdown for good.
  await pager.locator('[data-step="-1"]').click();
  await page.waitForFunction(() => /^Service 1 of/.test(document.querySelector('#song-root .guide-pager-text').textContent));
  await page.mouse.move(0, 0);
  assert.equal(await page.locator('#song-root .dp[data-countdown], #song-root .countdown-fill').count(), 0);
  await page.waitForTimeout(1600);
  assert.match(await pagerText(page), /^Service 1 of/, 'no autoplay after a tap');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Reduce Motion: the Presider pager has no fill and never moves on by itself', async () => {
  const { context, page, errors } = await open(presiderFixture, 'reduce');
  await tab(page, 'songs');
  await page.locator('#song-root .guide-pager .dp').waitFor();
  assert.equal(await page.locator('#song-root .dp[data-countdown], #song-root .countdown-fill').count(), 0);
  await page.waitForTimeout(1600);
  assert.match(await pagerText(page), /^Service 1 of/);
  assert.deepEqual(errors, []);
  await context.close();
});

const selected = dialog => dialog.locator('.little-go').evaluateAll(all => all.findIndex(button => button.classList.contains('is-on')));

test('Little’s waiting items: the selected button fills, the next is selected, and a tap stops it', async () => {
  const { context, page, errors } = await open(waitingFixture, 'no-preference');
  await page.waitForFunction(() => document.querySelector('.assistant-launch')?.dataset.alert === 'x');
  await page.locator('.assistant-launch').click();
  const dialog = page.getByRole('dialog', { name: 'Little Assistant' });
  await dialog.waitFor();
  const items = dialog.locator('.little-items');
  assert.equal(await items.getAttribute('data-countdown'), 'little-items');
  assert.equal(await dialog.locator('.little-go').count(), 3);
  assert.equal(await selected(dialog), 0);
  assert.equal(await dialog.locator('.little-go.is-on .countdown-fill').count(), 1);
  await page.waitForFunction(() => document.querySelectorAll('.little-go')[1]?.classList.contains('is-on'), null, { timeout: 5000 });
  assert.equal(await dialog.locator('.countdown-fill').count(), 1, 'only the selected one fills');

  // A tap on the items stops it where it is.
  await items.locator('.little-text').first().click();
  const at = await selected(dialog);
  assert.equal(await dialog.locator('.countdown-fill').count(), 0);
  await page.waitForTimeout(1600);
  assert.equal(await selected(dialog), at, 'no autoplay after a tap');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Reduce Motion: Little’s waiting items keep the first selected, with no fill', async () => {
  const { context, page, errors } = await open(waitingFixture, 'reduce');
  await page.waitForFunction(() => document.querySelector('.assistant-launch')?.dataset.alert === 'x');
  await page.locator('.assistant-launch').click();
  const dialog = page.getByRole('dialog', { name: 'Little Assistant' });
  await dialog.waitFor();
  assert.equal(await dialog.locator('.little-items[data-countdown], .countdown-fill').count(), 0);
  await page.waitForTimeout(1600);
  assert.equal(await selected(dialog), 0);
  assert.deepEqual(errors, []);
  await context.close();
});
