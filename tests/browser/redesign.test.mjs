import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn } from './harness.mjs';

/* The Schedule opens on Month; the member can pick Week in View options,
   and the app remembers it. */
test('the Schedule opens on Month and remembers Week', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url, { scheduleView: null });
  await unlock(page);
  await signIn(page, 'S. Leah');
  await page.locator('#view .sch-period .mc-label', { hasText: 'July' }).waitFor();
  const card = page.locator('.sch-card[data-next]');
  assert.match(await card.locator('.sch-card-title').innerText(), /Evening/);
  assert.equal(await card.locator('.sch-dept-name').first().innerText(), 'Usher Sisters', 'her own department');
  assert.ok((await card.locator('.is-mine dd', { hasText: 'S. Leah' }).count()) > 0, 'the member sees their own name on their duty');
  await page.locator('.header [data-act="schedule-filters"]').click();
  await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Week' }).click();
  await page.getByRole('heading', { name: 'This week' }).waitFor();
  await page.reload();
  await page.getByRole('heading', { name: 'This week' }).waitFor();
  assert.equal(await page.locator('#view .sch-grid > .sch-cell').count(), 7);
  assert.deepEqual(errors, []);
});

/* A day card shows the service open; its page shows the songs, the member's own
   duty with "Can't make it", and each department's duties. */
test('a Schedule day card is open and leads to the service page', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url, { scheduleView: 'week' });
  await unlock(page);
  await signIn(page, 'B. Adam');
  await page.locator('.sch-cell[data-date="2026-07-11"]').click();
  const card = page.locator('.sch-card[data-service="2026-07-11_morning"]');
  // The Saturday morning service has a real song list (tests/fake/fixture.js).
  await card.locator('.sch-song', { hasText: '001 Holy and Honorable Day' }).waitFor();
  assert.ok(await card.locator('.sch-rows > div').count() > 3, 'open, with every duty');
  assert.equal(await card.locator('.sch-rows > div[hidden]').count(), 0);
  await card.locator('.sch-card-head').click();
  const detail = page.locator('.sch-detail[data-service="2026-07-11_morning"]');
  await detail.waitFor();
  assert.equal(await detail.locator('.sch-songs-title').first().innerText(), '001 Holy and Honorable Day');
  assert.equal(await detail.locator('.sch-group-name').first().innerText(), 'Worship');
  assert.ok((await detail.locator('.sch-group-rows .is-mine', { hasText: 'B. Adam' }).count()) > 0);
  // One "Can't make it" for the service; with more than one duty it asks which.
  assert.equal(await detail.locator('.sch-cant').count(), 1);
  const several = await detail.locator('[data-act="schedule-cant-pick"]').count();
  if (several) {
    await detail.locator('[data-act="schedule-cant-pick"]').click();
    assert.ok(await detail.locator('#sch-cant-which .sch-cant-duty').count() > 1, 'one choice per duty');
  }
  const cant = detail.locator('[data-act="schedule-cant-make"]').first();
  const duty = await cant.getAttribute('data-duty');
  await cant.click();
  await page.locator(`form.request-sheet[data-service="2026-07-11_morning"][data-duty="${duty}"]`).waitFor();
  assert.equal(await page.evaluate(() => !!document.activeElement?.closest('.request-sheet')), true, 'focus moves into the sheet');
  assert.deepEqual(errors, []);
});

/* "Skip to content" shows only for keyboard focus, and a long Schedule has
   a button that scrolls to its end. */
test('the skip link stays hidden for a click and there is no scroll-to-end button', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url, { scheduleView: 'week' });
  await unlock(page);
  await signIn(page, 'B. Adam');
  const skip = page.locator('.skip-link');
  await skip.evaluate(link => link.focus());
  assert.equal(await skip.evaluate(link => getComputedStyle(link).opacity), '0', 'a script focus does not show it');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await skip.evaluate(link => link === document.activeElement), true);
  // Shown once its fade-in ends.
  await skip.evaluate(link => Promise.all(link.getAnimations().map(animation => animation.finished.catch(() => {}))));
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.skip-link')).opacity === '1', null, { timeout: 2000 }).catch(() => {});
  assert.equal(await skip.evaluate(link => getComputedStyle(link).opacity), '1', 'keyboard focus shows it');
  assert.equal(await page.locator('.scroll-end').count(), 0, 'no scroll-to-end button');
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
  await page.locator('.header [data-act="open-side-menu"]').click();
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
