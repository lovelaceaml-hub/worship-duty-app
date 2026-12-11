import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn } from './harness.mjs';

const NAMES = ['success-check', 'songs-confirmed', 'all-caught-up', 'loading'];

/* With motion allowed (the other tests use Reduce Motion), a tab change
   plays the screen entrance, and every Lottie file in assets/motion/ renders
   in the lazily loaded player without console errors. */
test('motion: the screen entrance runs on a tab change and the Lottie files render', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await unlock(page);
  await signIn(page, 'S. Leah');
  assert.equal(await page.evaluate(() => typeof window.lottie), 'undefined', 'the player loads only when an animation plays');

  await page.locator('.header [data-act="account"][data-view="settings"]').click();
  const entrance = await page.waitForFunction(() => {
    const view = document.getElementById('view');
    if (!view.hasAttribute('data-enter')) return null;
    const names = view.firstElementChild.getAnimations().map(animation => animation.animationName);
    return names.length ? names : null;
  });
  assert.ok((await entrance.jsonValue()).includes('rise'), 'the first block of the new screen rises in');
  await page.waitForFunction(() => !document.getElementById('view').hasAttribute('data-enter'));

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
