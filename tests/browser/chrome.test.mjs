/* The header: the two-line menu button on the left; search, Recent
   activity, View options and More on the right; the compact header on
   scroll, and section labels pinned under it, on a phone. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn, tab } from './harness.mjs';

const tools = page => ({
  activity: page.locator('.header-tools [data-act="header-sheet"][data-sheet="activity"]'),
  options: page.locator('.header-tools [data-act="header-sheet"][data-sheet="options"]')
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

test('header: the menu button and More open the side menu, View options holds a phone screen\'s filters', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam', { scheduleView: 'day' });
  const { activity, options } = tools(page);
  const sheet = page.locator('dialog.ux-sheet');
  assert.equal(await page.locator('.header .brand, .header [data-slot="member"]').count(), 0, 'no LV mark and no initials');
  const menuButton = page.locator('.header [data-act="open-side-menu"]');
  assert.equal(await menuButton.getAttribute('aria-label'), 'Open menu');
  assert.equal(await menuButton.locator('svg.ic-menu').getAttribute('stroke-width'), '1.5');
  assert.equal(Math.round((await menuButton.boundingBox()).width), 38);
  assert.equal(await menuButton.evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)');
  // On the right, in order: search, History, View options (the Schedule has filters), More.
  assert.deepEqual(await page.locator('.header-tools > :is(button):not([hidden])').evaluateAll(els => els.map(el => el.id || el.dataset.sheet || el.dataset.act)),
    ['search-open', 'activity', 'options', 'header-more']);

  // Thin outline icons in one set, 38px targets with no box.
  await activity.waitFor();
  const box = await activity.boundingBox();
  assert.equal(Math.round(box.width), 38);
  assert.equal(await activity.locator('svg.ic').getAttribute('stroke-width'), '1.5');
  assert.equal(await activity.evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)');

  // Recent activity.
  await activity.click();
  await sheet.waitFor();
  assert.equal(await sheet.locator('h2').innerText(), 'Recent activity');
  assert.equal(await activity.getAttribute('aria-expanded'), 'true');
  assert.ok(await sheet.locator('.ux-whats-new').count() > 0, 'What\'s new is part of it');
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'hidden' });
  await page.locator('.header-tools [data-sheet="activity"][aria-expanded="false"]').waitFor();

  // Schedule: the Filter chip and View options open one sheet with the filters.
  await tab(page, 'schedule');
  assert.equal(await page.locator('#view select[data-change="department-filter"]').count(), 0, 'no filters drawn on the page');
  await page.locator('#view [data-act="schedule-filters"]').click();
  await sheet.waitFor();
  assert.equal(await sheet.locator('h2').innerText(), 'View options');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'schedule-search', 'the chip opens on the search box');
  const select = sheet.locator('select[data-change="department-filter"]');
  await select.selectOption('Media');
  await page.locator('#view .sch-filter-count', { hasText: '1' }).waitFor();
  assert.equal(await select.inputValue(), 'Media');
  const past = sheet.locator('[data-act="toggle-past"]');
  if (await past.count()) {
    const before = await past.innerText();
    await past.click();
    await page.waitForTimeout(200);
    assert.notEqual(await sheet.locator('[data-act="toggle-past"]').innerText(), before, 'the sheet follows the page');
  }
  await sheet.locator('[data-act="header-sheet-close"]').click();
  await sheet.waitFor({ state: 'hidden' });
  await options.click();
  await sheet.waitFor();
  assert.equal(await sheet.locator('select[data-change="department-filter"]').inputValue(), 'Media', 'View options is the same sheet');
  await sheet.locator('select[data-change="department-filter"]').selectOption('All');
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.querySelectorAll('[data-change="department-filter"]').length === 0);

  // My Duties has no filters: no View options.
  await tab(page, 'my');
  await page.waitForTimeout(100);
  assert.equal(await options.isVisible(), false);

  // Manage home: the departments switch lives only in the sheet.
  await tab(page, 'manage');
  await options.waitFor();
  assert.equal(await page.locator('#view [data-act="manage-scope"]').count(), 0);
  await options.click();
  await sheet.waitFor();
  await sheet.locator('[data-act="manage-scope"][data-scope="all"]').click();
  await sheet.locator('[data-act="manage-scope"][data-scope="all"][aria-pressed="true"]').waitFor();
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'hidden' });

  // The menu button opens the side menu, with the member's name and role at its top.
  await menuButton.click();
  const menu = page.locator('[data-slot="menu"]:not([hidden])');
  await menu.waitFor();
  assert.equal(await menuButton.getAttribute('aria-expanded'), 'true');
  assert.equal(await menu.locator('[data-slot="person"]').innerText(), 'B. Adam');
  assert.match(await menu.locator('[data-slot="member-line"]').innerText(), /Leader|Administrator|Member/);
  await page.keyboard.press('Escape');
  await page.locator('[data-slot="menu"]').waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.act), 'open-side-menu', 'focus goes back to the menu button');
  // Settings is in the menu.
  await menuButton.click();
  await page.locator('[data-slot="menu"] [data-view="settings"]').click();
  await page.locator('#view .screen-title', { hasText: 'Settings' }).waitFor();
  // More opens the same menu.
  const more = page.locator('.header-tools [data-act="header-more"]');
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
  for (const [name, label] of [['schedule', '#view .date-heading'], ['manage', '#view .manage-grid-title'], ['my', '#view .duty-group-head']]) {
    await tab(page, name);
    if (name === 'schedule') await page.locator('#view [data-act="schedule-mode"][data-mode="all"]').click();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(150);
    assert.equal(await html.getAttribute('data-header-compact'), null);
    // Into a section, well past its label: My Duties' second group, else 900px down.
    await page.evaluate(() => {
      const group = document.querySelectorAll('#view .duty-group')[1];
      window.scrollTo(0, group ? group.getBoundingClientRect().top + scrollY + 60 : 900);
    });
    await page.waitForTimeout(250);
    assert.equal(await html.getAttribute('data-header-compact'), '', name + ': compact after scrolling');
    const header = await page.locator('.app > .header').boundingBox();
    assert.equal(Math.round(header.y), 0, name + ': header stays at the top');
    // The label in view at the top: the last one scrolled past.
    const pinned = await page.locator(label).evaluateAll(els => {
      const placed = els.map(el => ({ top: el.getBoundingClientRect().top, position: getComputedStyle(el).position }));
      return placed.filter(item => item.top <= 80).pop() || placed[0];
    });
    assert.equal(pinned.position, 'sticky');
    assert.ok(Math.abs(pinned.top - 66) <= 1, name + ': label pinned under the header, at ' + pinned.top);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(250);
    assert.equal(await html.getAttribute('data-header-compact'), null, name + ': full size back at the top');
  }
  assert.deepEqual(errors, []);
});

test('a 375px phone fits the menu button, search and the icons in the header', async t => {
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
    const last = [...document.querySelectorAll('.header-tools > :not([hidden])')].pop().getBoundingClientRect();
    const menu = document.querySelector('.header [data-act="open-side-menu"]').getBoundingClientRect();
    return { right: last.right, left: menu.left, header: header.right, overflow: document.documentElement.scrollWidth - innerWidth };
  });
  assert.ok(sizes.right <= sizes.header + 0.5, 'the last icon stays inside the header');
  assert.ok(sizes.left >= -0.5, 'the menu button stays on screen');
  assert.equal(sizes.overflow, 0, 'nothing scrolls sideways');
});
