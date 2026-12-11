/* Where the app opens (app/services/landing.js): always the Schedule, on
   the next service, unless a link names a tab. With a fake clock on a
   Saturday service day and on a Wednesday with no service.
   Run: node --test tests/browser/landing.test.mjs
   Set WDS_SHOTS to a folder to save phone screenshots there. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, launch, openPage, unlock, signIn } from './harness.mjs';

const SAT = '2026-07-11';
const SAT_EARLY = SAT + 'T08:00:00-07:00';
const SAT_LATE_MORNING = SAT + 'T10:00:00-07:00';
const WED = '2026-07-08T12:00:00-07:00';
const SHOTS = process.env.WDS_SHOTS || '';
// B. Caleb serves Saturday morning and nothing else this week.
const fixture = { patch: { ['schedule/' + SAT + '_morning']: { assignments: { Presider: 'B. Caleb', Sermon: 'S. Hannah', 'Usher 1': 'S. Leah' } } } };

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser?.close(); server?.stop(); });

async function open(member, { now, scheduleView = 'month', query = '' } = {}) {
  const opened = await openPage(browser, server.url, { now, fixture, scheduleView, landing: true, query });
  await unlock(opened.page);
  await signIn(opened.page, member);
  await opened.page.waitForTimeout(400);
  return opened;
}

const activeTab = page => page.locator('nav.tabs [aria-current="page"]').getAttribute('data-tab');

async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name + '.png') });
}

/* Where an element sits against the Schedule's sticky selector: its top,
   the selector's bottom, and the height of the window. */
const placeOf = (page, selector) => page.evaluate(selector => {
  const el = document.querySelector(selector);
  const bar = document.querySelector('#view .sch-bar').getBoundingClientRect();
  return el ? { top: el.getBoundingClientRect().top, bar: bar.bottom, barTop: bar.top, height: innerHeight } : null;
}, selector);

test('the app opens on the Schedule, whoever signs in and whatever waits elsewhere', async () => {
  // B. Caleb serves this morning and presides with songs to confirm;
  // E. Joseph leads, with items waiting in Manage.
  for (const [member, now] of [['B. Caleb', SAT_EARLY], ['B. Caleb', WED], ['E. Joseph', WED], ['S. Joanna', WED]]) {
    const { context, page, errors } = await open(member, { now });
    try {
      assert.equal(await activeTab(page), 'schedule', member + ' opens on the Schedule');
      await page.locator('#view .sch-card[data-next]').waitFor();
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});

test('the Schedule opens on the next service, in Month and in Week, under the selector', async () => {
  for (const scheduleView of ['month', 'week']) {
    const { context, page, errors } = await open('S. Joanna', { now: SAT_LATE_MORNING, scheduleView });
    try {
      assert.equal(await activeTab(page), 'schedule');
      // Morning is past its first 20 minutes: the Afternoon is next.
      assert.equal(await page.locator('#view .sch-card[data-next]').getAttribute('data-service'), SAT + '_afternoon');
      if (scheduleView === 'month') assert.equal(await page.locator('#view .sch-daychip[aria-pressed="true"]').getAttribute('data-date'), SAT, 'the month strip picks today');
      const place = await placeOf(page, '#view .sch-card[data-next]');
      assert.ok(place.top >= place.bar - 1 && place.top < place.height * 0.6, 'the next service is in view under the selector: ' + JSON.stringify(place));
      assert.ok(place.barTop >= 0, 'the selector stays on screen');
      await shot(page, 'sat-schedule-' + scheduleView);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});

test('no service today: the next one, and nothing moves once the member scrolls', async () => {
  const { context, page, errors } = await open('S. Joanna', { now: WED });
  try {
    assert.equal(await page.locator('#view .sch-daychip[aria-pressed="true"]').getAttribute('data-date'), SAT);
    assert.match(await page.locator('#view .sch-card[data-next]').getAttribute('data-service'), new RegExp('^' + SAT));
    await page.mouse.wheel(0, -2000);
    await page.waitForTimeout(200);
    await page.evaluate(() => window.__fake.set('app/settings', Object.assign(window.__fake.get('app/settings'), { schedulerName: 'B. Adam' })));
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => scrollY), 0, 'no scroll after the member scrolled');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('a link to a tab wins', async () => {
  const { context, page, errors } = await open('S. Joanna', { now: WED, query: 'tab=my' });
  try {
    assert.equal(await activeTab(page), 'my');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});
