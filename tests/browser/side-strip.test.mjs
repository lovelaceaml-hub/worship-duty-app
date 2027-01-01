/* The side strip on a closed iPhone Duo (styles/side-strip.css): every control
   stands in the column under the clock, and nowhere else does it appear.
   Fake data only; the phone's insets are emulated, so Chromium only. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn, tab, manageDepartment, setInsets } from './harness.mjs';

const skip = process.env.WDS_ENGINE === 'webkit' ? 'insets can be emulated in Chromium only' : false;
const CLOSED = { width: 466, height: 678 }, STRIP = 84, CLOCK_BOTTOM = 160;
let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser?.close(); server?.stop(); });

async function member(t, options = {}) {
  const { context, page, errors } = await openPage(browser, server.url, { viewport: CLOSED, insets: { right: STRIP }, ...options });
  t.after(async () => { await context.close(); assert.deepEqual(errors, []); });
  page.setDefaultTimeout(7000);
  await unlock(page); await signIn(page, 'B. Adam');
  return page;
}
const box = (page, selector) => page.locator(selector).first().boundingBox();
const strip = page => page.evaluate(() => document.documentElement.hasAttribute('data-strip'));

/* Top to bottom in the column, under the clock, without touching. */
async function inColumn(page, selectors, where) {
  let last = CLOCK_BOTTOM;
  for (const selector of selectors) {
    const at = await box(page, selector);
    assert.ok(at, where + ': ' + selector);
    assert.ok(at.x >= CLOSED.width - STRIP && at.x + at.width <= CLOSED.width, where + ' column: ' + selector + JSON.stringify(at));
    assert.ok(at.y >= last, where + ' order: ' + selector + JSON.stringify(at));
    assert.ok(at.width >= 44 && at.height >= 44, where + ' size: ' + selector);
    last = at.y + at.height;
  }
  assert.ok(last <= CLOSED.height, where);
}

/* Nothing of the page reaches into the column, and nothing scrolls sideways. */
const outside = page => page.evaluate(edge => ({
  wide: document.documentElement.scrollWidth - innerWidth,
  over: [...document.querySelectorAll('#view *, #banners *')]
    .filter(el => el.offsetWidth > 1 && el.checkVisibility({ visibilityProperty: true }) && !el.closest('.manage-back, .sch-circle, .sr-only'))
    .filter(el => el.getBoundingClientRect().right > edge && ![...ancestors(el)].some(up => /auto|scroll|hidden|clip/.test(getComputedStyle(up).overflowX)))
    .map(el => el.className).slice(0, 5)
}), CLOSED.width - STRIP);

test('every page puts its controls in the column and its content beside it', { skip }, async t => {
  const page = await member(t);
  await page.evaluate(() => { window.ancestors = function* (el) { while ((el = el.parentElement) && el.id !== 'view') yield el; }; });
  const tabs = ['nav.tabs', '.assistant-launch'];
  for (const [name, own] of [['my', []], ['schedule', ['.header-view']], ['songs', []], ['manage', []]]) {
    await tab(page, name);
    await inColumn(page, ['.menu-button', '.header-tasks', ...own, ...tabs], name);
    assert.deepEqual(await outside(page), { wide: 0, over: [] }, name);
  }
  await manageDepartment(page, 'Lobby');
  await inColumn(page, ['.manage-back', '.header-tasks', ...tabs], 'Month plan');
  assert.equal(await page.locator('.menu-button').isVisible(), false);
  assert.deepEqual(await outside(page), { wide: 0, over: [] }, 'Month plan');
  await page.locator('.manage-back').click();
  await page.locator('.menu-button').waitFor();
  await tab(page, 'schedule');
  await page.locator('#view [data-act*="service"]').first().click();
  await page.locator('#view .sch-circle').first().waitFor();
  await inColumn(page, ['[data-act="schedule-back"]', '.header-tasks', ...tabs], 'One service');
});

test('it follows the phone when it is opened, turned and closed again', { skip }, async t => {
  const page = await member(t);
  const pose = async (width, height, insets) => { await setInsets(page, insets); await page.setViewportSize({ width, height }); await page.waitForTimeout(250); };
  const before = await box(page, '.assistant-launch');
  for (const [width, height, insets, want] of [
    [669, 951, {}, false], [951, 669, { right: STRIP }, false], [466, 678, { right: STRIP }, true],
    [678, 466, { right: STRIP }, false], [466, 678, { right: STRIP }, true], [466, 678, {}, false],
    [390, 844, {}, false], [844, 390, { left: 59, right: 59 }, false], [466, 678, { right: STRIP }, true]]) {
    await pose(width, height, insets);
    assert.equal(await strip(page), want, width + 'x' + height + JSON.stringify(insets));
    const sheep = await box(page, '.assistant-launch');
    assert.ok(sheep.x >= 0 && sheep.x + sheep.width <= width && sheep.y + sheep.height <= height, 'Little is on the screen');
  }
  assert.deepEqual(await box(page, '.assistant-launch'), before);
});

test('Little stays in the column and keeps the spot chosen for the open phone', { skip }, async t => {
  const page = await member(t);
  await page.evaluate(() => localStorage.setItem('wds-little-spot', '{"edge":"left","y":0.5}'));
  const at = await box(page, '.assistant-launch');
  await page.mouse.move(at.x + 24, at.y + 24); await page.mouse.down(); await page.mouse.move(120, 300, { steps: 4 }); await page.mouse.up();
  assert.deepEqual(await box(page, '.assistant-launch'), at);
  assert.equal(await page.locator('dialog[open]').count(), 0, 'a slide is not a tap');
  assert.equal(await page.evaluate(() => localStorage.getItem('wds-little-spot')), '{"edge":"left","y":0.5}');
  await page.waitForTimeout(550);
  await page.locator('.assistant-launch').click();
  const question = await page.locator('#assistant-question').boundingBox();
  assert.ok(question.x + question.width <= CLOSED.width - STRIP);
});

test('menus, search and sheets keep their buttons clear of the clock', { skip }, async t => {
  const page = await member(t);
  const clear = async (selector, name) => { const at = await box(page, selector); assert.ok(at.y >= CLOCK_BOTTOM || at.x + at.width <= CLOSED.width - STRIP, name + JSON.stringify(at)); };
  await tab(page, 'schedule');
  await page.locator('.header-view').click(); await clear('.sch-pop', 'Departments');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k'); await clear('dialog.search-sheet .search-bar button:last-child', 'Search');
  await page.keyboard.press('Escape');
  await tab(page, 'my');
  await page.locator('#view .duty-item:not(.is-past) [data-act="duty-row"]').first().click({ position: { x: 12, y: 12 } });
  await page.locator('#view .duty-row-actions button').nth(1).click();
  await page.locator('dialog.swap-sheet[open]').waitFor();
  await page.evaluate(() => { document.querySelector('.swap-sheet-body').style.minHeight = '900px'; });
  await page.waitForTimeout(300);
  await clear('dialog.swap-sheet', 'a long sheet');
});

test('with the phone\'s text at twice the size nothing leaves the column or the page', { skip }, async t => {
  const page = await member(t, { dark: true });
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  for (const name of ['my', 'schedule', 'manage']) {
    await tab(page, name);
    await inColumn(page, ['.menu-button', '.header-tasks', 'nav.tabs', '.assistant-launch'], name);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name);
  }
});

test('the column stays put while the page scrolls, with motion on', { skip }, async t => {
  const page = await member(t);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const parts = ['.menu-button', '.header-tasks', 'nav.tabs', '.assistant-launch'];
  for (const name of ['my', 'schedule', 'manage']) {
    await tab(page, name);
    await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(500);
    const top = {}; for (const part of parts) top[part] = await box(page, part);
    await page.evaluate(() => scrollTo(0, 9999)); await page.waitForTimeout(500);
    assert.ok(await page.evaluate(() => scrollY > 40), name + ' scrolls');
    for (const part of parts) {
      const now = await box(page, part);
      assert.ok(Math.abs(now.x - top[part].x) < 5 && Math.abs(now.y - top[part].y) < 5, name + ' ' + part + JSON.stringify([top[part], now]));
    }
  }
  await manageDepartment(page, 'Lobby');
  await page.evaluate(() => scrollTo(0, 9999)); await page.waitForTimeout(500);
  await inColumn(page, ['.manage-back', '.header-tasks', 'nav.tabs', '.assistant-launch'], 'Month plan, scrolled');
});

test('the keyboard hides the tabs, and "Saved" shows on a scrolled page', { skip }, async t => {
  const page = await member(t);
  await tab(page, 'my');
  await page.evaluate(() => { document.documentElement.dataset.keyboard = 'open'; });
  assert.equal(await page.locator('nav.tabs').isVisible(), false);
  await page.evaluate(() => { delete document.documentElement.dataset.keyboard; });
  assert.equal(await page.locator('nav.tabs').isVisible(), true);
  // The keyboard order is the order on the screen.
  const order = await page.evaluate(() => [...document.querySelectorAll('.header-tools > *')].map(el => el.dataset.slot));
  assert.equal(order[0], 'header-tasks');
  await tab(page, 'manage'); await manageDepartment(page, 'Lobby');
  await page.locator('#view .plan-toggle').first().click();
  await page.locator('[data-act="plan-clear"]').first().click();
  await page.locator('.save-marker.is-floating').waitFor();
  const saved = await box(page, '.save-marker');
  assert.ok(saved.y >= 0 && saved.y + saved.height <= CLOSED.height && saved.x + saved.width <= CLOSED.width - STRIP, JSON.stringify(saved));
});
