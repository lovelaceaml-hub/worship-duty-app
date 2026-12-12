/* The header: the two-line menu button on the left; the page title
   centered; the Tasks button on the right, with View options before it on
   the Schedule only (Settings is in the side menu); the compact header on scroll on a phone, with no section
   label pinned under it. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn, tab } from './harness.mjs';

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

const shownTools = page => page.locator('.header-tools > button:not([hidden])').evaluateAll(els => els.map(el => el.id || el.getAttribute('aria-label').replace(/,.*$/, '')));

test('header: Tasks on the right (View options first on the Schedule), the menu button on the left, the title centered, no Settings gear', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam', { scheduleView: 'month' });
  assert.equal(await page.locator('.header .brand, .header [data-slot="member"]').count(), 0, 'no LV mark and no initials');
  const menuButton = page.locator('.header [data-act="open-side-menu"]');
  assert.equal(await menuButton.getAttribute('aria-label'), 'Open menu');
  assert.equal(await menuButton.locator('svg.ic-menu').getAttribute('stroke-width'), '1.5');
  assert.equal(Math.round((await menuButton.boundingBox()).width), 44, 'a 44px round glass button');

  // Tasks on every screen; View options before it on the Schedule. Settings
  // is in the side menu only (round 7).
  for (const name of ['my', 'schedule', 'songs', 'manage']) {
    await tab(page, name);
    assert.deepEqual(await shownTools(page), [...name === 'schedule' ? ['View options'] : [], 'Tasks'], name);
    const centered = await page.evaluate(() => {
      const title = document.querySelector('.header .header-title').getBoundingClientRect();
      const header = document.querySelector('.app > .header').getBoundingClientRect();
      return Math.abs((title.left + title.right) / 2 - (header.left + header.right) / 2);
    });
    assert.ok(centered <= 1.5, name + ': the title is centered, off by ' + centered);
  }
  assert.equal(await page.locator('.header-tools [aria-label="Settings"]').count(), 0, 'no gear');
  assert.equal(await page.locator('.header :is([data-act="header-more"], [data-act="header-sheet"], [aria-label="More"], [aria-label="Recent activity"])').count(), 0,
    'no More or History buttons');

  // The menu button opens the side menu, with the member's name and role at its top.
  await menuButton.click();
  const menu = page.locator('[data-slot="menu"]:not([hidden])');
  await menu.waitFor();
  assert.equal(await menuButton.getAttribute('aria-expanded'), 'true');
  assert.equal(await menu.locator('[data-slot="person"]').innerText(), 'B. Adam');
  assert.match(await menu.locator('[data-slot="member-line"]').innerText(), /Leader|Administrator|Member/);
  assert.equal(await menu.locator('[data-act="ask-little"]').innerText(), 'Little Assistant');
  // Settings: in the side menu.
  await menu.locator('[data-view="settings"]').click();
  await page.locator('#view .account-head .screen-title', { hasText: 'Settings' }).waitFor();
  await menuButton.click();
  await menu.waitFor();
  await page.keyboard.press('Escape');
  await page.locator('[data-slot="menu"]').waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.act), 'open-side-menu', 'focus goes back to the menu button');
  assert.deepEqual(errors, []);
});

test('the page keeps its own filters: the Schedule\'s View options is a popover, Manage shows My departments and All', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam', { scheduleView: 'month' });
  await tab(page, 'schedule');
  await page.locator('.header [data-act="schedule-filters"]').click();
  const pop = page.locator('#view #schedule-departments');
  await pop.waitFor();
  assert.equal(await page.locator('dialog[open]').count(), 0, 'no sheet');
  await pop.locator('[data-department="Lobby"]').click();
  await pop.locator('[data-department="Lobby"][aria-pressed="true"]').waitFor();
  await page.keyboard.press('Escape');
  await pop.waitFor({ state: 'detached' });
  await page.locator('.header [data-act="schedule-filters"]').click();
  assert.equal(await page.locator('#view #schedule-departments [data-department="Lobby"]').getAttribute('aria-pressed'), 'true', 'the same picks');
  await page.locator('#view #schedule-departments [data-set="mine"]').click();
  await page.keyboard.press('Escape');

  // Manage home: My departments and All on the page.
  await tab(page, 'manage');
  await page.locator('#view .manage-home-head [data-act="manage-scope"][data-scope="mine"]').waitFor();
  await page.locator('#view [data-act="manage-scope"][data-scope="all"]').click();
  await page.locator('#view [data-act="manage-scope"][data-scope="all"][aria-pressed="true"]').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, 'nothing scrolls sideways');
  assert.equal(await page.locator('dialog[open]').count(), 0);
  assert.deepEqual(errors, []);
});

test('a phone header compacts on scroll and section labels scroll away with the page', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam', { scheduleView: 'month' });
  const html = page.locator('html');
  for (const [name, label] of [['schedule', ''], ['manage', '#view .manage-grid-title'], ['my', '']]) {
    await tab(page, name);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(150);
    assert.equal(await html.getAttribute('data-header-compact'), null);
    // Into a section, well past its label: My Duties' second group, else 900px down.
    await page.evaluate(() => {
      document.querySelector('#view').style.paddingBottom = '1400px'; // room to scroll on a short page
      const group = document.querySelectorAll('#view .duty-group')[1];
      window.scrollTo(0, group ? group.getBoundingClientRect().top + scrollY + 60 : 900);
    });
    await page.waitForTimeout(250);
    assert.equal(await html.getAttribute('data-header-compact'), '', name + ': compact after scrolling');
    const header = await page.locator('.app > .header').boundingBox();
    assert.equal(Math.round(header.y), 0, name + ': header stays at the top');
    // No label follows under the header (Anthony, 2026-12-12): the first
    // one has gone up with the page.
    if (label) {
    const first = await page.locator(label).first().evaluate(el => ({ top: el.getBoundingClientRect().top, position: getComputedStyle(el).position }));
    assert.notEqual(first.position, 'sticky', name);
    if (name === 'my') assert.ok(first.top < 0, name + ': label scrolled away, at ' + first.top);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(250);
    assert.equal(await html.getAttribute('data-header-compact'), null, name + ': full size back at the top');
  }
  assert.deepEqual(errors, []);
});

test('a 375px phone fits the menu button, View options and Tasks in the header; the open tab is its icon in ink', async t => {
  const { page } = await signedIn(t, 'B. Adam', { viewport: { width: 375, height: 812 } });
  // Four tabs; no pill behind the open one, its icon is ink.
  assert.deepEqual(await page.locator('nav.tabs .tab:not([hidden])').evaluateAll(tabs => tabs.map(tab => tab.dataset.tab)), ['my', 'schedule', 'songs', 'manage']);
  for (const name of ['my', 'schedule', 'manage']) {
    await tab(page, name);
    await page.waitForTimeout(500);
    const bar = await page.evaluate(() => {
      const on = document.querySelector('nav.tabs .tab.is-active');
      const off = document.querySelector('nav.tabs .tab:not(.is-active):not([hidden])');
      const pill = document.querySelector('nav.tabs .tab-pill');
      return { pill: pill ? getComputedStyle(pill).display : 'none', on: getComputedStyle(on).color, off: getComputedStyle(off).color, bg: getComputedStyle(on).backgroundColor, nav: document.querySelector('nav.tabs').getBoundingClientRect().right - innerWidth };
    });
    assert.equal(bar.pill, 'none', name + ': no pill');
    assert.equal(bar.bg, 'rgba(0, 0, 0, 0)', name + ': nothing behind the open tab');
    assert.notEqual(bar.on, bar.off, name + ': the open tab stands out by color');
    assert.ok(bar.nav <= 0.5, 'the tab bar fits');
    const sizes = await page.evaluate(() => {
      const header = document.querySelector('.app > .header').getBoundingClientRect();
      const shown = [...document.querySelectorAll('.header-tools > :not([hidden])')];
      const last = shown[shown.length - 1].getBoundingClientRect();
      const menu = document.querySelector('.header [data-act="open-side-menu"]').getBoundingClientRect();
      const title = document.querySelector('.header .header-title').getBoundingClientRect();
      return { count: shown.length, right: last.right, left: menu.left, header: header.right, titleRight: title.right, first: shown[0].getBoundingClientRect().left, overflow: document.documentElement.scrollWidth - innerWidth };
    });
    assert.equal(sizes.count, name === 'schedule' ? 2 : 1, name + ': the icons');
    assert.ok(sizes.right <= sizes.header + 0.5, name + ': the icons stay inside the header');
    assert.ok(sizes.left >= -0.5, name + ': the menu button stays on screen');
    assert.ok(sizes.titleRight <= sizes.first + 0.5, name + ': the title does not run under the icons');
    assert.equal(sizes.overflow, 0, name + ': nothing scrolls sideways');
  }
});

test('on a desktop the header holds Tasks; the Search everything pill is on the Tasks page', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam', { viewport: { width: 1280, height: 900 } });
  assert.deepEqual(await shownTools(page), ['View options', 'Tasks'], 'View options on the Schedule');
  await page.locator('.header-tools [data-slot="header-tasks"]').click();
  await page.locator('#search-open:not([hidden])').waitFor();
  assert.deepEqual(await shownTools(page), ['search-open'], 'search takes the Tasks spot on the Tasks page');
  const pill = page.locator('#search-open');
  assert.ok((await pill.boundingBox()).width > 200, 'the search pill');
  assert.match(await pill.locator('.search-open-text').innerText(), /Search everything/);
  assert.deepEqual(errors, []);
});
