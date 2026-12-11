/* The first-run welcome, on the fake data. The fixture's Tuesday (TODAY,
   2026-07-07) has a Third Day evening service at 8:00 PM, the member's
   next duty, so the clock is set before it. (The service-day Today card
   left My Duty in December 2026.)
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

test('the welcome shows once per member on a device, and again from Settings', async () => {
  const { context, page, errors, day } = await at(TODAY + 'T10:00:00-07:00', { welcome: true });
  const dialog = page.locator('dialog.welcome');
  await dialog.waitFor();
  assert.equal(await dialog.evaluate(el => el.open), true);
  assert.equal((await dialog.locator('#welcome-title-0').textContent()).trim(), "Here's your next duty");
  // Their real next duty: tonight's.
  const duty = await dialog.locator('[data-welcome-duty]').textContent();
  assert.match(duty, /Tuesday, July 7/);
  assert.match(duty, /8:00 PM/);
  assert.equal(await dialog.locator('.welcome-dot.is-on').count(), 1);
  await shot(page, 'welcome-1');

  await dialog.locator('.welcome-next').click();
  assert.equal(await dialog.getAttribute('data-step'), '1');
  await page.waitForTimeout(500);
  await shot(page, 'welcome-2');
  // A swipe to the left moves on one card.
  const box = await dialog.locator('.welcome-viewport').boundingBox();
  await page.mouse.move(box.x + box.width * .8, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * .2, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  assert.equal(await dialog.getAttribute('data-step'), '2');
  assert.equal((await dialog.locator('.welcome-next').textContent()).trim(), 'Done');
  assert.equal(await dialog.locator('[data-act="welcome-availability"]').isVisible(), true);
  await page.waitForTimeout(500);
  await shot(page, 'welcome-3');
  await dialog.locator('.welcome-next').click();
  assert.equal(await page.locator('dialog.welcome').count(), 0);

  // Not again after a reload or signing in again.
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

  // Settings shows it again; Skip ends it.
  await page.locator('.header [data-act="open-side-menu"]').click();
  await page.locator('[data-slot="menu"] [data-view="settings"]').click();
  await page.locator('#view [data-act="welcome-again"]').click();
  await dialog.waitFor();
  await dialog.locator('[data-act="welcome-skip"]').click();
  assert.equal(await page.locator('dialog.welcome').count(), 0);

  // The Availability button on the last card goes to Availability.
  await page.locator('#view [data-act="welcome-again"]').click();
  await dialog.locator('.welcome-next').click();
  await dialog.locator('.welcome-next').click();
  await dialog.locator('[data-act="welcome-availability"]').click();
  await page.waitForTimeout(300);
  assert.equal(await page.locator('dialog.welcome').count(), 0);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.screen), 'availability');
  assert.deepEqual(errors, []);
  await context.close();
});

test('the welcome says "No duties yet" to a member with none', async () => {
  const opened = await openPage(browser, server.url, { welcome: true });
  await unlock(opened.page);
  await signIn(opened.page, 'S. Joanna');
  const dialog = opened.page.locator('dialog.welcome');
  await dialog.waitFor();
  assert.match(await dialog.locator('[data-welcome-duty]').textContent(), /No duties yet/);
  await dialog.locator('[data-act="welcome-skip"]').click();
  assert.equal(await opened.page.locator('dialog.welcome').count(), 0);
  assert.deepEqual(opened.errors, []);
  await opened.context.close();
});
