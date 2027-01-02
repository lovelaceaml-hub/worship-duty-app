/* The whole screen on a closed iPhone Duo (app/ui/full-width.js). The phone is
   imitated: a 466 wide screen that gives the page 382 until the viewport tag
   asks for all of it, and that finds no button under a tap in the column.
   Measured in the iPhone Duo simulator, iOS 27.2. Fake data only. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn, tab } from './harness.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser?.close(); server?.stop(); });

async function phone(t, { app = true } = {}) {
  const { context, page, errors } = await openPage(browser, server.url, { viewport: { width: 466, height: 678 } });
  t.after(async () => { await context.close(); assert.deepEqual(errors, []); });
  await context.addInitScript(app => {
    Object.defineProperty(navigator, 'standalone', { value: app });
    Object.defineProperty(screen, 'width', { value: 466 });
    const real = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth');
    window.__folded = true;
    Object.defineProperty(Element.prototype, 'clientWidth', { get() {
      const narrow = window.__folded && this === document.documentElement && document.querySelector('meta[name=viewport]').content.includes('device-width');
      return narrow ? 382 : real.get.call(this);
    } });
  }, app);
  await page.reload();
  page.setDefaultTimeout(7000);
  await unlock(page); await signIn(page, 'B. Adam');
  return page;
}
const state = page => page.evaluate(() => ({ strip: document.documentElement.hasAttribute('data-strip'), meta: document.querySelector('meta[name=viewport]').content }));

/* A finger in the column, as iOS reports it: on the page, not on a button. */
const finger = (page, x, y, to = {}) => page.evaluate(({ x, y, to }) => {
  document.documentElement.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: x, clientY: y, isPrimary: true, pointerType: 'touch' }));
  const send = (type, at) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    const touch = { clientX: at.x, clientY: at.y };
    Object.assign(event, { touches: type === 'touchend' ? [] : [touch], changedTouches: [touch] });
    document.documentElement.dispatchEvent(event);
    return event.defaultPrevented;
  };
  send('touchstart', { x, y });
  const moved = to.x === undefined ? null : send('touchmove', to);
  send('touchend', { x: to.x ?? x, y: to.y ?? y });
  return moved;
}, { x, y, to });
const middle = async (page, selector) => { const b = await page.locator(selector).first().boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };

test('the closed Duo gets the whole screen, and a tap in the column reaches its button', async t => {
  const page = await phone(t);
  const now = await state(page);
  assert.equal(now.strip, true);
  assert.match(now.meta, /^width=466, height=678,.*viewport-fit=cover/);

  await finger(page, ...await middle(page, 'nav.tabs [data-tab="songs"]'));
  await page.locator('#song-root').waitFor();
  await finger(page, ...await middle(page, '.menu-button'));
  await page.waitForFunction(() => document.querySelector('.menu-button').getAttribute('aria-expanded') === 'true');
  // The scrim lies over the tabs: a tap there closes the menu, nothing else.
  await finger(page, ...await middle(page, 'nav.tabs [data-tab="my"]'));
  await page.waitForFunction(() => document.querySelector('.menu-button').getAttribute('aria-expanded') !== 'true');
  assert.equal(await page.locator('nav.tabs [data-tab="songs"]').getAttribute('aria-current'), 'page');

  // A finger that slides is no tap, and does not push the page sideways.
  const [x, y] = await middle(page, 'nav.tabs [data-tab="my"]');
  assert.equal(await finger(page, x, y, { x: x - 60, y }), true);
  assert.equal(await page.locator('nav.tabs [data-tab="songs"]').getAttribute('aria-current'), 'page');

  // Little's sheet: a tap in the column beside it never reaches the tabs behind.
  await finger(page, ...await middle(page, '.assistant-launch'));
  await page.getByRole('dialog', { name: 'Little Assistant' }).waitFor();
  await finger(page, x, y);
  assert.equal(await page.locator('nav.tabs [data-tab="songs"]').getAttribute('aria-current'), 'page');
  // No tap reaches a sheet in the column, so none of its controls stand there.
  const edge = await page.evaluate(() => Math.max(...[...document.querySelectorAll('dialog:modal :is(button, a, input, textarea, select)')].map(el => el.getBoundingClientRect().right)));
  assert.ok(edge > 0 && edge <= 382, `a control of the sheet ends at ${edge}`);
  // Above the sheet it closes it.
  await finger(page, x, 20);
  await page.getByRole('dialog', { name: 'Little Assistant' }).waitFor({ state: 'hidden' });

  // View options opens and closes from its own button.
  await finger(page, ...await middle(page, 'nav.tabs [data-tab="schedule"]'));
  const options = page.locator('.header [data-act="schedule-filters"]');
  for (const open of ['true', 'false']) {
    await finger(page, ...await middle(page, '.header [data-act="schedule-filters"]'));
    await page.waitForTimeout(300);
    assert.equal(await options.getAttribute('aria-expanded'), open);
  }
});

test('opening the phone gives the normal page back, and closing it the whole screen', async t => {
  const page = await phone(t);
  await page.evaluate(() => { window.__folded = false; });
  await page.setViewportSize({ width: 669, height: 869 });
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-strip'));
  assert.match((await state(page)).meta, /^width=device-width/);
  await page.evaluate(() => { window.__folded = true; });
  await page.setViewportSize({ width: 466, height: 678 });
  await page.waitForFunction(() => document.documentElement.hasAttribute('data-strip'));
  assert.match((await state(page)).meta, /^width=466/);
});

test('a page the keyboard left shrunk gets its size back', async t => {
  const page = await phone(t);
  await page.evaluate(() => {
    const meta = document.querySelector('meta[name=viewport]');
    window.__seen = [];
    // As iOS: under 1 until the page has been laid out at the normal width.
    let shrunk = true;
    new MutationObserver(() => {
      window.__seen.push(meta.content.split(',')[0]);
      if (meta.content.includes('device-width')) shrunk = false;
    }).observe(meta, { attributes: true });
    Object.defineProperty(visualViewport, 'scale', { get: () => (shrunk ? .94 : 1) });
    visualViewport.dispatchEvent(new Event('resize'));
  });
  await page.waitForFunction(() => window.__seen.at(-1) === 'width=466' && visualViewport.scale === 1);
  assert.equal((await state(page)).strip, true);
  await page.waitForTimeout(1200);
  assert.ok(await page.evaluate(() => window.__seen.length) <= 3, 'it does not keep trying');
});

test('in a browser tab nothing changes, and Settings shows the sizes on a Duo only', async t => {
  const plain = await phone(t, { app: false });
  assert.deepEqual(await state(plain), { strip: false, meta: 'width=device-width, initial-scale=1.0, viewport-fit=cover' });
  const settings = async page => {
    await page.locator('.menu-button').click();
    await page.locator('[data-act="account"][data-view="settings"]').first().click();
    await page.locator('.settings').waitFor();
    return page.locator('[data-key="screen-check"]');
  };
  assert.equal(await (await settings(plain)).count(), 0);
  const page = await phone(t);
  await (await settings(page)).click();
  const text = await page.locator('#screen-check').innerText();
  assert.match(text, /Screen 466 x 678|Screen 466 x/);
  assert.match(text, /Side column 84, strip on/);
  assert.doesNotMatch(text, /Adam/);
});
