import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn } from './harness.mjs';

const NAMES = ['success-check', 'songs-confirmed', 'all-caught-up', 'loading'];

/* With motion allowed (the other tests use Reduce Motion), a tab change is
   one crossfade: nothing in the new screen starts invisible or staggers in,
   in any frame, and the screen is never empty. Every Lottie file in
   assets/motion/ renders in the lazily loaded player without console errors. */
test('motion: a tab change never blanks or staggers the screen, and the Lottie files render', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await unlock(page);
  await signIn(page, 'B. Adam');
  assert.equal(await page.evaluate(() => typeof window.lottie), 'undefined', 'the player loads only when an animation plays');

  const tabs = await page.locator('nav.tabs [data-tab]:visible').evaluateAll(els => els.map(el => el.dataset.tab));
  assert.ok(tabs.includes('manage') && tabs.includes('songs'), 'Manage and Presider are on the bar: ' + tabs);
  for (const name of [...tabs, ...tabs.slice(0, -1).reverse()]) {
    await page.evaluate(() => {
      window.__frames = [];
      const look = el => { let o = 1; for (let n = el; n && n.nodeType === 1; n = n.parentElement) o *= parseFloat(getComputedStyle(n).opacity); return o; };
      const sample = () => {
        const view = document.getElementById('view');
        const blocks = [...view.querySelectorAll(':scope > *, :scope > :only-child > *')].slice(0, 8);
        window.__frames.push({ empty: !view.children.length || !view.innerText.trim(), low: Math.min(1, ...blocks.map(look)), enter: view.hasAttribute('data-enter') });
        if (window.__frames.length < 60) requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    });
    await page.locator(`nav.tabs [data-tab="${name}"]`).click();
    await page.waitForFunction(() => window.__frames.length >= 60);
    const frames = await page.evaluate(() => window.__frames);
    assert.equal(frames.filter(f => f.empty).length, 0, name + ': the screen is never empty');
    assert.ok(Math.min(...frames.map(f => f.low)) >= .4, name + ': nothing drops under 40% opacity');
    assert.equal(frames.filter(f => f.enter).length, 0, name + ': no per-card entrance on a tab change');
    const moving = await page.evaluate(() => [...document.querySelectorAll('#view *')].flatMap(el => el.getAnimations()).filter(a => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity && /^(rise|settle|fade-in|word-rise)$/.test(a.animationName)).length);
    assert.equal(moving, 0, name + ': no card is still fading in');
  }

  const results = await page.evaluate(async names => {
    const view = document.getElementById('view');
    const out = {};
    for (const name of names) {
      const slot = document.createElement('span');
      slot.className = 'lottie';
      slot.style.cssText = 'width:48px;height:48px';
      slot.dataset.lottie = name;
      if (name === 'all-caught-up' || name === 'loading') slot.setAttribute('data-loop', '');
      view.append(slot);
      const started = Date.now();
      while (!['playing', 'done', 'still', 'failed'].includes(slot.dataset.lottieState) && Date.now() - started < 5000) await new Promise(resolve => setTimeout(resolve, 50));
      const svg = slot.querySelector('svg');
      out[name] = { state: slot.dataset.lottieState, paths: svg ? svg.querySelectorAll('path').length : 0, width: svg ? svg.getBoundingClientRect().width : 0 };
    }
    return out;
  }, NAMES);
  for (const name of NAMES) {
    assert.equal(results[name].state === 'failed', false, name + ' loaded');
    assert.ok(results[name].paths > 0 && results[name].width > 40, name + ' drew its paths: ' + JSON.stringify(results[name]));
  }
  assert.equal(await page.evaluate(() => typeof window.lottie), 'object', 'the player loaded on demand');
  await page.waitForTimeout(1200);
  assert.deepEqual(errors, []);
  await page.context().close();
});

/* The shared recipes (styles/motion.css): a duty card opens and closes by
   animating its grid rows, the calendar's ink circle slides to the day
   tapped, and a toast still announces. Under Reduce Motion the card is
   open at once and nothing is copied for a slide. */
test('motion: card expand, the calendar circle and the toast, with and without Reduce Motion', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  for (const motion of ['no-preference', 'reduce']) {
    const { context, page, errors } = await openPage(browser, server.url);
    await page.emulateMedia({ reducedMotion: motion });
    await unlock(page);
    await signIn(page, 'S. Leah');

    // The calendar: the circle moves to the day tapped.
    const circle = page.locator('#view .cal-sel');
    const before = await circle.boundingBox();
    await page.locator('#view .sch-cell[data-date="2026-07-21"]').click();
    await page.waitForTimeout(500);
    const after = await page.locator('#view .cal-sel').boundingBox();
    const day = await page.locator('#view .sch-cell[data-date="2026-07-21"]').boundingBox();
    assert.ok(after.y > before.y, motion + ': the circle moved down to the 21st');
    assert.ok(Math.abs(after.x - day.x) < 2 && Math.abs(after.y - day.y) < 2, motion + ': it sits on the 21st');

    // My Duty: the card opens on its grid rows.
    await page.locator('nav.tabs [data-tab="my"]').click();
    const head = page.locator('#view .duty-item:not(.is-past) [data-act="duty-row"]').first();
    await head.waitFor();
    await page.waitForTimeout(400);
    // The next duty starts open: step it to all duties, then closed.
    for (let step = 0; step < 2 && await head.getAttribute('aria-expanded') === 'true'; step++) { await head.click(); await page.waitForTimeout(600); }
    await head.click();
    const item = page.locator('#view .duty-item:not(.is-past)').first();
    if (motion === 'reduce') {
      assert.equal(await item.evaluate(el => el.classList.contains('is-open')), true, 'open at once');
      assert.equal(await item.locator('.expand').evaluate(el => getComputedStyle(el).transitionDuration.split(',').every(d => parseFloat(d) === 0)), true, 'no grid-rows transition');
    } else {
      await page.waitForFunction(() => document.querySelector('#view .duty-item:not(.is-past)').classList.contains('is-open'));
    }
    await page.waitForTimeout(500);
    const rows = await item.locator('.expand').evaluate(el => getComputedStyle(el).gridTemplateRows);
    assert.ok(parseFloat(rows) > 20, motion + ': the body is open: ' + rows);
    assert.equal(await head.getAttribute('aria-expanded'), 'true');
    // The arrow steps to all duties (still open), then closes.
    await head.click();
    await page.waitForTimeout(400);
    assert.equal(await head.getAttribute('aria-expanded'), 'true');
    await head.click();
    await page.waitForTimeout(500);
    assert.equal(await head.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('#view .duty-item:not(.is-past)').first().evaluate(el => el.classList.contains('is-open')), false, motion + ': closed');

    // The toast still announces.
    await page.evaluate(() => import('/app/ui/banners.js').then(m => m.notice('Availability saved.')));
    const toast = page.locator('.toast', { hasText: 'Availability saved.' });
    await toast.waitFor();
    assert.ok(await page.locator('.toasts[role="status"], .toast[role="status"], .toasts [aria-live]').count() > 0 ||
      (await toast.evaluate(el => !!el.closest('[aria-live]'))), motion + ': the toast is in a live region');
    assert.deepEqual(errors, []);
    await context.close();
  }
});
