/* The service-day Today card on My Duties and the first-run welcome, on the
   fake data. The fixture's Tuesday (TODAY, 2026-07-07) has a Third Day
   evening service at 8:00 PM, so the clock is set around it.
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

test('Today card counts down to the service with duties, team, songs and actions', async () => {
  const { context, page, errors, day } = await at(TODAY + 'T18:40:00-07:00', {
    fixture: { patch: { ['setlists/' + SERVICE]: { id: SERVICE, date: TODAY, worshipType: 'Third Day', serviceLabel: 'Evening', presider: 'B. Adam',
      songs: ['001', '015'], status: 'planned', updatedAt: 1, confirmedAt: 2, source: 'schedule' } } }
  });
  const card = page.locator('#view .today-card');
  await card.waitFor();
  // It is the first thing under the month in My Duty.
  assert.equal(await page.locator('#view .sch-period + .today-card').count(), 1);
  assert.equal(await card.getAttribute('data-today'), 'before');
  assert.equal((await card.locator('.today-countdown').textContent()).trim(), 'Starts in 1 h 20 min');
  assert.match(await card.locator('.today-sub').textContent(), /Evening service at 8:00 PM/);
  const rows = await card.locator('.today-duties li').allTextContents();
  assert.ok(rows.length >= 1 && rows.every(row => /8:00 PM/.test(row)), rows.join(' | '));
  const team = await card.locator('.today-team').first().textContent();
  assert.match(team, /Worship/);
  day.team.forEach(name => assert.ok(team.includes(name), name + ' is in ' + team));
  assert.ok(!team.includes(day.member), 'the member is not listed with themselves');
  await page.waitForFunction(() => document.querySelectorAll('.today-songs li').length === 2);
  const songs = await card.locator('.today-songs li').allTextContents();
  assert.match(songs[0], /^001 /);
  assert.equal(await card.locator('[data-act="duty-change-service"]').textContent(), 'Open service');
  assert.equal((await card.locator('[data-act="request-open"]').textContent()).trim(), "Can't make it");
  await shot(page, 'today-before');

  // The minute clock moves the countdown while the page is visible.
  await page.clock.setSystemTime(new Date(TODAY + 'T19:45:00-07:00'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(() => document.querySelector('.today-countdown')?.textContent.trim() === 'Starts in 15 min');

  // "Can't make it" opens the change request for that duty.
  await card.locator('[data-act="request-open"]').click();
  await page.locator('#request-note').waitFor();
  // The sheet opens on its first reason (screens/my-duties.js); Escape closes it.
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('reason-chip')), true);
  await page.keyboard.press('Escape');
  await page.locator('#request-note').waitFor({ state: 'detached' });

  // Open service goes to the service on the Schedule.
  await page.locator('#view .today-card [data-act="duty-change-service"]').click();
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.screen), 'schedule');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Today card shows Now during the service and thanks the member after it', async () => {
  const { context, page, errors } = await at(TODAY + 'T20:30:00-07:00');
  const card = page.locator('#view .today-card');
  await card.waitFor();
  assert.equal(await card.getAttribute('data-today'), 'now');
  assert.equal((await card.locator('.today-countdown').textContent()).trim(), 'Now');
  assert.match(await card.locator('.today-sub').textContent(), /started at 8:00 PM/);
  assert.equal(await card.locator('[data-act="request-open"]').count(), 0, 'no change request once it started');
  await shot(page, 'today-now');

  // Three hours after the start (the schedule gives no length), the card says thank you.
  await page.clock.setSystemTime(new Date(TODAY + 'T23:05:00-07:00'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.locator('#view .today-card.is-done').waitFor();
  assert.equal((await page.locator('#view .today-thanks-title').textContent()).trim(), 'Thank you for serving today');
  assert.equal(await page.locator('#view .today-card.is-done .today-check svg').count(), 1);
  await shot(page, 'today-thanks');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Today card uses the service length when the schedule has one, and is gone the next day', async () => {
  const opened = await at(TODAY + 'T21:10:00-07:00', { fixture: { patch: { ['schedule/' + SERVICE]: { minutes: 90 } } } });
  let card = opened.page.locator('#view .today-card');
  await card.waitFor();
  assert.equal(await card.getAttribute('data-today'), 'now');
  assert.match(await card.locator('.today-sub').textContent(), /until 9:30 PM/);
  await opened.page.clock.setSystemTime(new Date(TODAY + 'T21:31:00-07:00'));
  await opened.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await opened.page.locator('#view .today-card.is-done').waitFor();
  assert.deepEqual(opened.errors, []);
  await opened.context.close();

  const next = await at('2026-07-08T09:00:00-07:00');
  await next.page.locator('#view .schedule-calendar.is-mine').waitFor();
  assert.equal(await next.page.locator('#view .today-card').count(), 0);
  assert.deepEqual(next.errors, []);
  await next.context.close();
});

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
