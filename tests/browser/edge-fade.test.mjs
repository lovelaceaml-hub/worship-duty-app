/* Scroll edge fades (.edge-fade, styles/motion.css and ui/motion.js): a row
   that scrolls sideways fades 24px only at an end with more to show, the
   fade eases in, and under Reduce Motion the fade stays while the easing
   stops. Fake data only.
   Run: node --test tests/browser/edge-fade.test.mjs */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn } from './harness.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser?.close(); server?.stop(); });

/* The two ends of a row, in px, once scrolling has settled. */
const ends = (page, selector) => page.evaluate(async selector => {
  const row = document.querySelector(selector);
  await new Promise(resolve => setTimeout(resolve, 450));
  const style = getComputedStyle(row);
  return { start: parseFloat(style.getPropertyValue('--mask-start')), end: parseFloat(style.getPropertyValue('--mask-end')) };
}, selector);
const scrollTo = (page, selector, where) => page.evaluate(([selector, where]) => {
  const row = document.querySelector(selector);
  row.scrollLeft = where === 'end' ? row.scrollWidth : where === 'middle' ? (row.scrollWidth - row.clientWidth) / 2 : 0;
}, [selector, where]);

/* A test row of fake chips, added to the screen. */
async function addRow(page, { wide }) {
  await page.evaluate(wide => {
    document.getElementById('edge-test')?.remove();
    const row = document.createElement('div');
    row.id = 'edge-test';
    row.className = 'edge-fade';
    row.style.cssText = 'display:flex;gap:8px;overflow-x:auto;width:300px';
    for (let i = 0; i < (wide ? 12 : 2); i++) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'chip';
      chip.style.flex = '0 0 auto';
      chip.textContent = 'Chip ' + (i + 1);
      row.append(chip);
    }
    document.getElementById('view').prepend(row);
  }, wide);
}

for (const motion of ['no-preference', 'reduce']) {
  test(`edge fades follow the scroll (${motion === 'reduce' ? 'Reduce Motion' : 'motion allowed'})`, async () => {
    const { context, page, errors } = await openPage(browser, server.url);
    await page.emulateMedia({ reducedMotion: motion });
    await unlock(page);
    await signIn(page, 'S. Leah');

    await addRow(page, { wide: false });
    assert.deepEqual(await ends(page, '#edge-test'), { start: 0, end: 0 }, 'a row that fits has no fade');

    await addRow(page, { wide: true });
    assert.deepEqual(await ends(page, '#edge-test'), { start: 0, end: 24 }, 'at the start only the right end fades');
    await scrollTo(page, '#edge-test', 'middle');
    assert.deepEqual(await ends(page, '#edge-test'), { start: 24, end: 24 }, 'in the middle both ends fade');
    await scrollTo(page, '#edge-test', 'end');
    assert.deepEqual(await ends(page, '#edge-test'), { start: 24, end: 0 }, 'at the end only the left end fades');

    const style = await page.evaluate(() => {
      const row = document.getElementById('edge-test');
      const css = getComputedStyle(row);
      return { mask: css.maskImage || css.webkitMaskImage, transition: css.transitionProperty, duration: css.transitionDuration, easing: css.transitionTimingFunction };
    });
    assert.match(style.mask, /linear-gradient/, 'the row is masked');
    if (motion === 'reduce') {
      assert.doesNotMatch(style.transition, /--mask/, 'Reduce Motion stops the easing');
    } else {
      const driven = await page.evaluate(() => typeof ScrollTimeline === 'function'
        ? document.getElementById('edge-test').getAnimations().filter(a => a.timeline instanceof ScrollTimeline).map(a => a.animationName).sort()
        : null);
      if (driven) assert.deepEqual(driven, ['edge-fade-end', 'edge-fade-start'], 'the row\'s own scroll drives the fades');
      assert.match(style.transition, /--mask-start.*--mask-end/);
      assert.match(style.duration, /0\.3s/);
      assert.match(style.easing, /cubic-bezier\(0\.4, 0, 0\.2, 1\)/);
    }

    // A tap on a faded chip still lands at once.
    await scrollTo(page, '#edge-test', 'middle');
    const clicked = await page.evaluate(() => new Promise(resolve => {
      const chip = document.querySelector('#edge-test .chip:last-child');
      chip.addEventListener('click', () => resolve(true), { once: true });
      chip.click();
    }));
    assert.equal(clicked, true);
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('the year heatmap on Your serving uses the shared edge fade', async () => {
  const { context, page, errors } = await openPage(browser, server.url);
  await unlock(page);
  await signIn(page, 'S. Leah');
  await page.locator('.header [data-act="open-side-menu"]').click();
  await page.locator('[data-slot="menu"] [data-view="serving"]').click();
  const row = page.locator('#view .hm-scroll.edge-fade');
  await row.waitFor();
  const state = await page.evaluate(async () => {
    const el = document.querySelector('#view .hm-scroll');
    await new Promise(resolve => setTimeout(resolve, 450));
    return { over: el.scrollWidth > el.clientWidth + 2, start: el.hasAttribute('data-fade-start'), end: el.hasAttribute('data-fade-end'), left: el.scrollLeft, room: el.scrollWidth - el.clientWidth };
  });
  assert.ok(state.over, 'the year is wider than a phone');
  assert.equal(state.start, state.left > 2, 'the left end fades only once scrolled');
  assert.equal(state.end, state.left < state.room - 2, 'the right end fades while more remains');
  assert.deepEqual(errors, []);
  await context.close();
});
