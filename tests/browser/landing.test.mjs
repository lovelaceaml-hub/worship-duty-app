/* Where the app opens (app/services/landing.js), with a fake clock on a
   Saturday service day and on a Wednesday with no service.
   Run: node --test tests/browser/landing.test.mjs
   Set WDS_SHOTS to a folder to save phone screenshots there. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, launch, openPage, unlock, signIn, tab } from './harness.mjs';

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

async function open(member, { now, lastTab = '', scheduleView = 'day', query = '' } = {}) {
  const opened = await openPage(browser, server.url, { now, fixture, scheduleView, landing: true, query });
  if (lastTab) await opened.page.evaluate(value => localStorage.setItem('wds-last-tab', value), lastTab);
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

/* Where an element sits against the sticky header: its top, the bottom of
   the header and tab bar, and how far the page is scrolled. */
const placeOf = (page, selector) => page.evaluate(selector => {
  const el = document.querySelector(selector);
  const inset = Math.max(0, ...[...document.querySelectorAll('.header, nav.tabs')].filter(item => !item.hidden && ['sticky', 'fixed'].includes(getComputedStyle(item).position))
    .map(item => item.getBoundingClientRect()).filter(box => box.top <= 1 && box.bottom < innerHeight / 2).map(box => box.bottom));
  return el ? { top: el.getBoundingClientRect().top, inset, scrollY, height: innerHeight } : null;
}, selector);

test('service day: a member serving today opens on My Duties, on the next duty', async () => {
  const { context, page, errors } = await open('B. Caleb', { now: SAT_EARLY, lastTab: 'schedule' });
  try {
    assert.equal(await activeTab(page), 'my');
    const place = await placeOf(page, '.duty-next, .today-card, [data-today-card]');
    assert.ok(place && place.top >= place.inset - 1 && place.top < place.height * 0.6, 'the next duty is in view: ' + JSON.stringify(place));
    await shot(page, 'sat-my-duties');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('service day: the Schedule opens on today, in Month and in Week', async () => {
  for (const scheduleView of ['day', 'week']) {
    const { context, page, errors } = await open('S. Joanna', { now: SAT_LATE_MORNING, lastTab: 'schedule', scheduleView });
    try {
      assert.equal(await activeTab(page), 'schedule');
      if (scheduleView === 'day') {
        assert.equal(await page.locator('[data-act="schedule-date"][aria-pressed="true"]').getAttribute('data-date'), SAT, 'Month selects today');
        assert.match(await page.locator('.day-panel-title').textContent(), /Saturday, July 11/);
        const place = await placeOf(page, '.sch-day-panel');
        assert.ok(place.top >= place.inset - 1 && place.top < place.height * 0.6, 'today is in view: ' + JSON.stringify(place));
        await shot(page, 'sat-schedule-month');
      } else {
        assert.match(await page.locator('.sch-card').first().getAttribute('data-service'), new RegExp('^' + SAT));
        await shot(page, 'sat-schedule-week');
      }
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});

test('no service today: the Schedule opens on the next service, just below the header', async () => {
  const { context, page, errors } = await open('S. Joanna', { now: WED, lastTab: 'schedule' });
  try {
    assert.equal(await activeTab(page), 'schedule');
    assert.equal(await page.locator('[data-act="schedule-date"][aria-pressed="true"]').getAttribute('data-date'), SAT);
    const place = await placeOf(page, '.sch-day-panel');
    assert.ok(place.top >= place.inset - 1 && place.top < place.height * 0.6, 'the next service is in view: ' + JSON.stringify(place));
    const switcher = await placeOf(page, '.sch-switch');
    assert.ok(switcher.top >= switcher.inset - 1, 'the Week/Month switch stays on screen: ' + JSON.stringify(switcher));
    await shot(page, 'wed-schedule-month');
    // It never moves again by itself: scroll to the top, then a live update.
    await page.mouse.wheel(0, -2000);
    await page.waitForTimeout(200);
    await page.evaluate(() => window.__fake.set('app/settings', Object.assign(window.__fake.get('app/settings'), { schedulerName: 'B. Adam' })));
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => scrollY), 0, 'no scroll after the member scrolled');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('no service today and no last tab: My Duties; the last tab is kept per device', async () => {
  const { context, page, errors } = await open('S. Joanna', { now: WED });
  try {
    assert.equal(await activeTab(page), 'my');
    await tab(page, 'schedule');
    assert.equal(await page.evaluate(() => localStorage.getItem('wds-last-tab')), 'schedule');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('a returning member never sees the Schedule before their opening tab', async () => {
  const { context, page, errors } = await open('S. Joanna', { now: WED });
  try {
    assert.equal(await activeTab(page), 'my');
    // Open again with the sign-in held back: the screen waits, quietly.
    let release;
    const held = new Promise(resolve => { release = resolve; });
    await context.route('**/tests/fake/firebase-auth.js', async route => { await held; await route.continue(); });
    await page.goto(server.url + '/');
    await page.locator('#view .landing-hold').waitFor();
    assert.equal(await page.locator('#view .sch-top').count(), 0, 'no Schedule while the sign-in resolves');
    release();
    await page.locator('#view h2.screen-title', { hasText: 'My Duties' }).waitFor();
    assert.equal(await activeTab(page), 'my');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('a Presider within three days with songs to confirm opens that service in the planner', async () => {
  const { context, page, errors } = await open('B. Caleb', { now: WED, lastTab: 'schedule' });
  try {
    assert.equal(await activeTab(page), 'songs');
    await page.locator('#song-root[data-mounted]').waitFor();
    await page.waitForTimeout(300);
    assert.match(await page.locator('#song-root').textContent(), /Jul(y)? 11|7\/11/);
    await shot(page, 'wed-presider');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('a leader with items waiting opens on Manage', async () => {
  // E. Joseph leads Worship and Media, where B. Adam has a double duty.
  const { context, page, errors } = await open('E. Joseph', { now: WED, lastTab: 'schedule' });
  try {
    assert.equal(await activeTab(page), 'manage');
    const place = await placeOf(page, '.manage-queue, .manage-feature');
    assert.ok(place && place.top >= place.inset - 1 && place.top < place.height * 0.6, '"Needs you" is in view: ' + JSON.stringify(place));
    await shot(page, 'wed-manage');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('a link to a tab wins over every rule', async () => {
  const { context, page, errors } = await open('B. Caleb', { now: SAT_EARLY, query: 'tab=schedule' });
  try {
    assert.equal(await activeTab(page), 'schedule');
    assert.equal(await page.evaluate(() => scrollY), 0);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});
