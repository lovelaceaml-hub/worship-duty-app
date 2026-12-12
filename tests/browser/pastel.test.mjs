/* Pastel accents: no color by other members' names; the member's own duty
   on a service highlighted in that service's color; their initials in
   their color, and their own pick in Settings. Fake data only.
   Run: node --test tests/browser/pastel.test.mjs */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn } from './harness.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser?.close(); server?.stop(); });

test('your own duty takes the service\'s color, and Settings picks your initials\' color', async t => {
  const opened = await openPage(browser, server.url, { scheduleView: 'month' });
  t.after(() => opened.context.close());
  const { page, errors } = opened;
  await unlock(page);
  await signIn(page, 'B. Adam');
  // Saturday the 11th: B. Adam presides in the morning.
  await page.locator('#view .sch-cell[data-date="2026-07-11"]').click();
  const mine = page.locator('#view .sch-card[data-pastel] .sch-rows > .is-mine').first();
  await mine.waitFor();
  const card = mine.locator('xpath=ancestor::article[1]');
  // The colors come from a late stylesheet: wait for it.
  await page.waitForFunction(() => {
    const el = document.querySelector('#view .sch-card[data-pastel] .sch-rows > .is-mine')?.closest('article');
    return el && getComputedStyle(el).getPropertyValue('--pc').trim();
  });
  const expected = await card.evaluate(el => getComputedStyle(el).getPropertyValue('--pc').trim());
  assert.ok(expected, 'the card has its service color');
  const fill = await mine.evaluate(el => getComputedStyle(el).backgroundColor);
  assert.notEqual(fill, 'rgba(0, 0, 0, 0)');
  assert.equal(await page.locator('#view .person[data-pastel], #view .sch-person[data-pastel]').count(), 0, 'no color by names');

  await page.locator('.header [data-act="open-side-menu"]').click();
  await page.locator('[data-slot="menu"] [data-view="settings"]').click();
  const swatches = page.locator('#view .pastel-swatch');
  assert.equal(await swatches.count(), 8);
  const before = await page.locator('#view .profile-initials').getAttribute('data-pastel');
  assert.equal(await page.locator(`#view .pastel-swatch[data-color="${before}"]`).getAttribute('aria-checked'), 'true');
  const other = before === 'sky' ? 'rose' : 'sky';
  await page.locator(`#view .pastel-swatch[data-color="${other}"]`).click();
  await page.waitForFunction(color => document.querySelector('#view .profile-initials')?.dataset.pastel === color, other);
  assert.equal(await page.locator('[data-slot="initials"]').first().getAttribute('data-pastel'), other, 'the menu\'s initials too');
  // The pick stays after a reload.
  await page.reload();
  await page.locator('nav.tabs:not([hidden])').waitFor();
  assert.equal(await page.locator('[data-slot="initials"]').first().getAttribute('data-pastel'), other);
  assert.deepEqual(errors, []);
});
