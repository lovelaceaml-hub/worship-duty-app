/* Nothing follows the page under the app header on a phone (Anthony,
   2026-12-12: "I don't like the header row following"): My Duty's section
   labels, the Schedule's day card date and the Help and Your serving
   section bar all scroll with the page. Fake data only.
   Run: node --test tests/browser/no-following-headers.test.mjs */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn, tab, PHONE } from './harness.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser?.close(); server?.stop(); });

async function signedIn(t, member, viewport = PHONE) {
  const opened = await openPage(browser, server.url, { viewport, scheduleView: 'month' });
  t.after(() => opened.context.close());
  await unlock(opened.page);
  await signIn(opened.page, member);
  return opened;
}

const positions = (page, selector) => page.locator(selector).evaluateAll(els => els.map(el => getComputedStyle(el).position));

test('on a phone, section labels and the day card date scroll with the page', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam');
  await page.locator('#view .sch-daycard-title').waitFor();
  assert.deepEqual(await positions(page, '#view .sch-daycard-title'), ['static']);
  await tab(page, 'my');
  await page.locator('#view .duty-group-head').first().waitFor();
  const heads = await positions(page, '#view .duty-group-head');
  assert.ok(heads.length >= 1 && heads.every(position => position === 'static'), heads.join());
  // Scrolled down, the first label has gone up with the page.
  await page.evaluate(() => { document.querySelector('#view').style.paddingBottom = '1400px'; window.scrollTo(0, 400); });
  const top = await page.locator('#view .duty-group-head').first().evaluate(el => el.getBoundingClientRect().top);
  assert.ok(top < 0, 'label top ' + top);
  assert.deepEqual(errors, []);
});

test('Help: no section bar follows the page on a phone', async t => {
  for (const [viewport, shown] of [[PHONE, false]]) {
    const { page, errors } = await signedIn(t, 'S. Leah', viewport);
    await page.evaluate(() => import('/app/render.js').then(module => module.goTo('my', { account: 'help' })));
    await page.locator('#view .account-view.is-help').waitFor();
    await page.evaluate(() => window.scrollTo(0, 900));
    await page.waitForTimeout(300);
    assert.equal(await page.locator('#view [data-otp]').isVisible(), shown, viewport.width + 'px');
    assert.deepEqual(errors, []);
  }
});
