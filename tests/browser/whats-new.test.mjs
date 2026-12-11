import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn } from './harness.mjs';

async function openSettings(page) {
  await page.locator('[data-slot="member"]').click();
  await page.locator('[data-slot="menu"] [data-view="settings"]').click();
  await page.locator('#view .account-head .screen-title', { hasText: 'Settings' }).waitFor();
}

/* The bell at the top of Settings opens What's new. Its blue dot shows
   until the popover has been seen once, and stays gone after a reload. */
test('What\'s new opens from the bell, closes with Escape, and its unread dot clears once seen', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url);
  await unlock(page);
  await signIn(page, 'S. Leah');
  await openSettings(page);

  const bell = page.locator('.whats-new-bell');
  assert.equal(await bell.getAttribute('aria-expanded'), 'false');
  assert.equal(await bell.getAttribute('aria-haspopup'), 'dialog');
  assert.equal(await page.locator('.whats-new-bell .whats-new-dot').count(), 1, 'unread dot before it is seen');

  await bell.click();
  const popover = page.getByRole('dialog', { name: 'What\'s new' });
  await popover.waitFor();
  assert.equal(await page.locator('.whats-new-bell').getAttribute('aria-expanded'), 'true');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'whats-new', 'focus moves into the popover');
  assert.deepEqual(await popover.locator('.whats-new-copy strong').allInnerTexts(),
    ['Ask Little Assistant anything', 'Request a change in one tap', 'Dark mode follows your phone']);
  assert.deepEqual((await popover.locator('.try-pill').allInnerTexts()).map(text => text.trim()), ['Try it →', 'Show me →', 'Got it →']);
  assert.equal(await page.locator('.whats-new-dot').count(), 0, 'the dot clears once seen');
  assert.equal(await page.evaluate(() => localStorage.getItem('wds-whats-new-seen')), '2026-12');

  await page.keyboard.press('Escape');
  await popover.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('whats-new-bell')), true, 'focus returns to the bell');

  // A tap outside closes it too.
  await page.locator('.whats-new-bell').click();
  await popover.waitFor();
  await page.locator('.account-head .screen-title').click();
  await popover.waitFor({ state: 'detached' });

  // "Show me" goes to My Duties.
  await page.locator('.whats-new-bell').click();
  await popover.getByRole('button', { name: 'Show me' }).click();
  await page.locator('#view h2.screen-title', { hasText: 'My Duties' }).waitFor();

  await page.reload();
  await page.locator('nav.tabs:not([hidden])').waitFor();
  await openSettings(page);
  assert.equal(await page.locator('.whats-new-dot').count(), 0, 'still read after a reload');
  assert.deepEqual(errors, []);
});

test('"Try it" in What\'s new opens the assistant', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url);
  await unlock(page);
  await signIn(page, 'S. Leah');
  await openSettings(page);
  await page.locator('.whats-new-bell').click();
  await page.getByRole('dialog', { name: 'What\'s new' }).getByRole('button', { name: 'Try it' }).click();
  await page.locator('#schedule-assistant-dialog[open]').waitFor();
  assert.deepEqual(errors, []);
});

/* Settings keeps its controls in grouped cards: the notifications switch,
   the calendar rows and the PIN row, with Sign out at the end. */
test('Settings shows grouped cards of rows', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url);
  await unlock(page);
  await signIn(page, 'S. Leah');
  await openSettings(page);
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
