/* The header's icon group (Recent activity, View options, More), the compact
   header on scroll, and section labels pinned under it, on a phone. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn, tab } from './harness.mjs';

const tools = page => ({
  activity: page.locator('.header-tools [data-act="header-sheet"][data-sheet="activity"]'),
  options: page.locator('.header-tools [data-act="header-sheet"][data-sheet="options"]'),
  more: page.locator('.header-tools [data-act="header-more"]')
});

async function signedIn(t, member, options = {}) {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const opened = await openPage(browser, server.url, options);
  await unlock(opened.page);
  await signIn(opened.page, member);
  return opened;
}

test('header icons: Recent activity and More open their sheets, View options only where a page has filters', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam', { scheduleView: 'day' });
  const { activity, options, more } = tools(page);
  const sheet = page.locator('dialog.ux-sheet');

  // Thin outline icons in one set, 38px targets with no box.
  for (const button of [activity, more]) {
    await button.waitFor();
    const box = await button.boundingBox();
    assert.equal(Math.round(box.width), 38);
    assert.equal(await button.locator('svg.ic').getAttribute('stroke-width'), '1.5');
    assert.equal(await button.evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)');
  }

  // Recent activity.
  await activity.click();
  await sheet.waitFor();
  assert.equal(await sheet.locator('h2').innerText(), 'Recent activity');
  assert.equal(await activity.getAttribute('aria-expanded'), 'true');
  assert.ok(await sheet.locator('.ux-group, .ux-empty').count() > 0);
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'hidden' });
  await page.locator('.header-tools [data-sheet="activity"][aria-expanded="false"]').waitFor();

  // Schedule has filters: View options shows them, and they work.
  await tab(page, 'schedule');
  await options.waitFor();
  await options.click();
  await sheet.waitFor();
  assert.equal(await sheet.locator('h2').innerText(), 'View options');
  const select = sheet.locator('select[data-change="department-filter"]');
  await select.selectOption('Media');
  await page.waitForTimeout(200);
  assert.equal(await page.locator('#view select[data-change="department-filter"]').inputValue(), 'Media', 'the page follows the sheet');
  assert.equal(await select.inputValue(), 'Media');
  const past = sheet.locator('[data-act="toggle-past"]');
  if (await past.count()) {
    const before = await past.innerText();
    await past.click();
    await page.waitForTimeout(200);
    assert.notEqual(await sheet.locator('[data-act="toggle-past"]').innerText(), before, 'the copy follows the page');
  }
  await sheet.locator('[data-act="header-sheet-close"]').click();
  await sheet.waitFor({ state: 'hidden' });
  // The closed sheet keeps no copies.
  await page.waitForFunction(() => document.querySelectorAll('[data-change="department-filter"]').length === 1);
  await page.locator('#view select[data-change="department-filter"]').selectOption('All');

  // My Duties has no filters: no View options.
  await tab(page, 'my');
  await page.waitForTimeout(100);
  assert.equal(await options.isVisible(), false);

  // Manage home: the departments switch and the sort.
  await tab(page, 'manage');
  await options.waitFor();
  await options.click();
  await sheet.waitFor();
  await sheet.locator('[data-act="manage-scope"][data-scope="all"]').click();
  await page.locator('#view [data-act="manage-scope"][data-scope="all"][aria-pressed="true"]').waitFor();
  await sheet.locator('[data-act="manage-scope"][data-scope="all"][aria-pressed="true"]').waitFor();
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'hidden' });

  // More opens the side menu.
  await more.click();
  await page.locator('[data-slot="menu"]:not([hidden])').waitFor();
  assert.equal(await more.getAttribute('aria-expanded'), 'true');
  await page.keyboard.press('Escape');
  assert.deepEqual(errors, []);
});

test('Recent activity lists the member\'s own duty changes and requests', async t => {
  const { page } = await signedIn(t, 'S. Leah');
  await tab(page, 'my');
  await page.evaluate(() => {
    localStorage.setItem('wds-alerts-S. Leah', JSON.stringify([{ t: Date.now(), change: 'added', txt: 'New duty: Test duty · Sat, Jul 11' }]));
  });
  await tools(page).activity.click();
  const sheet = page.locator('dialog.ux-sheet');
  await sheet.waitFor();
  assert.match(await sheet.innerText(), /New duty: Test duty/);
  assert.equal(await tools(page).options.isVisible(), false, 'no filters on My Duties');
});

test('a phone header compacts on scroll and section labels stay pinned under it', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam', { scheduleView: 'week' });
  const html = page.locator('html');
  for (const [name, label] of [['schedule', '#view .week-title'], ['manage', '#view .department-list-head']]) {
    await tab(page, name);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(150);
    assert.equal(await html.getAttribute('data-header-compact'), null);
    await page.evaluate(() => window.scrollTo(0, 900));
    await page.waitForTimeout(250);
    assert.equal(await html.getAttribute('data-header-compact'), '', name + ': compact after scrolling');
    const header = await page.locator('.app > .header').boundingBox();
    assert.equal(Math.round(header.y), 0, name + ': header stays at the top');
    const pinned = await page.locator(label).evaluate(el => ({ top: el.getBoundingClientRect().top, position: getComputedStyle(el).position }));
    assert.equal(pinned.position, 'sticky');
    assert.ok(Math.abs(pinned.top - 66) <= 1, name + ': label pinned under the header, at ' + pinned.top);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(250);
    assert.equal(await html.getAttribute('data-header-compact'), null, name + ': full size back at the top');
  }
  // My Duties: the day's date tile stays in view.
  await tab(page, 'my');
  const card = page.locator('#view .duty-card').nth(1);
  await card.evaluate(el => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 40));
  await page.waitForTimeout(250);
  const tile = await card.locator('.duty-date').boundingBox();
  assert.ok(tile.y >= 66, 'the date tile sits below the header');
  assert.deepEqual(errors, []);
});

test('a 375px phone fits the search button, the icons and the initials in the header', async t => {
  const { page } = await signedIn(t, 'B. Adam', { viewport: { width: 375, height: 812 } });
  await tab(page, 'schedule');
  // The search builder's button goes first in the same group.
  await page.evaluate(() => {
    const button = Object.assign(document.createElement('button'), { type: 'button', id: 'search-open', className: 'header-icon' });
    button.setAttribute('aria-label', 'Search');
    document.querySelector('.header-tools').prepend(button);
  });
  const sizes = await page.evaluate(() => {
    const header = document.querySelector('.app > .header').getBoundingClientRect();
    const chip = document.querySelector('[data-slot="member"]').getBoundingClientRect();
    return { right: chip.right, header: header.right, overflow: document.documentElement.scrollWidth - innerWidth };
  });
  assert.ok(sizes.right <= sizes.header + 0.5, 'the initials stay inside the header');
  assert.equal(sizes.overflow, 0, 'nothing scrolls sideways');
});
