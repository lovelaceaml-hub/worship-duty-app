/* Layout contracts for the account screens and Manage, using only fake records. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, tab, section, DESKTOP } from './harness.mjs';
import { account, axe, signedIn } from './a11y-screens.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser?.close(); server?.stop(); });

async function open(t, options) {
  const { context, page, errors } = await signedIn(browser, server.url, options);
  t.after(async () => { await context.close(); assert.deepEqual(errors, []); });
  page.setDefaultTimeout(7000);
  return page;
}

async function checkTitle(page, expected) {
  const titles = await page.locator('.header .brand-screen, #view .account-head .screen-title, #view .manage-title, #view .manage-bar-title')
    .evaluateAll(nodes => nodes.filter(node => node.offsetWidth > 1 && getComputedStyle(node).visibility === 'visible')
      .map(node => node.innerText));
  assert.deepEqual(titles, [expected], expected + ' at ' + page.viewportSize().width + 'px');
}

async function fits(page, selector) {
  const clipped = await page.evaluate(selector => {
    const problems = [];
    if (document.documentElement.scrollWidth > innerWidth) problems.push('page exceeds viewport');
    for (const item of document.querySelectorAll(selector)) {
      if (item.scrollWidth > item.clientWidth + 1 || item.scrollHeight > item.clientHeight + 1) {
        problems.push(item.className + ' ' + item.textContent.slice(0, 32));
      }
    }
    return problems;
  }, selector);
  assert.deepEqual(clipped, [], selector + ' at ' + page.viewportSize().width + 'px');
}

for (const dark of [false, true]) {
  test('Tasks and What\'s new show a single title, legible details and full actions in ' + (dark ? 'dark' : 'light'), async t => {
    const page = await open(t, { dark, viewport: { width: 320, height: 750 } });
    await page.locator('.header [data-slot="header-tasks"]').click();
    await page.locator('.tasks-page').waitFor();
    for (const screen of ['Tasks', "What's new"]) {
      if (screen !== 'Tasks') {
        await page.locator('.tk-row [data-view="whats-new"]').click();
        await page.locator('.wn-page').waitFor();
      }
      await checkTitle(page, screen);
      assert.deepEqual((await axe(page)).filter(v => ['serious', 'critical'].includes(v.impact)), []);
      const heights = await page.locator('#view :is(.tk-head, .try-pill)').evaluateAll(nodes => nodes.map(node => node.offsetHeight));
      assert.ok(heights.length && heights.every(h => h >= 44), screen + ' touch targets ' + heights);
      if (screen === 'Tasks') {
        await page.locator('.tk-copy small').first().evaluate(el => { el.textContent += ' VeryLongUnbrokenReference'.repeat(4); });
      }
      await page.evaluate(() => { document.documentElement.style.fontSize = '22px'; });
      await fits(page, '.tk-head, .tk-copy > *, .tk-row, .wn-body, .try-pill');
      await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
    }
    for (const width of [641, 767, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      // Let both the resize handler and the browser's media queries settle.
      await page.waitForFunction(w => window.innerWidth === w, width);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await checkTitle(page, "What's new");
      const box = await page.locator('.wn-page').boundingBox();
      assert.ok(Math.abs(box.x + box.width / 2 - width / 2) < 2 && box.width <= 640);
    }
  });
}

test('Manage keeps one visible title, wraps the controls and separates both names on a phone', async t => {
  const page = await open(t);
  await tab(page, 'manage');
  await checkTitle(page, 'Manage');
  const scope = await page.locator('.manage-switch').boundingBox();
  const create = await page.locator('.manage-new').boundingBox();
  assert.ok(scope.x + scope.width < create.x && Math.abs(scope.y - create.y) <= 1 && create.height >= 44);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.evaluate(() => { document.documentElement.style.fontSize = '20px'; });
  await fits(page, '.manage-home-head, .manage-switch button, .manage-new, .manage-queue-card');
  // Different platform fonts can put the suggested member on a second line.
  const give = page.locator('.manage-queue-card [data-act="request-give"]').first();
  await give.evaluate(button => { button.textContent = 'Approve and give to S. ' + 'VeryLongSurname'.repeat(3); });
  await page.evaluate(() => { document.documentElement.style.fontSize = '22px'; });
  await fits(page, '.manage-grid-name, .manage-queue-card, .request-answer, .request-answer .action-pair, [data-act="request-give"]');
  const members = page.locator('.manage-stat span', { hasText: 'Members' });
  const lines = await members.evaluate(label => {
    const range = document.createRange();
    range.selectNodeContents(label);
    return range.getClientRects().length;
  });
  assert.equal(lines, 1, 'the member count label stays together');
  const bounds = await give.boundingBox();
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 320 && bounds.height > 44);
  await section(page, 'manage-section', 'data');
  await checkTitle(page, 'Data');
  const from = await page.getByRole('combobox', { name: 'Current name' }).boundingBox();
  const to = await page.getByRole('textbox', { name: 'Correct name' }).boundingBox();
  assert.ok(from.y + from.height < to.y && Math.abs(from.width - to.width) <= 1);
  await fits(page, '[data-act="member-rename"]');
  await page.setViewportSize(DESKTOP);
  await checkTitle(page, 'Data');
});

test('Settings, Availability and Features use the same switch and keep its color on keyboard focus', async t => {
  const page = await open(t, { viewport: DESKTOP });
  for (const view of ['settings', 'availability', 'features']) {
    if (view === 'features') {
      await tab(page, 'manage');
      await section(page, 'manage-section', view);
    } else await account(page, view);
    const item = page.locator('#view input[role="switch"]:checked').first();
    await item.waitFor();
    await page.keyboard.press('Tab');
    await item.focus();
    const metrics = await item.evaluate(node => {
      const style = getComputedStyle(node);
      return [node.offsetWidth, node.offsetHeight, getComputedStyle(node, '::after').width,
        style.backgroundColor, style.outlineStyle !== 'none'];
    });
    assert.deepEqual(metrics, [51, 31, '27px', 'rgb(63, 170, 74)', true], view);
  }
});

test('Your serving scales with text size while the heatmap scrolls inside the page', async t => {
  const page = await open(t, { viewport: { width: 320, height: 720 } });
  await account(page, 'serving');
  const size = () => page.locator('.serving-heading').first().evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  const initial = await size();
  await page.evaluate(() => { document.documentElement.style.fontSize = '22px'; });
  assert.ok(await size() >= initial * 1.35);
  await fits(page, '.serving-heading, .insight, .serving-who');
  assert.ok(await page.locator('.hm-scroll').evaluate(el => el.scrollWidth > el.clientWidth));
});

test('The active Help card stays readable after increasing text size without a resize', async t => {
  const page = await open(t);
  await account(page, 'help');
  await page.locator('.help-dot').nth(2).click();
  await page.evaluate(() => { document.documentElement.style.fontSize = '22px'; });
  await page.waitForFunction(() => {
    const card = document.querySelector('#view .help-slide:not([inert])');
    return card?.querySelector('.help-colors') && card.offsetHeight <= document.querySelector('.help-viewport').clientHeight + 1;
  }, null, { timeout: 2000 });
  await fits(page, '.help-slide:not([inert]), .help-colors li');
});

test('a save stays in view across the desktop tabs and the phone header', async t => {
  const page = await open(t, { viewport: DESKTOP });
  await page.evaluate(async () => {
    const { saving } = await import('/app/services/saving.js');
    const pending = Promise.withResolvers();
    window.finishSave = pending.resolve;
    window.saved = saving(() => pending.promise);
  });
  for (const width of [1280, 900, 768, 390, 1280]) {
    await page.setViewportSize({ width, height: 840 });
    await page.waitForFunction(() => {
      const marker = document.querySelector('.save-marker:not([hidden])');
      if (!marker) return false;
      const box = marker.getBoundingClientRect();
      const tabs = document.querySelector('.tabs').getBoundingClientRect();
      return box.width > 0 && box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight &&
        (box.bottom <= tabs.top || box.top >= tabs.bottom || box.left >= tabs.right || box.right <= tabs.left);
    }, null, { timeout: 2500 });
    assert.equal(await page.locator('.save-marker').getAttribute('data-state'), 'saving');
  }
  await page.evaluate(() => { window.finishSave(); return window.saved; });
  await page.locator('.save-marker[data-state="saved"]').waitFor();
});
