/* Accessibility on the fake data: axe-core finds no serious or critical
   problem on the main screens (light and dark), text follows the root size
   without clipping or sideways scrolling, primary controls take a 44px
   touch on a phone, keyboard focus shows a ring, and saving is announced.
   Run: node --test tests/browser/access.test.mjs */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage } from './harness.mjs';
import { SCREENS, axe, signedIn } from './a11y-screens.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser?.close(); server?.stop(); });

const serious = violations => violations.filter(v => v.impact === 'serious' || v.impact === 'critical');
const report = violations => violations.map(v => v.id + ' (' + v.impact + '): ' + v.nodes.slice(0, 4).join('; ')).join('\n');

for (const dark of [false, true]) {
  test(`axe finds no serious problems on the main screens (${dark ? 'dark' : 'light'})`, async () => {
    const lock = await openPage(browser, server.url, { dark });
    const onLock = serious(await axe(lock.page));
    assert.deepEqual(onLock, [], 'Lock screen:\n' + report(onLock));
    await lock.context.close();
    const { context, page, errors } = await signedIn(browser, server.url, { dark });
    for (const [name, go] of SCREENS) {
      await go(page);
      const found = serious(await axe(page));
      assert.deepEqual(found, [], name + ':\n' + report(found));
    }
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('the root text size drives the app, and 14, 16 and 22px fit without clipping', async () => {
  const { context, page, errors } = await signedIn(browser, server.url);
  // Chrome has no Dynamic Type, so the root stays at the 16px fallback.
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), '16px');
  for (const [name, go] of SCREENS) {
    await go(page);
    for (const size of [14, 16, 22]) {
      await page.evaluate(size => { document.documentElement.style.fontSize = size + 'px'; }, size);
      await page.waitForTimeout(100);
      const body = await page.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize));
      assert.equal(body, size, name + ': body text follows the root');
      const problems = await page.evaluate(() => {
        const out = [];
        if (document.documentElement.scrollWidth > innerWidth) out.push('page is ' + document.documentElement.scrollWidth + 'px wide');
        for (const element of document.querySelectorAll('#view *, .header *')) {
          if (element.closest('.sr-only, svg') || !element.innerText?.trim() || element.clientHeight <= 1) continue;
          const style = getComputedStyle(element);
          if (/hidden|clip/.test(style.overflowY) && element.scrollHeight > element.clientHeight + 2) out.push('clipped: ' + element.className + ' "' + element.innerText.slice(0, 30) + '"');
        }
        return out;
      });
      assert.deepEqual(problems, [], `${name} at ${size}px`);
    }
    await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
  }
  assert.deepEqual(errors, []);
  await context.close();
});

test('primary controls take a 44px touch on a phone', async () => {
  const { context, page, errors } = await signedIn(browser, server.url);
  const PRIMARY = '.header .brand, .header .account-chip, .header .header-icon:not([hidden]), nav.tabs .tab, #view :is(button.primary, button.ghost, button.soft, button.small, .segmented button, .request-pill, .duty-pill, .duty-button, select, [data-act="manage-scope"], [data-act="song-section"], [data-act="song-scope"], .department-more, .manage-pager-prev, .manage-pager-next)';
  for (const [name, go] of SCREENS) {
    await go(page);
    const small = await page.evaluate(selector => [...document.querySelectorAll(selector)].flatMap(element => {
      const box = element.getBoundingClientRect();
      if (!box.width || element.closest('[hidden]')) return [];
      const layer = getComputedStyle(element, '::after');
      const touch = layer.content !== 'none' && layer.position === 'absolute'
        ? [Math.max(box.width, parseFloat(layer.width)), Math.max(box.height, parseFloat(layer.height))] : [box.width, box.height];
      return touch[0] < 44 || touch[1] < 44 ? [(element.dataset.act || element.className) + ' ' + touch.map(Math.round).join('x')] : [];
    }), PRIMARY);
    assert.deepEqual(small, [], name);
  }
  assert.deepEqual(errors, []);
  await context.close();
});

test('keyboard focus shows a ring, and toasts and saving are announced', async () => {
  const { context, page, errors } = await signedIn(browser, server.url);
  await SCREENS.find(([name]) => name === 'My Duties')[1](page);
  await page.locator('nav.tabs [data-tab="my"]').focus();
  for (let step = 0; step < 12; step++) {
    await page.keyboard.press('Tab');
    const ring = await page.evaluate(() => {
      const element = document.activeElement;
      const style = getComputedStyle(element);
      return { what: element.outerHTML.slice(0, 80), shown: style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2 };
    });
    assert.ok(ring.shown, 'no focus ring on ' + ring.what);
  }
  assert.equal(await page.locator('#toasts').getAttribute('aria-live'), 'polite');
  const live = page.locator('#save-live-status');
  assert.equal(await live.getAttribute('role'), 'status');
  await page.evaluate(() => { const row = document.createElement('div'); row.className = 'is-busy'; row.id = 'fake-busy'; document.getElementById('view').append(row); });
  await page.waitForFunction(() => document.getElementById('save-live-status').textContent === 'Saving…');
  await page.evaluate(() => document.getElementById('fake-busy').remove());
  await page.waitForFunction(() => document.getElementById('save-live-status').textContent === 'Saved');
  assert.deepEqual(errors, []);
  await context.close();
});
