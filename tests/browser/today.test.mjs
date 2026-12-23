/* The What's new card shown once after sign-in, and its page, on the fake
   data. (The three-card welcome it replaces, and the service-day Today
   card, left in December 2026.)
   Run: node --test tests/browser/today.test.mjs
   SHOTS=<folder> also saves phone screenshots there. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { startServer, launch, openPage, unlock, signIn, tab, TODAY } from './harness.mjs';

const SERVICE = TODAY + '_evening';
const SHOTS = process.env.SHOTS || '';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); if (SHOTS) await fs.mkdir(SHOTS, { recursive: true }); });
after(async () => { await browser?.close(); server?.stop(); });

async function shot(page, name) {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: false });
}

/* A Worship member on that evening, and the others in Worship with them. */
async function evening(page) {
  return page.evaluate(id => {
    const assignments = window.__fixture.docs['schedule/' + id].assignments;
    const worship = window.WorshipDutyPermissions.DEPARTMENT_DUTIES.Worship.filter(duty => assignments[duty]);
    const member = assignments[worship[0]];
    return { member, duty: worship[0], team: worship.map(duty => assignments[duty]).filter(name => name !== member) };
  }, SERVICE);
}

async function at(now, options = {}) {
  const opened = await openPage(browser, server.url, Object.assign({ now }, options));
  const day = await evening(opened.page);
  await unlock(opened.page);
  await signIn(opened.page, day.member);
  if (!options.welcome) await tab(opened.page, 'my');
  return Object.assign(opened, { day });
}

test('What\'s new shows once per member on a device, as one card that leads to its page', async () => {
  const { context, page, errors, day } = await at(TODAY + 'T10:00:00-07:00', { welcome: true });
  const dialog = page.locator('dialog.welcome');
  await dialog.waitFor();
  assert.equal(await dialog.evaluate(el => el.open), true);
  assert.equal((await dialog.locator('#wn-title').textContent()).trim(), "What's new");
  // One card: a short summary, no slides.
  assert.equal(await dialog.locator('.wn-card').count(), 1);
  assert.ok(await dialog.locator('.wn-list li').count() >= 3);
  assert.equal(await dialog.locator('.welcome-dot, .welcome-next').count(), 0);
  await shot(page, 'whats-new-card');

  // Got it ends it, for good on this device.
  await dialog.locator('[data-act="welcome-done"]').click();
  assert.equal(await page.locator('dialog.welcome').count(), 0);
  await page.reload();
  await page.locator('nav.tabs:not([hidden])').waitFor();
  await page.waitForTimeout(500);
  assert.equal(await page.locator('dialog.welcome').count(), 0);
  await page.locator('.header [data-act="open-side-menu"]').click();
  await page.locator('[data-slot="menu"] [data-act="sign-out"]').click();
  await page.locator('#sign-in-member').waitFor();
  await signIn(page, day.member);
  await page.waitForTimeout(300);
  assert.equal(await page.locator('dialog.welcome').count(), 0);

  // Settings has a row to the What's new page.
  await page.locator('.header [data-act="open-side-menu"]').click();
  await page.locator('[data-slot="menu"] [data-view="settings"]').click();
  await page.locator('#view [data-act="account"][data-view="whats-new"]').click();
  await page.locator('#view .wn-page').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.screen), 'whats-new');
  assert.ok(await page.locator('#view .wn-section').count() >= 5);
  const change = page.locator('#view .wn-section').filter({
    has: page.getByRole('heading', { name: 'Ask for a change', exact: true })
  });
  assert.match(await change.innerText(), /Open the duty card.*swipe left.*Can't make it/is);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Learn more on the What\'s new card opens the What\'s new page', async () => {
  const opened = await openPage(browser, server.url, { welcome: true });
  await unlock(opened.page);
  await signIn(opened.page, 'S. Joanna');
  const dialog = opened.page.locator('dialog.welcome');
  await dialog.waitFor();
  await dialog.locator('[data-act="welcome-more"]').click();
  assert.equal(await opened.page.locator('dialog.welcome').count(), 0);
  await opened.page.locator('#view .wn-page').waitFor();
  assert.equal(await opened.page.locator('#view .screen-title').innerText(), "What's new");
  assert.deepEqual(opened.errors, []);
  await opened.context.close();
});
