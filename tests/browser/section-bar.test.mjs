/* The phone's section bar ("On this page" on Help and Your serving): it
   shows under the header once the first section's heading has gone under
   it, names the section being read, opens a compact list of sections and
   jumps to one. With Reduce Motion nothing moves. Fake data only.
   Run: node --test tests/browser/section-bar.test.mjs */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn } from './harness.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser?.close(); server?.stop(); });

async function open(member, view, motion, viewport) {
  const opened = await openPage(browser, server.url, viewport ? { viewport } : {});
  await opened.page.emulateMedia({ reducedMotion: motion });
  await unlock(opened.page);
  await signIn(opened.page, member);
  await opened.page.locator('.header [data-act="open-side-menu"]').click();
  await opened.page.locator(`[data-slot="menu"] [data-view="${view}"]`).click();
  await opened.page.locator('#view .account-view.is-' + view).waitFor();
  return opened;
}

const barStyle = page => page.evaluate(() => {
  const style = getComputedStyle(document.querySelector('#view .otp-pill'));
  return { opacity: style.opacity, transition: style.transitionDuration, timing: style.transitionTimingFunction, transform: style.transform };
});

test('Your serving: the bar slides in under the header, names the section and jumps', async () => {
  const { context, page, errors } = await open('S. Leah', 'serving', 'no-preference', { width: 390, height: 600 });
  const nav = page.locator('#view .serving nav[data-otp]');
  const bar = nav.locator('button.otp-pill');
  assert.equal(await bar.getAttribute('aria-expanded'), 'false');
  assert.deepEqual(await nav.locator('.otp-link').allInnerTexts(), ['In numbers', 'Serving in 2026', 'A little insight']);
  // Hidden at the top, with the motion asked for.
  assert.equal(await bar.isVisible(), false);
  const hidden = await barStyle(page);
  assert.equal(hidden.opacity, '0');
  assert.match(hidden.transition, /0\.2s/);
  assert.match(hidden.timing, /cubic-bezier\(0\.4, 0, 0\.2, 1\)/);
  assert.match(hidden.transform, /matrix\(1, 0, 0, 1, 0, -6\)/);
  // Past the first heading it shows, right under the header, across the page.
  await page.evaluate(() => window.scrollTo(0, document.getElementById('serving-numbers').getBoundingClientRect().top + scrollY - 20));
  await page.waitForFunction(() => document.querySelector('#view [data-otp]').hasAttribute('data-past'));
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#view .otp-pill')).opacity === '1');
  const box = await bar.boundingBox();
  const header = await page.locator('.header').first().boundingBox();
  assert.ok(Math.abs(box.y - (header.y + header.height)) <= 2, `the bar sits under the header (${box.y} vs ${header.y + header.height})`);
  assert.ok(box.height <= 40, 'slim');
  await page.waitForFunction(() => document.querySelector('#view .otp-current').textContent === 'In numbers');
  // The list opens with a short scale and fade; the current one is marked.
  await bar.click();
  assert.equal(await bar.getAttribute('aria-expanded'), 'true');
  const panel = nav.locator('.otp-panel');
  assert.equal(await panel.isVisible(), true);
  assert.match(await panel.evaluate(el => getComputedStyle(el).animationName), /dialog-in/);
  assert.equal(await panel.evaluate(el => getComputedStyle(el).animationDuration), '0.2s');
  assert.equal(await nav.locator('.otp-link[aria-current="true"]').innerText(), 'In numbers');
  await nav.locator('.otp-link', { hasText: 'Serving in 2026' }).click();
  assert.equal(await nav.getAttribute('data-open'), null, 'the list closes');
  assert.equal(await bar.getAttribute('aria-expanded'), 'false');
  await page.waitForFunction(() => document.querySelector('#view .otp-current').textContent === 'Serving in 2026');
  await page.waitForFunction(() => { const top = document.getElementById('serving-year').getBoundingClientRect().top; return top > 90 && top < 130; });
  // Back at the top the bar hides again.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForFunction(() => !document.querySelector('#view [data-otp]').hasAttribute('data-past'));
  assert.deepEqual(errors, []);
  await context.close();
});

test('Help with Reduce Motion: the bar and list appear without moving', async () => {
  const { context, page, errors } = await open('S. Leah', 'help', 'reduce');
  const nav = page.locator('#view .help nav[data-otp]');
  const bar = nav.locator('button.otp-pill');
  await page.evaluate(() => window.scrollTo(0, 900));
  await page.waitForFunction(() => document.querySelector('#view [data-otp]').hasAttribute('data-past'));
  const shown = await barStyle(page);
  assert.equal(shown.opacity, '1');
  assert.equal(shown.transition, '0s');
  assert.equal(shown.transform, 'none');
  await bar.click();
  assert.equal(await nav.locator('.otp-panel').evaluate(el => getComputedStyle(el).animationName), 'none');
  await nav.locator('.otp-link', { hasText: 'Questions' }).click();
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior), 'auto');
  await page.waitForFunction(() => document.querySelector('#view .otp-current').textContent === 'Questions');
  assert.deepEqual(errors, []);
  await context.close();
});
