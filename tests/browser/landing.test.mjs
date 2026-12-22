/* Where the app opens (app/services/landing.js): My Duty for a member
   with duties coming up, else the Schedule, on the next service, unless a
   link names a tab. With a fake clock on a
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

test('the app opens on My Duty for a member with duties, else on the Schedule', async () => {
  // B. Caleb serves Saturday morning and presides with songs to confirm;
  // S. Joanna has no duties coming up.
  for (const [member, now] of [['B. Caleb', SAT_EARLY], ['B. Caleb', WED]]) {
    const { context, page, errors } = await open(member, { now });
    try {
      assert.equal(await activeTab(page), 'my', member + ' opens on My Duty');
      assert.equal(await page.title(), 'My Duty · LV Zion Worship Duty');
      await page.locator('#view .schedule-calendar.is-mine .duty-item').first().waitFor();
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
  const { context, page, errors } = await open('S. Joanna', { now: WED });
  try {
    assert.equal(await activeTab(page), 'schedule', 'no duties: the Schedule');
    await page.locator('#view .sch-card[data-next]').waitFor();
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('links: ?tab=schedule opens the Schedule, and an old Department link does too', async () => {
  for (const query of ['tab=schedule', 'tab=department']) {
    const { context, page, errors } = await open('B. Caleb', { now: WED, query });
    try {
      assert.equal(await activeTab(page), 'schedule', query);
      await page.locator('#view .sch-grid').waitFor();
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});

test('the Schedule opens on the next service\'s day and time, even with a saved Week preference', async () => {
  for (const scheduleView of ['month', 'week']) {
    const { context, page, errors } = await open('S. Joanna', { now: SAT_LATE_MORNING, scheduleView });
    try {
      assert.equal(await activeTab(page), 'schedule');
      // Morning is past its first 20 minutes: the Afternoon is next.
      assert.equal(await page.locator('#view .sch-card[data-next]').getAttribute('data-service'), SAT + '_afternoon');
      assert.equal(await page.locator('#view .sch-cell[aria-pressed="true"]').getAttribute('data-date'), SAT, 'the calendar picks today');
      assert.equal(await page.locator('#view .sch-time[aria-pressed="true"]').getAttribute('data-service'), SAT + '_afternoon', 'and the next time');
      assert.equal(await page.evaluate(() => scrollY), 0, 'the calendar stays in view');
      await shot(page, 'sat-schedule-' + scheduleView);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});

test('no service today: the next one, and nothing moves once the member scrolls', async () => {
  const { context, page, errors } = await open('S. Joanna', { now: WED });
  try {
    assert.equal(await page.locator('#view .sch-cell[aria-pressed="true"]').getAttribute('data-date'), SAT);
    assert.match(await page.locator('#view .sch-card[data-next]').getAttribute('data-service'), new RegExp('^' + SAT));
    await page.mouse.wheel(0, -2000);
    await page.waitForTimeout(200);
    await page.evaluate(() => window.__fake.set('app/settings', Object.assign(window.__fake.get('app/settings'), { schedulerName: 'B. Adam' })));
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => scrollY), 0, 'no scroll after the member scrolled');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('a link to a tab wins: ?tab=my opens My Duty, even with no duties', async () => {
  const { context, page, errors } = await open('S. Joanna', { now: WED, query: 'tab=my' });
  try {
    assert.equal(await activeTab(page), 'my');
    await page.locator('#view .schedule-calendar.is-mine .sheep-empty', { hasText: 'You have no upcoming duties.' }).waitFor();
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});
