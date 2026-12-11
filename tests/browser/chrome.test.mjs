/* The header: the two-line menu button on the left; only search and a
   Settings gear on the right; the Schedule's phone filters in a sheet;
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

test('header: search and a Settings gear on the right, the menu button on the left', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam', { scheduleView: 'day' });
  assert.equal(await page.locator('.header .brand, .header [data-slot="member"]').count(), 0, 'no LV mark and no initials');
  const menuButton = page.locator('.header [data-act="open-side-menu"]');
  assert.equal(await menuButton.getAttribute('aria-label'), 'Open menu');
  assert.equal(await menuButton.locator('svg.ic-menu').getAttribute('stroke-width'), '1.5');
  assert.equal(Math.round((await menuButton.boundingBox()).width), 38);

  // Exactly two icons on the right, on every screen: search, then Settings.
  for (const name of ['schedule', 'my', 'songs', 'manage']) {
    await tab(page, name);
    assert.deepEqual(await shownTools(page), ['search-open', 'Settings'], name);
  }
  assert.equal(await page.locator('.header :is([data-act="header-more"], [data-act="header-sheet"], [aria-label="More"], [aria-label="Recent activity"], [aria-label="View options"])').count(), 0,
    'no More, History or View options buttons');

  // The gear: a thin-stroke outline icon, 38px, no box.
  const gear = page.locator('.header-tools [aria-label="Settings"]');
  const box = await gear.boundingBox();
  assert.equal(Math.round(box.width), 38);
  assert.equal(Math.round(box.height), 38);
  assert.equal(await gear.locator('svg.ic-settings').getAttribute('stroke-width'), '1.5');
  assert.equal(await gear.evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)');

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

test('the page keeps its own filters: the Schedule chip opens the filter sheet, Manage shows My departments and All', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam', { scheduleView: 'day' });
  const sheet = page.locator('dialog.ux-sheet');
  await tab(page, 'schedule');
  assert.equal(await page.locator('#view select[data-change="department-filter"]').count(), 0, 'no filters drawn on the page');
  await page.locator('#view [data-act="schedule-filters"]').click();
  await sheet.waitFor();
  assert.equal(await sheet.locator('h2').innerText(), 'Filters');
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
  await page.locator('#view [data-act="schedule-filters"]').click();
  await sheet.waitFor();
  assert.equal(await sheet.locator('select[data-change="department-filter"]').inputValue(), 'Media', 'the same filters');
  await sheet.locator('select[data-change="department-filter"]').selectOption('All');
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'hidden' });

  // Manage home: My departments and All on the page.
  await tab(page, 'manage');
  await page.locator('#view .manage-home-head [data-act="manage-scope"][data-scope="mine"]').waitFor();
  await page.locator('#view [data-act="manage-scope"][data-scope="all"]').click();
  await page.locator('#view [data-act="manage-scope"][data-scope="all"][aria-pressed="true"]').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, 'nothing scrolls sideways');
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
  await page.locator('#view h2.screen-title', { hasText: 'My Duties' }).waitFor();
  await page.locator('#schedule-assistant-dialog').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('dialog[open]').count(), 0);
  assert.deepEqual(errors, []);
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

test('a 375px phone fits the menu button, search and Settings in the header', async t => {
  const { page } = await signedIn(t, 'B. Adam', { viewport: { width: 375, height: 812 } });
  for (const name of ['schedule', 'my', 'manage']) {
    await tab(page, name);
    const sizes = await page.evaluate(() => {
      const header = document.querySelector('.app > .header').getBoundingClientRect();
      const shown = [...document.querySelectorAll('.header-tools > :not([hidden])')];
      const last = shown[shown.length - 1].getBoundingClientRect();
      const menu = document.querySelector('.header [data-act="open-side-menu"]').getBoundingClientRect();
      const title = document.querySelector('.header .header-title').getBoundingClientRect();
      return { count: shown.length, right: last.right, left: menu.left, header: header.right, titleRight: title.right, first: shown[0].getBoundingClientRect().left, overflow: document.documentElement.scrollWidth - innerWidth };
    });
    assert.equal(sizes.count, 2, name + ': two icons');
    assert.ok(sizes.right <= sizes.header + 0.5, name + ': the gear stays inside the header');
    assert.ok(sizes.left >= -0.5, name + ': the menu button stays on screen');
    assert.ok(sizes.titleRight <= sizes.first + 0.5, name + ': the title does not run under the icons');
    assert.equal(sizes.overflow, 0, name + ': nothing scrolls sideways');
  }
});

test('on a desktop the header holds the Search everything pill and the gear', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam', { viewport: { width: 1280, height: 900 } });
  assert.deepEqual(await shownTools(page), ['search-open', 'Settings']);
  const pill = page.locator('#search-open');
  assert.ok((await pill.boundingBox()).width > 200, 'the search pill');
  assert.match(await pill.locator('.search-open-text').innerText(), /Search everything/);
  assert.equal(Math.round((await page.locator('.header-tools [aria-label="Settings"]').boundingBox()).width), 38);
  assert.deepEqual(errors, []);
});
