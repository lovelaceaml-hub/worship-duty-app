import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn } from './harness.mjs';

/* The Schedule opens on this week's services as plain cards. Month shows
   the calendar, and the app remembers the choice. */
test('the Schedule opens on This week and remembers Month', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url, { scheduleView: null });
  await unlock(page);
  await signIn(page, 'S. Leah');
  await page.getByRole('heading', { name: 'This week' }).waitFor();
  const week = page.getByRole('group', { name: 'View' });
  assert.equal(await week.getByRole('button', { name: 'Week' }).getAttribute('aria-pressed'), 'true');
  const first = page.locator('.week-card').first();
  assert.match(await first.locator('.week-card-head strong').innerText(), /^Tue, Jul 7 · Evening$/);
  assert.equal(await first.locator('.week-rows dt').first().innerText(), 'Presider');
  assert.ok((await page.locator('.week-card .is-mine dd', { hasText: 'You' }).count()) > 0, 'the member sees "You" on their own duty');
  await week.getByRole('button', { name: 'Month' }).click();
  await page.locator('.calendar').waitFor();
  await page.reload();
  await page.locator('.calendar').waitFor();
  assert.equal(await page.getByRole('heading', { name: 'This week' }).count(), 0);
  assert.deepEqual(errors, []);
});

/* The account menu is a side menu from the left. The LV mark and the
   initials both open it; Escape and the shade behind it close it. */
test('the LV mark opens the side menu with the account items', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url);
  await unlock(page);
  await signIn(page, 'S. Leah');
  const menu = page.getByRole('menu', { name: 'Your account' });
  await page.getByRole('button', { name: 'Open menu' }).click();
  await menu.waitFor();
  const box = await menu.boundingBox();
  assert.equal(Math.round(box.x), 0, 'the menu sits on the left edge');
  assert.ok(await menu.getByRole('menuitem', { name: 'Settings' }).isVisible());
  assert.ok(await menu.getByRole('menuitem', { name: 'Sign out' }).isVisible());
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'hidden' });
  await page.locator('[data-slot="member"]').click();
  await menu.waitFor();
  await page.mouse.click(380, 400);
  await menu.waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'Open menu' }).click();
  await menu.getByRole('menuitem', { name: 'Settings' }).click();
  await page.locator('[data-slot="screen"]', { hasText: 'Settings' }).waitFor();
  assert.deepEqual(errors, []);
});

/* A member signs in once on a device and stays in: closing the app (a new
   tab in the same browser) keeps them signed in until they tap Sign out. */
test('the sign-in is kept after the app is closed until Sign out', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { context, page, errors } = await openPage(browser, server.url);
  await unlock(page);
  await signIn(page, 'S. Leah');
  const url = page.url();
  await page.close();
  const reopened = await context.newPage();
  await reopened.goto(url);
  await reopened.waitForFunction(() => !document.querySelector('nav.tabs').hidden);
  assert.equal(await reopened.locator('#sign-in-member').count(), 0, 'no sign-in screen after reopening');
  await reopened.locator('[data-act="open-side-menu"]').click();
  await reopened.getByRole('menuitem', { name: 'Sign out' }).click();
  await reopened.locator('#sign-in-member').waitFor();
  await reopened.reload();
  await reopened.locator('#sign-in-member').waitFor();
  assert.deepEqual(errors, []);
});
