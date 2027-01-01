import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn, tab } from './harness.mjs';

/* Countdown pills (app/ui/countdown.js): the selected pill fills left to
   right, then the next one is selected. A tap stops it for good, and Reduce
   Motion draws no fill and never moves on by itself. The Presider's service
   has no countdown: it changes only by a tap. The tests shorten the 6s fill so they run quickly. Fake data only. */
let server, browser;
before(async () => {
  server = await startServer('.');
  browser = await launch();
});
after(async () => {
  await browser?.close();
  server?.stop();
});

const presiderFixture = { patch: { 'schedule/2026-07-18_morning': { assignments: { Presider: 'B. Adam' } } } };
const waitingFixture = { patch: {
  'schedule/2026-07-18_morning': { assignments: { 'Usher Door': 'S. Leah' }, needsReplacement: { 'Usher Door': { memberName: 'S. Leah', at: 1 } } },
  'requests/2026-07-25_morning_adam': { id: '2026-07-25_morning_adam', svcId: '2026-07-25_morning', name: 'B. Adam', memberId: 'B. Adam',
    requesterUid: 'member:B. Adam', date: '2026-07-25', service: 'Morning', duty: 'Usher Door', department: 'Usher Brothers', note: '', status: 'approved', createdAt: 1 }
} };

async function open(fixture, motion) {
  const opened = await openPage(browser, server.url, { fixture });
  await opened.page.emulateMedia({ reducedMotion: motion });
  await opened.page.addStyleTag({ content: ':root { --dur-countdown: .9s !important; }' });
  await unlock(opened.page);
  await signIn(opened.page, 'B. Adam');
  return opened;
}

const pagerText = page => page.locator('#song-root .guide-pager-text').innerText();

test('the Presider’s service changes only by a tap, and the page stays where it was', async () => {
  const { context, page, errors } = await open(presiderFixture, 'no-preference');
  await page.setViewportSize({ width: 382, height: 678 });
  await tab(page, 'songs');
  const pager = page.locator('#song-root .guide-pager .dp');
  await pager.waitFor();
  await page.waitForFunction(() => !document.getElementById('view').hasAttribute('data-enter'));
  assert.match(await pagerText(page), /^Service 1 of [2-9]$/);
  assert.equal(await page.locator('#song-root [data-countdown], #song-root .countdown-fill').count(), 0);
  // The fill is .9s here, so an automatic change would have come by now.
  await page.waitForTimeout(2500);
  assert.match(await pagerText(page), /^Service 1 of/, 'nothing changes by itself');

  // A live update that drops this service, or adds an earlier one, keeps it too.
  const title = await page.locator('#song-root .guide-date').innerText();
  const moved = await page.evaluate(async () => {
    const { data } = await import('/app/store.js');
    const { draw } = await import('/app/presider/index.js');
    const first = data.services.find(service => service.assignments.Presider === 'B. Adam' && service.date >= '2026-07-07');
    first.assignments.Presider = '';
    draw();
    const text = document.querySelector('#song-root .guide-date').innerText;
    first.assignments.Presider = 'B. Adam';
    draw();
    return text;
  });
  assert.equal(moved, title, 'the service on screen stays');

  // A redraw puts the page back once more a frame later: let it pass first.
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 300)))));

  // Every position the page shows while the service changes by hand.
  await page.evaluate(() => window.scrollTo({ top: 150, behavior: 'instant' }));
  const seen = await page.evaluate(async () => {
    const from = window.scrollY, seen = [];
    const next = document.querySelector('#song-root .dp [data-step="1"]');
    next.focus({ preventScroll: true }); // as a finger or mouse does
    next.click();
    for (let i = 0; i < 30; i++) { seen.push(Math.round(window.scrollY - from)); await new Promise(requestAnimationFrame); }
    return { from, seen };
  });
  assert.equal(seen.from, 150);
  assert.match(await pagerText(page), /^Service 2 of/);
  assert.deepEqual([...new Set(seen.seen)], [0], 'no jump to the top and back');
  assert.deepEqual(errors, []);
  await context.close();
});

test('the tabs stay readable over a black button, and Little moves up when the tabs appear', async () => {
  const { context, page, errors } = await open(presiderFixture, 'reduce');
  await page.setViewportSize({ width: 382, height: 678 });
  await tab(page, 'songs');
  // "Review songs", a black button, right under the bar's icons.
  const spot = await page.evaluate(() => {
    const bar = document.querySelector('nav.tabs').getBoundingClientRect();
    const next = document.querySelector('.guide-next').getBoundingClientRect();
    window.scrollTo({ top: window.scrollY + next.top - bar.top - 4, behavior: 'instant' });
    return { x: bar.left + 20, y: bar.top + 8 };
  });
  await page.waitForTimeout(200);
  const shot = (await page.screenshot({ clip: { x: spot.x, y: spot.y, width: 20, height: 36 } })).toString('base64');
  const darkest = await page.evaluate(async data => {
    const image = new Image();
    image.src = 'data:image/png;base64,' + data;
    await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
    const draw = canvas.getContext('2d');
    draw.drawImage(image, 0, 0);
    const pixels = draw.getImageData(0, 0, image.width, image.height).data;
    let low = 255;
    for (let i = 0; i < pixels.length; i += 4) low = Math.min(low, pixels[i]);
    return low;
  }, shot);
  assert.ok(darkest > 205, 'no dark smudge behind the tabs: ' + darkest);

  const gap = () => page.evaluate(() => document.querySelector('nav.tabs').getBoundingClientRect().top - document.querySelector('.assistant-launch').getBoundingClientRect().bottom);
  await page.evaluate(() => { document.querySelector('nav.tabs').style.display = 'none'; window.dispatchEvent(new Event('resize')); });
  await page.waitForTimeout(200);
  await page.evaluate(() => { document.querySelector('nav.tabs').style.display = ''; });
  await page.waitForTimeout(200);
  assert.ok(await gap() >= 0, 'Little is above the tabs again: ' + await gap());
  assert.deepEqual(errors, []);
  await context.close();
});

const selected = dialog => dialog.locator('.little-go').evaluateAll(all => all.findIndex(button => button.classList.contains('is-on')));

test('Little’s waiting items: the selected button fills, the next is selected, and a tap stops it', async () => {
  const { context, page, errors } = await open(waitingFixture, 'no-preference');
  await page.waitForFunction(() => document.querySelector('.assistant-launch')?.dataset.alert === 'x');
  await page.locator('.assistant-launch').click();
  const dialog = page.getByRole('dialog', { name: 'Little Assistant' });
  await dialog.waitFor();
  const items = dialog.locator('.little-items');
  assert.equal(await items.getAttribute('data-countdown'), 'little-items');
  assert.equal(await dialog.locator('.little-go').count(), 3);
  assert.equal(await selected(dialog), 0);
  assert.equal(await dialog.locator('.little-go.is-on .countdown-fill').count(), 1);
  await page.waitForFunction(() => document.querySelectorAll('.little-go')[1]?.classList.contains('is-on'), null, { timeout: 5000 });
  assert.equal(await dialog.locator('.countdown-fill').count(), 1, 'only the selected one fills');

  // A tap on the items stops it where it is.
  await items.locator('.little-text').first().click();
  const at = await selected(dialog);
  assert.equal(await dialog.locator('.countdown-fill').count(), 0);
  await page.waitForTimeout(1600);
  assert.equal(await selected(dialog), at, 'no autoplay after a tap');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Reduce Motion: Little’s waiting items keep the first selected, with no fill', async () => {
  const { context, page, errors } = await open(waitingFixture, 'reduce');
  await page.waitForFunction(() => document.querySelector('.assistant-launch')?.dataset.alert === 'x');
  await page.locator('.assistant-launch').click();
  const dialog = page.getByRole('dialog', { name: 'Little Assistant' });
  await dialog.waitFor();
  assert.equal(await dialog.locator('.little-items[data-countdown], .countdown-fill').count(), 0);
  await page.waitForTimeout(1600);
  assert.equal(await selected(dialog), 0);
  assert.deepEqual(errors, []);
  await context.close();
});
