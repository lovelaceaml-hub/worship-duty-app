import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn, openAssistant } from './harness.mjs';

const tasksButton = page => page.locator('.header [data-slot="header-tasks"]');

/* Tasks (the header's checklist button) is the hub for requests, updates,
   notices and history. Its dot shows while something there is new, such as
   What's new not yet seen, and stays gone after a reload once the page has
   been opened. On the Tasks page, search stands in the button's place.
   Little's Recent activity opens the same page. */
test('the Tasks button opens Tasks, its dot clears once seen, and search shows there', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url);
  await unlock(page);
  await signIn(page, 'S. Leah');
  const button = tasksButton(page);
  assert.equal(await button.isVisible(), true);
  assert.equal(await page.locator('#search-open').isVisible(), false, 'search sits inside Tasks');
  assert.equal(await button.locator('.tasks-dot').isVisible(), true, 'a dot while What\'s new is unseen');
  assert.equal(await button.getAttribute('aria-label'), 'Tasks, something new');

  await button.click();
  await page.locator('#view .tasks-page').waitFor();
  assert.equal(await page.locator('#view .screen-title').innerText(), 'Tasks');
  assert.deepEqual((await page.locator('#view .tk-head').allInnerTexts()).map(text => text.replace(/ · \d+$/, '').trim()),
    ['Needs you', 'Waiting on your leader', 'Updates', 'Notices', 'History']);
  assert.equal(await page.locator('#search-open').isVisible(), true, 'search, top right, on Tasks');
  assert.equal(await button.isVisible(), false);
  assert.equal(await page.evaluate(() => localStorage.getItem('wds-whats-new-seen')), '2026-12');
  // A section folds and opens again.
  const updates = page.locator('#view .tk-head[data-key="updates"]');
  await updates.click();
  assert.equal(await page.locator('#view .tk-head[data-key="updates"]').getAttribute('aria-expanded'), 'false');
  await page.locator('#view .tk-head[data-key="updates"]').click();
  assert.equal(await page.locator('#view .tk-head[data-key="updates"]').getAttribute('aria-expanded'), 'true');
  // Notices leads to the What's new page.
  await page.locator('#view .tk-row [data-view="whats-new"]').click();
  await page.locator('#view .wn-page').waitFor();

  await page.reload();
  await page.locator('nav.tabs:not([hidden])').waitFor();
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => localStorage.getItem('wds-whats-new-seen')), '2026-12', 'still seen after a reload');
  assert.deepEqual(errors, []);
});

test('Little\'s Recent activity opens the Tasks page, with the member\'s duty changes', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url);
  await unlock(page);
  await signIn(page, 'S. Leah');
  await page.evaluate(() => {
    localStorage.setItem('wds-alerts-S. Leah', JSON.stringify([{ t: Date.now(), change: 'added', txt: 'New duty: Test duty · Sat, Jul 11' }]));
  });
  await openAssistant(page);
  const entry = page.locator('#schedule-assistant-dialog [data-act="assistant-activity"]');
  await entry.waitFor();
  assert.equal(await entry.evaluate(el => el.classList.contains('has-dot')), true, 'a dot while something is unseen');
  await entry.click();
  await page.locator('#view .tasks-page').waitFor();
  await page.locator('#schedule-assistant-dialog').waitFor({ state: 'hidden' });
  assert.match(await page.locator('#view .tk-group[data-key="updates"]').innerText(), /New duty: Test duty/);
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
