/* Shared-element transitions and phone gestures (app/ui/transitions.js,
   app/ui/gestures.js), driven with real touch input through the Chrome
   DevTools protocol, so the app sees touch pointer events and touch events
   as on a phone. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { startServer, launch, unlock, signIn, tab, section, PHONE, TODAY, NOW } from './harness.mjs';

const SHOTS = process.env.WDS_SHOTS || '';
let server, browser;
before(async () => { server = await startServer('.'); browser = await launch(); });
after(async () => { await browser?.close(); server?.stop(); });

/* A touch phone with motion on (the harness pages use Reduce Motion). */
async function phone(member, { scheduleView = 'week', reducedMotion = 'no-preference' } = {}) {
  const context = await browser.newContext({ viewport: PHONE, hasTouch: true, timezoneId: 'America/Los_Angeles', reducedMotion, serviceWorkers: 'block' });
  await context.addInitScript(view => {
    try {
      localStorage.setItem('wds-schedule-view', view);
      localStorage.setItem('wds-welcome-seen', '{"*":1}'); // no first-run welcome (ui/welcome.js)
    } catch (_error) { /* none */ }
  }, scheduleView);
  await context.route('https://docs.google.com/**', route => route.abort('blockedbyclient'));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.clock.setSystemTime(new Date(NOW));
  await page.goto(server.url + '/?today=' + TODAY + '&tab=schedule'); // not the landing tab (services/landing.js)
  await unlock(page);
  await signIn(page, member);
  const cdp = await context.newCDPSession(page);
  return { context, page, errors, cdp };
}

/* One finger from `from` to `to` in small steps, then lifted. */
async function drag(cdp, from, to, steps = 12) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] });
  for (let i = 1; i <= steps; i++) {
    const x = from.x + (to.x - from.x) * i / steps, y = from.y + (to.y - from.y) * i / steps;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

/* Notes every value html[data-vt] takes, so a test can tell a view
   transition ran (or the fallback fade). */
async function watchVt(page) {
  await page.evaluate(() => {
    window.__vt = [];
    new MutationObserver(() => window.__vt.push(document.documentElement.dataset.vt || ''))
      .observe(document.documentElement, { attributes: true, attributeFilter: ['data-vt'] });
  });
}

async function shot(page, name) {
  if (!SHOTS) return;
  await fs.mkdir(SHOTS, { recursive: true });
  await page.screenshot({ path: SHOTS + '/' + name + '.png' });
}

test('a week card morphs into the service page title with a view transition', async () => {
  const { context, page, errors } = await phone('B. Adam');
  await page.locator('#view .sch-card').first().waitFor();
  await shot(page, '1-week');
  const key = await page.locator('#view .sch-card').first().getAttribute('data-vt');
  assert.match(key, /^service-/);
  const supported = await page.evaluate(() => typeof document.startViewTransition === 'function');
  await page.evaluate(() => {
    window.__named = [];
    const start = Document.prototype.startViewTransition;
    if (!start) return;
    document.startViewTransition = function (update) {
      const before = [...document.querySelectorAll('[data-vt]')].filter(el => el.style.viewTransitionName).map(el => el.dataset.vt);
      const run = start.call(document, () => {
        update();
        const after = [...document.querySelectorAll('[data-vt]')].filter(el => el.style.viewTransitionName).map(el => el.dataset.vt);
        window.__named.push({ before, after });
      });
      window.__finished = run.finished.then(() => 'finished', () => 'skipped');
      return run;
    };
  });
  await watchVt(page);
  await page.locator('#view .sch-card').first().locator('.sch-card-head').click();
  // The action ran: the service's own page, titled with the same key.
  await page.locator(`#view .sch-detail-title[data-vt="${key}"]`).waitFor();
  if (supported) {
    assert.equal(await page.evaluate(() => window.__finished), 'finished');
    assert.deepEqual(await page.evaluate(() => window.__named), [{ before: [key], after: [key] }]);
    assert.deepEqual(await page.evaluate(() => window.__vt), ['running', '']);
    assert.equal(await page.locator('[style*="view-transition-name"]').count(), 0, 'names are cleared afterwards');
  } else {
    assert.equal((await page.evaluate(() => window.__vt))[0], 'fallback');
  }
  await shot(page, '2-service');

  // Without the API the new screen fades in instead.
  await page.evaluate(() => { document.startViewTransition = undefined; window.__vt = []; });
  await page.locator('#view [data-act="schedule-back"]').click();
  await page.locator('#view .sch-card').first().locator('.sch-card-head').click();
  await page.locator(`#view .sch-detail-title[data-vt="${key}"]`).waitFor();
  assert.equal((await page.evaluate(() => window.__vt))[0], 'fallback');
  assert.deepEqual(errors, []);
  await context.close();
});

test('under Reduce Motion the screen swaps at once', async () => {
  const { context, page, errors } = await phone('B. Adam', { reducedMotion: 'reduce' });
  await watchVt(page);
  await page.locator('#view .sch-card').first().locator('.sch-card-head').click();
  await page.locator('#view .sch-detail-title').waitFor();
  assert.deepEqual(await page.evaluate(() => window.__vt), []);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a swipe right from the left third opens the side menu; nothing else does', async () => {
  const { context, page, errors, cdp } = await phone('S. Grace');
  const menu = page.locator('[data-slot="menu"]');
  const closed = async () => assert.equal(await menu.isHidden(), true);
  // Short of the mark, from the right two thirds, or mostly downward: no menu.
  await drag(cdp, { x: 20, y: 420 }, { x: 70, y: 422 });
  await page.waitForTimeout(300);
  await closed();
  await drag(cdp, { x: 180, y: 420 }, { x: 330, y: 425 });
  await page.waitForTimeout(300);
  await closed();
  await drag(cdp, { x: 20, y: 300 }, { x: 110, y: 520 });
  await page.waitForTimeout(300);
  await closed();
  // Sideways from well inside the left third, not only the edge: the menu opens.
  await drag(cdp, { x: 100, y: 420 }, { x: 260, y: 430 });
  await menu.waitFor({ state: 'visible' });
  assert.equal(await page.locator('.header [data-act="open-side-menu"]').getAttribute('aria-expanded'), 'true');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.screen), 'schedule', 'still on the Schedule');
  assert.deepEqual(errors, []);
  await context.close();
});

test('on a service\'s page a swipe right goes back instead of opening the menu', async () => {
  const { context, page, errors, cdp } = await phone('S. Grace');
  await page.locator('#view .sch-card').first().locator('.sch-card-head').click();
  await page.locator('#view .sch-detail').waitFor();
  await drag(cdp, { x: 60, y: 420 }, { x: 240, y: 428 });
  await page.locator('#view .sch-detail').waitFor({ state: 'detached' });
  assert.equal(await page.locator('[data-slot="menu"]').isHidden(), true, 'no menu');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.screen), 'schedule');
  assert.deepEqual(errors, []);
  await context.close();
});

test('on Tasks a swipe right goes back to the page it was opened from', async () => {
  const { context, page, errors, cdp } = await phone('S. Grace');
  await page.locator('#view .sch-card').first().waitFor();
  await page.locator('.header [data-slot="header-tasks"]').click();
  await page.locator('#view .account-view.is-tasks').waitFor();
  await drag(cdp, { x: 60, y: 420 }, { x: 240, y: 428 });
  await page.locator('#view .account-view.is-tasks').waitFor({ state: 'detached' });
  assert.equal(await page.locator('[data-slot="menu"]').isHidden(), true, 'no menu');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.screen), 'schedule');
  assert.deepEqual(errors, []);
  await context.close();
});

test('a swipe across the page does not change tabs or months', async () => {
  const { context, page, errors, cdp } = await phone('S. Grace', { scheduleView: 'month' });
  const label = () => page.locator('#view .sch-period .mc-label').innerText();
  const month = await label();
  // Right to left anywhere, and left to right from the right two thirds.
  for (const [from, to] of [[{ x: 330, y: 420 }, { x: 60, y: 425 }], [{ x: 170, y: 420 }, { x: 300, y: 425 }]]) {
    await drag(cdp, from, to, 6);
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.screen), 'schedule', 'no tab swipe');
  }
  const changer = await page.locator('#view .sch-period .mc').boundingBox();
  await drag(cdp, { x: changer.x + 150, y: changer.y + 12 }, { x: changer.x + 300, y: changer.y + 14 }, 6);
  await page.waitForTimeout(300);
  assert.equal(await label(), month, 'no month swipe');
  assert.equal(await page.locator('[data-slot="menu"]').isHidden(), true);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a duty row swipes left to show Can\'t make it, which opens the change request', async () => {
  const { context, page, errors, cdp } = await phone('S. Naomi');
  await tab(page, 'my');
  const row = page.locator('#view [data-swipe-actions]').first();
  const key = await row.getAttribute('data-key');
  // Mid-screen, clear of Little at the bottom corner.
  await row.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await page.waitForTimeout(500);
  let box = await row.boundingBox();
  let y = box.y + box.height / 2;
  // A mouse drag is only a mouse drag.
  await page.mouse.move(box.x + box.width - 20, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 180, y, { steps: 8 });
  await page.mouse.up();
  assert.equal(await row.locator('.swipe-actions').count(), 0);
  // The drag's click may have opened the row's team: find it again.
  await row.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await page.waitForTimeout(300);
  box = await row.boundingBox();
  y = box.y + Math.min(box.height / 2, 38);
  assert.equal(await row.evaluate((el, at) => el.contains(document.elementFromPoint(at.x, at.y)), { x: box.x + box.width - 20, y }), true, 'the row is under the finger');
  // A short swipe springs shut.
  await drag(cdp, { x: box.x + box.width - 20, y }, { x: box.x + box.width - 45, y });
  await page.waitForTimeout(600);
  assert.equal(await row.getAttribute('data-swipe-open'), null);
  await drag(cdp, { x: box.x + box.width - 20, y }, { x: box.x + box.width - 160, y });
  const action = row.locator('.swipe-actions button', { hasText: 'Can\'t make it' });
  await action.waitFor();
  assert.equal(await row.getAttribute('data-swipe-open'), '');
  await page.waitForTimeout(600);
  const shown = await action.boundingBox();
  assert.ok(shown.x + shown.width <= box.x + box.width + 1 && shown.width === 72, 'the 72px button is inside the row');
  assert.equal(await action.getAttribute('data-act'), 'request-open');
  assert.equal(await action.getAttribute('data-key'), key);
  await shot(page, '4-row-open');
  await action.tap();
  await page.locator(`form[data-act="request-send"][data-key="${key}"] #request-note`).waitFor();
  await page.waitForTimeout(500);
  await shot(page, '5-request');
  assert.deepEqual(errors, []);
  await context.close();
});

test('pulling down at the top brings the white sheep down and refreshes', async () => {
  const { context, page, errors, cdp } = await phone('B. Adam');
  // The Schedule opens on the next service, scrolled under the selector.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(100);
  await page.evaluate(() => {
    window.__sheep = [];
    new MutationObserver(() => {
      const sheep = document.querySelector('.pull-sheep');
      if (sheep) window.__sheep.push(sheep.dataset.state);
    }).observe(document.body, { attributes: true, subtree: true, childList: true, attributeFilter: ['data-state'] });
  });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 260 }] });
  for (let i = 1; i <= 12; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200, y: 260 + i * 16 }] });
  assert.equal(await page.locator('.pull-sheep').getAttribute('data-state'), 'ready');
  assert.match(await page.locator('.pull-sheep img').getAttribute('src'), /sheep\/white\.webp/);
  await shot(page, '6-pull');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForFunction(() => document.querySelector('.pull-sheep').dataset.state === 'refreshing');
  await page.waitForTimeout(250);
  await shot(page, '7-refreshing');
  await page.waitForFunction(() => document.querySelector('.pull-sheep').dataset.state === 'settle', null, { timeout: 5000 });
  const states = await page.evaluate(() => window.__sheep);
  assert.ok(states.indexOf('pull') < states.indexOf('ready') && states.indexOf('ready') < states.indexOf('refreshing'));
  assert.equal(await page.evaluate(() => scrollY), 0);
  assert.deepEqual(errors, []);
  await context.close();
});
