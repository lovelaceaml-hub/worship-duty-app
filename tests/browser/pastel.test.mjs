/* Pastel accents: each member's color by their name in the schedule and
   on their initials, and the member's own pick in Settings. Fake data only.
   Run: node --test tests/browser/pastel.test.mjs */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn } from './harness.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser?.close(); server?.stop(); });

test('names carry their member\'s color, and Settings picks your own', async t => {
  const opened = await openPage(browser, server.url, { scheduleView: 'month' });
  t.after(() => opened.context.close());
  const { page, errors } = opened;
  await unlock(page);
  await signIn(page, 'B. Adam');
  const names = page.locator('#view .sch-rows dd .person');
  await names.first().waitFor();
  const colors = await names.evaluateAll(els => els.map(el => el.dataset.pastel));
  assert.ok(colors.length && colors.every(Boolean), 'every name has a color: ' + colors);
  const dot = await names.first().evaluate(el => getComputedStyle(el, '::before').backgroundColor);
  assert.notEqual(dot, 'rgba(0, 0, 0, 0)', 'a colored dot');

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
