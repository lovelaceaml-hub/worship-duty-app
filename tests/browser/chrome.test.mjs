/* The header: the two-line menu button on the left; search and a Settings
   gear on the right, with View options before them on the Schedule only;
   Recent activity inside Little Assistant; the compact header on scroll,
   and section labels pinned under it, on a phone. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn, tab, openAssistant } from './harness.mjs';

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

const shownTools = page => page.locator('.header-tools > button:not([hidden])').evaluateAll(els => els.map(el => el.id || el.getAttribute('aria-label')));

test('header: search and a Settings gear on the right (View options first on the Schedule), the menu button on the left', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam', { scheduleView: 'month' });
  assert.equal(await page.locator('.header .brand, .header [data-slot="member"]').count(), 0, 'no LV mark and no initials');
  const menuButton = page.locator('.header [data-act="open-side-menu"]');
  assert.equal(await menuButton.getAttribute('aria-label'), 'Open menu');
  assert.equal(await menuButton.locator('svg.ic-menu').getAttribute('stroke-width'), '1.5');
  assert.equal(Math.round((await menuButton.boundingBox()).width), 44, 'a 44px round glass button');

  // Search, then Settings, on every screen; View options before them on the Schedule.
  for (const name of ['schedule', 'songs', 'manage']) {
    await tab(page, name);
    assert.deepEqual(await shownTools(page), [...name === 'schedule' ? ['View options'] : [], 'search-open', 'Settings'], name);
  }
  assert.equal(await page.locator('.header :is([data-act="header-more"], [data-act="header-sheet"], [aria-label="More"], [aria-label="Recent activity"])').count(), 0,
    'no More or History buttons');

  // The gear: an outline icon on a 44px round glass button.
  const gear = page.locator('.header-tools [aria-label="Settings"]');
  const box = await gear.boundingBox();
  assert.equal(Math.round(box.width), 44);
  assert.equal(Math.round(box.height), 44);
  assert.equal(await gear.locator('svg.ic-settings').getAttribute('stroke-width'), '1.5');
  const glass = await gear.evaluate(el => ({ bg: getComputedStyle(el).backgroundColor, radius: getComputedStyle(el).borderRadius }));
  assert.notEqual(glass.bg, 'rgba(0, 0, 0, 0)', 'frosted glass fill');
  assert.ok(parseFloat(glass.radius) >= 22, 'round: ' + glass.radius);

  // The gear opens Settings.
  await gear.click();
  await page.locator('#view .account-head .screen-title', { hasText: 'Settings' }).waitFor();
  assert.equal(await page.locator('.header [data-slot="screen"]').innerText(), 'Settings');
  assert.equal(await page.locator('[data-slot="menu"]').isHidden(), true, 'the side menu stays shut');

  // The menu button opens the side menu, with the member's name and role at its top.
  await menuButton.click();
  const menu = page.locator('[data-slot="menu"]:not([hidden])');
  await menu.waitFor();
  assert.equal(await menuButton.getAttribute('aria-expanded'), 'true');
  assert.equal(await menu.locator('[data-slot="person"]').innerText(), 'B. Adam');
  assert.match(await menu.locator('[data-slot="member-line"]').innerText(), /Leader|Administrator|Member/);
  assert.equal(await menu.locator('[data-act="ask-little"]').innerText(), 'Little Assistant');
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

test('Recent activity opens from inside Little Assistant, with the member\'s duty changes, requests and What\'s new', async t => {
  const { page, errors } = await signedIn(t, 'S. Leah');
  await tab(page, 'my');
  await page.evaluate(() => {
    localStorage.setItem('wds-alerts-S. Leah', JSON.stringify([{ t: Date.now(), change: 'added', txt: 'New duty: Test duty · Sat, Jul 11' }]));
  });
  await openAssistant(page);
  const assistant = page.getByRole('dialog', { name: 'Little Assistant' });
  const entry = assistant.getByRole('button', { name: 'Recent activity' });
  await entry.waitFor();
  assert.equal(await entry.evaluate(el => el.classList.contains('has-dot')), true, 'a dot while something is unseen');
  assert.equal(await entry.locator('.assistant-activity-dot').count(), 1);
  await entry.click();
  const sheet = page.getByRole('dialog', { name: 'Recent activity' });
  await sheet.waitFor();
  assert.match(await sheet.innerText(), /New duty: Test duty/);
  assert.ok(await sheet.locator('.ux-whats-new').count() > 0, 'What\'s new is part of it');
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'hidden' });
  assert.equal(await assistant.isVisible(), true, 'Little Assistant stays open behind it');
  assert.equal(await entry.evaluate(el => el === document.activeElement), true, 'focus comes back to the entry');
  // "Show me" goes to My Duties and closes both.
  await entry.click();
  await sheet.getByRole('button', { name: 'Show me' }).click();
  await page.locator('#view .schedule-calendar.is-mine').waitFor();
  await page.locator('#schedule-assistant-dialog').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('dialog[open]').count(), 0);
  assert.deepEqual(errors, []);
});

test('a phone header compacts on scroll and section labels stay pinned under it', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam', { scheduleView: 'month' });
  const html = page.locator('html');
  for (const [name, label] of [['schedule', ''], ['manage', '#view .manage-grid-title'], ['my', '#view .duty-group-head']]) {
    await tab(page, name);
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
    // The label in view at the top: the last one scrolled past (the
    // Schedule has none: its calendar scrolls away).
    if (label) {
    const pinned = await page.locator(label).evaluateAll(els => {
      const placed = els.map(el => ({ top: el.getBoundingClientRect().top, position: getComputedStyle(el).position }));
      return placed.filter(item => item.top <= 80).pop() || placed[0];
    });
    assert.equal(pinned.position, 'sticky');
    assert.ok(Math.abs(pinned.top - 66) <= 1, name + ': label pinned under the header, at ' + pinned.top);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(250);
    assert.equal(await html.getAttribute('data-header-compact'), null, name + ': full size back at the top');
  }
  assert.deepEqual(errors, []);
});

test('a 375px phone fits the menu button, View options, search and Settings in the header', async t => {
  const { page } = await signedIn(t, 'B. Adam', { viewport: { width: 375, height: 812 } });
  // Four tabs; the sliding pill sits on the open one.
  assert.deepEqual(await page.locator('nav.tabs .tab:not([hidden])').evaluateAll(tabs => tabs.map(tab => tab.dataset.tab)), ['my', 'schedule', 'songs', 'manage']);
  for (const name of ['my', 'schedule', 'manage']) {
    await tab(page, name);
    await page.waitForTimeout(500);
    const pill = await page.evaluate(() => {
      const box = document.querySelector('nav.tabs .tab-pill').getBoundingClientRect();
      const on = document.querySelector('nav.tabs .tab[aria-current="page"], nav.tabs .tab.is-active, nav.tabs .tab[aria-selected="true"]').getBoundingClientRect();
      return { left: box.left - on.left, right: box.right - on.right, nav: document.querySelector('nav.tabs').getBoundingClientRect().right - innerWidth };
    });
    assert.ok(Math.abs(pill.left) <= 6 && Math.abs(pill.right) <= 6, name + ': the pill lines up with its tab ' + JSON.stringify(pill));
    assert.ok(pill.nav <= 0.5, 'the tab bar fits');
    const sizes = await page.evaluate(() => {
      const header = document.querySelector('.app > .header').getBoundingClientRect();
      const shown = [...document.querySelectorAll('.header-tools > :not([hidden])')];
      const last = shown[shown.length - 1].getBoundingClientRect();
      const menu = document.querySelector('.header [data-act="open-side-menu"]').getBoundingClientRect();
      const title = document.querySelector('.header .header-title').getBoundingClientRect();
      return { count: shown.length, right: last.right, left: menu.left, header: header.right, titleRight: title.right, first: shown[0].getBoundingClientRect().left, overflow: document.documentElement.scrollWidth - innerWidth };
    });
    assert.equal(sizes.count, name === 'manage' ? 2 : 3, name + ': the icons');
    assert.ok(sizes.right <= sizes.header + 0.5, name + ': the gear stays inside the header');
    assert.ok(sizes.left >= -0.5, name + ': the menu button stays on screen');
    assert.ok(sizes.titleRight <= sizes.first + 0.5, name + ': the title does not run under the icons');
    assert.equal(sizes.overflow, 0, name + ': nothing scrolls sideways');
  }
});

test('on a desktop the header holds the Search everything pill and the gear', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam', { viewport: { width: 1280, height: 900 } });
  assert.deepEqual(await shownTools(page), ['View options', 'search-open', 'Settings'], 'View options on the Schedule');
  const pill = page.locator('#search-open');
  assert.ok((await pill.boundingBox()).width > 200, 'the search pill');
  assert.match(await pill.locator('.search-open-text').innerText(), /Search everything/);
  assert.equal(Math.round((await page.locator('.header-tools [aria-label="Settings"]').boundingBox()).width), 38);
  assert.deepEqual(errors, []);
});
