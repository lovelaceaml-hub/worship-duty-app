import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn, openAssistant } from './harness.mjs';

const activityEntry = page => page.locator('#schedule-assistant-dialog [data-act="assistant-activity"]');
const sheet = page => page.locator('dialog.ux-sheet[open]');

/* What's new lives in Recent activity, opened from inside Little
   Assistant. Its entry carries a dot until the sheet has been opened once
   for the current list, and the dot stays gone after a reload. */
test('What\'s new sits in Recent activity, and its unread dot clears once seen', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url);
  await unlock(page);
  await signIn(page, 'S. Leah');
  assert.equal(await page.locator('.header [aria-label^="Recent activity"]').count(), 0, 'not in the header');

  await openAssistant(page);
  const button = activityEntry(page);
  await button.waitFor();
  assert.equal(await button.evaluate(el => el.classList.contains('has-dot')), true, 'unread dot before it is seen');
  assert.equal(await button.getAttribute('aria-description'), 'New');
  assert.equal(await button.locator('.assistant-activity-dot').evaluate(el => getComputedStyle(el).width), '7px', 'a small dot');

  await button.click();
  const open = sheet(page);
  await open.waitFor();
  assert.equal(await open.locator('#ux-sheet-title').innerText(), 'Recent activity');
  const news = open.locator('.ux-whats-new');
  assert.deepEqual(await news.locator('.whats-new-copy strong').allInnerTexts(),
    ['Ask Little Assistant anything', 'Request a change in one tap', 'Dark mode follows your phone']);
  assert.deepEqual((await news.locator('.try-pill').allInnerTexts()).map(text => text.trim()), ['Try it →', 'Show me →', 'Got it →']);
  assert.equal(await page.evaluate(() => localStorage.getItem('wds-whats-new-seen')), '2026-12');

  // "Show me" goes to the Schedule's My Duty view and closes the sheet and the assistant.
  await news.getByRole('button', { name: 'Show me' }).click();
  await page.locator('#view .schedule-calendar.is-mine').waitFor();
  await page.locator('dialog.ux-sheet[open]').waitFor({ state: 'detached' }).catch(() => {});
  assert.equal(await page.locator('dialog.ux-sheet[open]').count(), 0);

  await page.reload();
  await page.locator('nav.tabs:not([hidden])').waitFor();
  await openAssistant(page);
  await activityEntry(page).waitFor();
  assert.equal(await activityEntry(page).evaluate(el => el.classList.contains('has-dot')), false, 'still read after a reload');
  assert.deepEqual(errors, []);
});

test('"Try it" in What\'s new goes back to the assistant', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url);
  await unlock(page);
  await signIn(page, 'S. Leah');
  await openAssistant(page);
  await activityEntry(page).click();
  await sheet(page).locator('.ux-whats-new').getByRole('button', { name: 'Try it' }).click();
  await page.locator('dialog.ux-sheet[open]').waitFor({ state: 'detached' }).catch(() => {});
  assert.equal(await page.locator('dialog.ux-sheet[open]').count(), 0);
  await page.locator('#schedule-assistant-dialog[open]').waitFor();
  assert.deepEqual(errors, []);
});

/* Settings keeps its controls in grouped cards: the notifications switch,
   the calendar rows and the PIN row, with Sign out at the end. The side
   menu opens it. */
test('Settings shows grouped cards of rows', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url);
  await unlock(page);
  await signIn(page, 'S. Leah');
  await page.locator('.header [data-act="open-side-menu"]').click();
  await page.locator('[data-slot="menu"] [data-view="settings"]').click();
  await page.locator('#view .account-head .screen-title', { hasText: 'Settings' }).waitFor();
  assert.equal(await page.locator('[data-slot="menu"]').isHidden(), true, 'the menu closes behind it');
  const labels = await page.locator('.settings .settings-label').allInnerTexts();
  assert.ok(labels.includes('Security'), 'a Security group');
  assert.ok(labels.includes('Calendar and help'), 'a Calendar and help group');
  assert.equal(await page.locator('.settings-row[data-act="pin-open"]').count(), 1);
  assert.equal(await page.locator('.settings-sign-out[data-act="sign-out"]').count(), 1);
  const help = page.locator('.settings-row[data-key="calendar-help"]');
  if (await help.count()) {
    await help.click();
    await page.locator('#calendar-help').waitFor();
    assert.equal(await page.locator('.settings-row[data-key="calendar-help"]').getAttribute('aria-expanded'), 'true');
  }
  assert.deepEqual(errors, []);
});
