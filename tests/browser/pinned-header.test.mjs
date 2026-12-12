/* The Schedule's day card: its date header stays pinned under the app
   header while the duty rows scroll past, gaining a hairline (and, without
   Reduce Motion, a light blur) only while pinned, at the same height.
   Fake data only.
   Run: node --test tests/browser/pinned-header.test.mjs */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn } from './harness.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser?.close(); server?.stop(); });

async function signedIn(t, options = {}) {
  const opened = await openPage(browser, server.url, { viewport: { width: 375, height: 812 }, scheduleView: 'month', ...options });
  t.after(() => opened.context.close());
  await unlock(opened.page);
  await signIn(opened.page, 'B. Adam');
  await opened.page.locator('#view .sch-daycard-title').waitFor();
  return opened;
}

const TITLE = '#view .sch-daycard-title';
const state = page => page.locator(TITLE).evaluate(el => {
  const style = getComputedStyle(el);
  const pin = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--label-top')) || 0;
  return {
    pin, top: el.getBoundingClientRect().top, height: el.getBoundingClientRect().height,
    position: style.position, stuck: el.hasAttribute('data-stuck'),
    shadow: style.boxShadow, blur: style.backdropFilter, bg: style.backgroundColor
  };
});

// Scroll so the card's top is just above the pin line, its rows still below.
async function scrollIntoPin(page) {
  await page.evaluate(() => {
    const card = document.querySelector('#view .sch-daycard');
    const pin = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--label-top')) || 0;
    const room = card.getBoundingClientRect().height;
    // Make room to scroll on short fake days.
    document.body.style.paddingBottom = '1200px';
    window.scrollTo(0, card.getBoundingClientRect().top + scrollY - pin + Math.min(60, room / 3));
  });
  await page.waitForFunction(sel => document.querySelector(sel).hasAttribute('data-stuck'), TITLE);
}

for (const dark of [false, true]) {
  test(`the day card's date pins under the app header with a hairline only while pinned (${dark ? 'dark' : 'light'})`, async t => {
    const { page, errors } = await signedIn(t, { dark });
    await page.evaluate(() => window.scrollTo(0, 0));
    const resting = await state(page);
    assert.equal(resting.position, 'sticky');
    assert.equal(resting.stuck, false, 'not marked while in its own place');
    assert.equal(resting.shadow, 'none', 'no hairline at rest');

    await scrollIntoPin(page);
    const pinned = await state(page);
    assert.ok(Math.abs(pinned.top - pinned.pin) <= 1, `pinned at the app header's foot (${pinned.top} vs ${pinned.pin})`);
    assert.equal(pinned.stuck, true);
    assert.match(pinned.shadow, /0px 1px 0px/, 'a 1px hairline under it');
    assert.equal(pinned.height, resting.height, 'no taller than at rest');
    assert.equal(pinned.blur, 'none', 'no blur under Reduce Motion');

    // Without Reduce Motion: a light blur on a see-through fill.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.waitForTimeout(250); // the 150ms fade
    const moving = await state(page);
    assert.match(moving.blur, /blur\(10px\)/);
    assert.match(moving.bg, /\/ 0\.8|, 0\.8/, 'see-through: ' + moving.bg);

    // Back at the top: plain again.
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForFunction(sel => !document.querySelector(sel).hasAttribute('data-stuck'), TITLE);
    assert.deepEqual(errors, []);
  });
}

test('the card\'s end pushes the pinned date up and away', async t => {
  const { page, errors } = await signedIn(t);
  await page.evaluate(() => {
    document.body.style.paddingBottom = '1200px';
    const card = document.querySelector('#view .sch-daycard');
    window.scrollTo(0, card.getBoundingClientRect().bottom + scrollY);
  });
  const gone = await page.locator(TITLE).evaluate(el => el.getBoundingClientRect().bottom <= el.closest('.sch-daycard').getBoundingClientRect().bottom + 0.5);
  assert.ok(gone, 'the date stays inside its card');
  assert.deepEqual(errors, []);
});
