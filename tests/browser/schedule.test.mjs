/* My Duty and the Schedule after Anthony's December 11 passes: four tabs
   (My Duty, Schedule, Presider, Manage); My Duty is My Duties' own list;
   the Schedule is a month calendar with the chosen day's card; Week or
   Month (and, on the Schedule, the departments) in View options (the
   header's sliders button); Month by default; no "Show all" toggles; the
   month changer (here and on Availability) is a heading and two plain
   arrows; the member's own duties marked everywhere.
   Run: node --test tests/browser/schedule.test.mjs */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn, tab, TODAY } from './harness.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser?.close(); server?.stop(); });

async function signedIn(t, member, options = {}) {
  const opened = await openPage(browser, server.url, options);
  t.after(() => opened.context.close());
  await unlock(opened.page);
  await signIn(opened.page, member);
  return opened;
}

const viewButton = page => page.locator('.header [data-act="schedule-filters"]');
async function viewOptions(page) {
  await viewButton(page).click();
  await page.locator('#schedule-view-options').waitFor();
}
const rowsOf = locator => locator.locator('.sch-rows > div').evaluateAll(rows => rows.map(row => [row.querySelector('dt').textContent, row.querySelector('dd').textContent, row.classList.contains('is-mine')]));

test('Month is the default for everyone, with no Week / Month switch on the page', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam', { scheduleView: '' });
  assert.equal(await page.evaluate(() => localStorage.getItem('wds-schedule-view')), null, 'nothing chosen yet');
  assert.equal(await page.locator('#view [data-act="schedule-mode"]').count(), 0, 'no Week / Month on the page');
  assert.equal(await page.locator('#view .sch-period .mc-label').innerText(), 'July 2026');
  assert.ok(await page.locator('#view .sch-grid .sch-cell').count() >= 35, 'a whole month');
  assert.equal(await page.locator('#view [data-act="schedule-filters"]').count(), 0, 'no Filter button on the page');
  assert.deepEqual(errors, []);
});

test('no "Show all" toggles in either view', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam');
  for (const view of ['schedule', 'my']) {
    await tab(page, view);
    assert.equal(await page.locator('[data-act="schedule-show-all"], .sch-toggle').count(), 0);
    assert.doesNotMatch(await page.locator('#view').innerText(), /Show all/);
  }
  assert.deepEqual(errors, []);
});

test('four tabs in order: My Duty, Schedule, Presider, Manage; no switch on the page', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam', { viewport: { width: 375, height: 812 } });
  const nav = page.locator('nav.tabs');
  assert.deepEqual(await nav.locator('[data-tab]').evaluateAll(items => items.map(item => item.dataset.tab)), ['my', 'schedule', 'songs', 'manage']);
  const shown = await nav.locator('[data-tab]:not([hidden])').evaluateAll(items => items.map(item => item.dataset.tab));
  assert.deepEqual(shown, ['my', 'schedule', 'songs', 'manage'], 'all four for a presiding administrator');
  assert.deepEqual(await nav.locator('[data-tab="my"] .tab-label').innerText(), 'My Duty');
  assert.equal(await nav.locator('[data-tab="my"]').getAttribute('aria-label'), 'My Duty');
  assert.equal(await nav.locator('[data-tab="schedule"]').getAttribute('aria-label'), 'Schedule');
  assert.equal(await page.locator('#view [data-act="schedule-scope"], #view .sch-switch').count(), 0, 'no My Duty / Department switch');
  // No pill: the open tab's icon turns ink (round 7).
  assert.equal(await nav.locator('.tab-pill').evaluate(el => getComputedStyle(el).display).catch(() => 'none'), 'none');
  for (const name of shown) {
    await tab(page, name);
    assert.equal(await nav.locator(`[data-tab="${name}"]`).evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)', name);
    assert.equal(await nav.locator(`[data-tab="${name}"]`).getAttribute('aria-current'), 'page');
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375, 'no sideways scroll');
  assert.deepEqual(errors, []);
});

test('My Duty and Schedule each draw their own page and title', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam');
  await tab(page, 'my');
  assert.equal(await page.title(), 'My Duty · LV Zion Worship Duty');
  assert.ok(await page.locator('#view .duty-item').count() > 0, 'duty cards');
  assert.equal(await page.locator('#view .sch-grid').count(), 0, 'no calendar');
  assert.equal(await page.locator('#view .schedule-calendar.is-mine').count(), 1);
  await tab(page, 'schedule');
  assert.equal(await page.title(), 'Schedule · LV Zion Worship Duty');
  assert.equal(await page.locator('#view .sch-grid').count(), 1, 'the calendar');
  assert.equal(await page.locator('#view .sch-daycard').count(), 1, 'the day card');
  assert.equal(await page.locator('#view .duty-item').count(), 0, 'no duty cards');
  assert.deepEqual(errors, []);
});

test('the month arrows change the month on My Duty and on the Schedule', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam', { viewport: { width: 375, height: 812 } });
  for (const name of ['my', 'schedule']) {
    await tab(page, name);
    const label = page.locator('#view .sch-period .mc-label');
    assert.equal(await label.innerText(), 'July 2026', name);
    assert.equal(await page.locator('#view .mc-dots, #view .mc-pager, #view .dp').count(), 0, 'no dots pager');
    const arrows = page.locator('#view .sch-period .mc-step');
    assert.equal(await arrows.count(), 2);
    for (const arrow of await arrows.all()) {
      const box = await arrow.boundingBox();
      assert.ok(box.width >= 36 && box.width <= 40 && Math.abs(box.width - box.height) < 1, 'round, 36 to 40px: ' + JSON.stringify(box));
      const look = await arrow.evaluate(el => { const css = getComputedStyle(el); return [css.borderTopWidth, css.borderRadius, css.backgroundColor]; });
      assert.equal(look[0], '1px', 'thin outline');
      assert.equal(look[2], 'rgba(0, 0, 0, 0)', 'no fill');
    }
    assert.equal(await page.locator('#view .mc-arrows').evaluate(el => [getComputedStyle(el).borderTopWidth, getComputedStyle(el).backgroundColor].join()), '0px,rgba(0, 0, 0, 0)', 'no box around them');
    await page.locator('#view .sch-period .mc-step[data-step="1"]').click();
    assert.equal(await label.innerText(), 'August 2026', name + ' next');
    await page.locator('#view .sch-period .mc-step[data-step="-1"]').click();
    await page.locator('#view .sch-period .mc-step[data-step="-1"]').click();
    assert.equal(await label.innerText(), 'June 2026', name + ' back');
    if (name === 'my') assert.equal(await page.locator('#view .sch-period .mc-sub').count(), 0, 'no count under the month');
    else assert.equal(await page.locator('#view .sch-cell[data-date="2026-06-01"]').count(), 1, 'June\'s days');
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375, 'no sideways scroll');
  assert.deepEqual(errors, []);
});

test('My Duty shows the member\'s duty cards, the same as My Duties', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam');
  await tab(page, 'my');
  assert.equal(await page.locator('nav.tabs [data-tab="my"]').getAttribute('aria-current'), 'page');
  const cards = page.locator('#view .duty-item:not(.is-past)');
  assert.ok(await cards.count() > 1);
  assert.equal(await page.locator('#view .duty-group:not(.duty-earlier) .duty-group-head').count(), 0, 'one timeline, no week labels');
  const first = cards.first();
  // A timeline, as in Manage: each day's date box on the left, its cards beside it.
  const day = page.locator('#view .duty-tl-day:not(.is-free):not(.is-past)').first();
  assert.match(await day.locator('.duty-tl-box').innerText(), /^\d+\s*[A-Z]{3}$/, 'a date box');
  assert.equal(await day.evaluate(el => el.classList.contains('is-soon')), true, 'this week\'s box filled');
  assert.ok(await day.locator('.duty-tl-box').getAttribute('data-pastel'), 'in its service\'s color');
  assert.equal(await first.locator('.duty-day').count(), 0, 'no date tile in the card');
  assert.ok((await first.locator('.duty-title').innerText()).length > 0, 'the duty, in bold');
  // One line: the duty, then its time after a dot in the service's color.
  assert.match(await first.locator('.duty-time').innerText(), /^\d{1,2}:\d{2} [AP]M/);
  // Each card says its own day above the duty: Saturday the 11th is four days on.
  assert.equal(await first.locator('.duty-day-label').innerText(), 'Sat, Jul 11');
  const head = await first.locator('.duty-item-head').boundingBox();
  assert.ok(head.height <= 56, 'slim, ' + head.height + 'px');
  const later = page.locator('#view .duty-tl-day:not(.is-soon):not(.is-free):not(.is-past) .duty-item').first();
  assert.equal(await later.count(), 1, 'plain box later');
  // The next duty is more than a day away, so it is closed and plain like the others.
  assert.equal(await first.evaluate(card => card.classList.contains('is-next') || card.classList.contains('is-open')), false, 'not highlighted until a day before');
  assert.equal(await page.locator('#view .duty-item.is-next').count(), 0, 'nothing highlighted');
  // Today's box says Today.
  assert.match(await page.locator('#view .duty-tl-box.is-today').innerText(), /^7\s*TODAY$/);
  // Only this month's duties, and every one is his.
  const keys = await cards.evaluateAll(items => items.map(item => item.querySelector('[data-act="duty-row"]').dataset.key));
  assert.ok(keys.every(key => key.startsWith('2026-07')), 'July only: ' + keys);
  // The arrow steps to every duty, then closes; once more opens his team,
  // his own row under his name.
  await first.locator('.duty-item-head').click();
  await first.locator('.duty-item-head[aria-expanded="true"]').waitFor();
  await first.locator('.duty-item-head').click();
  await page.locator('#view .duty-item.is-all').waitFor();
  await first.locator('.duty-item-head').click();
  await first.locator('.duty-item-head[aria-expanded="false"]').waitFor();
  await first.locator('.duty-item-head').click();
  const open = page.locator('#view .duty-item.is-open');
  await open.locator('.duty-team').waitFor();
  assert.equal(await open.locator('.duty-row.is-mine .person').first().innerText(), 'B. Adam');
  assert.equal(await open.locator('[data-act="duty-change-service"]').count(), 0, 'no + button');
  assert.equal(await page.locator('#view .duty-item-head[aria-expanded="true"]').evaluate(el => el === document.activeElement), true, 'focus stays on the card');
  // Past days stay on the timeline, small and quiet, above the days to come;
  // the duties served there are grey rows that open on tap.
  assert.equal(await page.locator('#view [data-act="duty-list"]').count(), 0, 'no Upcoming / Past switch');
  assert.equal(await page.locator('#view .duty-earlier').count(), 0, 'no separate Earlier list');
  const pastDay = page.locator('#view .duty-tl-day.is-past').first();
  assert.ok(await pastDay.count(), 'past days on the timeline');
  const box = await pastDay.locator('.duty-tl-box').boundingBox();
  assert.ok(box.width < 38, 'a smaller date box, ' + box.width + 'px');
  const past = page.locator('#view .duty-tl-day.is-past .duty-item.is-past').first();
  assert.equal(await past.locator('.duty-day').count(), 0, 'no date tile');
  await past.locator('.duty-item-head').click();
  await past.locator('.duty-item-body').waitFor();
  // The month changer pages My Duty too.
  await page.locator('#view .sch-period .mc-step[data-step="1"]').click();
  const august = await page.locator('#view .duty-item [data-act="duty-row"]').evaluateAll(items => items.map(item => item.dataset.key));
  assert.ok(august.length && august.every(key => key.startsWith('2026-08')), 'August: ' + august);
  assert.deepEqual(errors, []);
});

test('the Schedule shows the month calendar and the chosen day\'s card', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam');
  assert.equal(await page.locator('nav.tabs [data-tab="schedule"]').getAttribute('aria-current'), 'page');
  assert.deepEqual(await page.locator('#view .sch-weekdays span').allInnerTexts(), ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
  const cells = page.locator('#view .sch-grid > .sch-cell');
  assert.equal((await cells.count()) % 7, 0, 'whole weeks');
  assert.equal(await page.locator('#view .sch-cell.is-outside').first().innerText(), '28', 'June\'s last days, grey');
  assert.equal(await page.locator('#view .sch-cell[aria-pressed="true"]').getAttribute('data-date'), TODAY, 'the next service\'s day');
  const saturday = page.locator('#view .sch-cell[data-date="2026-07-11"]');
  // Compact: a short ink bar instead of a "You" badge, cells about 28px tall, dots to the right of the number and at least 40px wide, no sideways scroll.
  assert.equal(await saturday.locator('.sch-you').innerText(), '');
  await page.setViewportSize({ width: 375, height: 812 });
  const box = await saturday.boundingBox();
  assert.ok(box.height >= 26 && box.height <= 30, 'cell height ' + box.height);
  assert.ok(box.width >= 40, 'cell width ' + box.width);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'no sideways scroll');
  assert.equal(await saturday.locator('.sch-dots i').count(), 3, 'a dot per service');
  assert.match(await saturday.locator('.sr-only').textContent(), /^Saturday, July 11, .*you serve$/);
  // The day card: the date, then the next service and his departments' duties.
  const card = page.locator('#view .sch-daycard');
  assert.equal(await card.locator('.sch-daycard-title').innerText(), 'Tuesday, July 7');
  assert.equal(await card.locator('.sch-card[data-next]').getAttribute('data-service'), '2026-07-07_evening');
  const departments = await card.locator('.sch-dept-name').allInnerTexts();
  const own = await page.evaluate(() => import('/app/screens/schedule/index.js').then(module => module.departments()));
  assert.ok(departments.length && departments.every(name => own.includes(name)), 'his departments: ' + departments);
  // A day with three services: a tab each, the chosen one ink.
  await saturday.click();
  assert.equal(await page.locator('#view .sch-cell[data-date="2026-07-11"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await card.locator('.sch-daycard-title').innerText(), 'Saturday, July 11');
  const times = card.locator('.sch-time');
  assert.equal(await times.count(), 3);
  assert.match(await times.first().innerText(), /9:00 AM\s+Morning/);
  assert.equal(await times.first().locator('svg.ic-sun').count(), 1);
  assert.equal(await times.nth(2).locator('svg.ic-moon').count(), 1);
  await times.nth(1).click();
  assert.equal(await card.locator('.sch-time[aria-pressed="true"]').getAttribute('data-service'), '2026-07-11_afternoon');
  assert.equal(await card.locator('.sch-card').getAttribute('data-service'), '2026-07-11_afternoon');
  assert.equal(await card.locator('.sch-card-time').innerText(), '3:00 PM');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.service), '2026-07-11_afternoon', 'focus stays on the tab');
  // His row marked; the head opens the service page.
  const rows = await rowsOf(card);
  assert.ok(rows.some(([, name, mine]) => name === 'B. Adam' && mine), JSON.stringify(rows));
  await card.locator('.sch-card-head').click();
  await page.locator('#schedule-detail-title').waitFor();
  assert.equal(await viewButton(page).isHidden(), true, 'no View options on a service page');
  assert.deepEqual(errors, []);
});

test('View options switches Week and Month, and holds the departments checklist', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam');
  const button = viewButton(page);
  assert.equal(await button.isVisible(), true);
  assert.equal(await button.getAttribute('aria-label'), 'View options');
  assert.equal(await button.locator('svg.ic-sliders').count(), 1);
  const box = await button.boundingBox();
  assert.ok(Math.round(box.width) === 44 && Math.round(box.height) === 44, 'a 44px round glass button: ' + JSON.stringify(box));
  const order = await page.locator('.header-tools > :not([hidden])').evaluateAll(items => items.map(item => item.dataset.act));
  assert.deepEqual(order, ['schedule-filters', 'account'], 'before Tasks');
  await viewOptions(page);
  assert.equal(await button.getAttribute('aria-expanded'), 'true');
  const pop = page.locator('#schedule-view-options');
  assert.deepEqual(await pop.locator('[data-act="schedule-mode"]').allInnerTexts(), ['Week', 'Month']);
  assert.equal(await pop.locator('[data-act="schedule-mode"][data-mode="month"]').getAttribute('aria-pressed'), 'true');
  const popBox = await pop.boundingBox();
  assert.ok(popBox.y >= box.y + box.height - 1 && popBox.y < box.y + box.height + 24, 'under the button');
  // Week: the same layout, one week of the calendar.
  await pop.locator('[data-act="schedule-mode"][data-mode="week"]').click();
  assert.equal(await page.locator('#schedule-view-options [data-mode="week"]').getAttribute('aria-pressed'), 'true', 'open still');
  assert.equal(await page.locator('#view .sch-grid > .sch-cell').count(), 7);
  assert.equal(await page.locator('#view .sch-period .mc-label').innerText(), 'This week');
  assert.equal(await page.locator('#view .sch-daycard .sch-daycard-title').innerText(), 'Tuesday, July 7');
  assert.equal(await page.evaluate(() => localStorage.getItem('wds-schedule-view')), 'week', 'kept on this device');
  await page.keyboard.press('Escape');
  await pop.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => document.activeElement.dataset.act), 'schedule-filters', 'focus back on the button');
  await page.locator('#view .sch-period .mc-step[data-step="1"]').click();
  assert.equal(await page.locator('#view .sch-period .mc-label').innerText(), 'Next week');
  assert.deepEqual(await page.locator('#view .sch-cell').evaluateAll(cells => [cells[0].dataset.date, cells[6].dataset.date]), ['2026-07-12', '2026-07-18']);
  // Departments: a tap turns one on or off at once; outside closes.
  await viewOptions(page);
  const lobby = pop.locator('[data-department="Lobby"]');
  assert.equal(await lobby.getAttribute('aria-pressed'), 'false');
  await lobby.click();
  assert.equal(await pop.locator('[data-department="Lobby"]').getAttribute('aria-pressed'), 'true');
  await pop.locator('[data-set="all"]').click();
  assert.equal(await pop.locator('[data-act="schedule-department"][aria-pressed="false"]').count(), 0);
  await pop.locator('[data-set="mine"]').click();
  assert.equal(await pop.locator('[data-set="mine"]').getAttribute('aria-pressed'), 'true');
  await pop.locator('[data-act="schedule-mode"][data-mode="month"]').click();
  await page.mouse.click(30, 640);
  await pop.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => localStorage.getItem('wds-schedule-view')), 'month');
  // On My Duty there is no View options button (round 7).
  await tab(page, 'my');
  assert.equal(await button.isVisible(), false);
  // Not on the other tabs.
  await tab(page, 'manage');
  assert.equal(await button.isHidden(), true);
  assert.deepEqual(errors, []);
});

test('the member\'s own duties are marked on the day card, on the service page and in Manage', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam');
  await page.locator('#view .sch-cell[data-date="2026-07-11"]').click();
  // The day's song titles load once, then the card draws again.
  await page.waitForFunction(() => !!window.SONG_SEED);
  await page.waitForTimeout(200);
  const own = page.locator('#view .sch-daycard .sch-rows > .is-mine').first();
  assert.equal(await own.locator('dd').innerText(), 'B. Adam');
  const style = await own.evaluate(el => {
    const css = getComputedStyle(el);
    return { shadow: css.boxShadow, background: css.backgroundColor, weight: getComputedStyle(el.querySelector('dd b')).fontWeight };
  });
  assert.equal(style.shadow, 'none', 'no bar on the left (Anthony, 2026-12-12): a soft tint only');
  assert.notEqual(style.background, 'rgba(0, 0, 0, 0)', 'a tint');
  assert.ok(Number(style.weight) >= 700, 'bold');
  await page.locator('#view .sch-daycard .sch-card-head').click();
  const mine = page.locator('#view .sch-group-rows > li.is-mine').first();
  assert.equal(await mine.locator('.sch-person b').innerText(), 'B. Adam');
  assert.equal(await mine.evaluate(el => getComputedStyle(el).boxShadow), 'none');
  await tab(page, 'manage');
  const cells = page.locator('#view .plan-cell.is-mine');
  if (await cells.count()) assert.equal(await cells.first().locator('.plan-value b').innerText(), 'B. Adam', 'his name, in bold');
  assert.deepEqual(errors, []);
});

test('the highlight and the calendar read in dark mode', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam', { dark: true });
  await page.locator('#view .sch-cell[data-date="2026-07-11"]').click();
  await page.waitForFunction(() => !!window.SONG_SEED);
  await page.waitForTimeout(200);
  const colors = await page.locator('#view .sch-rows > .is-mine').first().evaluate(el => [getComputedStyle(el.querySelector('dd')).color, getComputedStyle(el).backgroundColor]);
  assert.notEqual(colors[0], colors[1]);
  assert.match(colors[0], /rgb\(24[0-9]|rgb\(2[3-5]\d/, 'light text on the dark tint: ' + colors);
  const chosen = await page.locator('#view .sch-cell.is-selected').evaluate(el => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor]);
  assert.notEqual(chosen[0], chosen[1]);
  assert.deepEqual(errors, []);
});

test('Availability pages with the same month changer', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam');
  await page.locator('[data-act="open-side-menu"]').click();
  await page.locator('[data-slot="menu"] [data-view="availability"]').click();
  const changer = page.locator('#view .avail-calendar .mc');
  await changer.waitFor();
  assert.equal(await changer.locator('.mc-label').innerText(), 'July 2026');
  assert.equal(await changer.locator('.mc-step[data-step="-1"]').isDisabled(), true, 'no going back before this month');
  await changer.locator('.mc-step[data-step="1"]').click();
  assert.equal(await page.locator('#view .avail-calendar .mc-label').innerText(), 'August 2026');
  assert.ok(await page.locator('#view .avail-day[data-date="2026-08-01"]').count() === 1, 'August\'s days');
  assert.equal(await page.locator('#view .avail-calendar .mc-dots').count(), 0, 'plain arrows, no dots');
  assert.deepEqual(errors, []);
});
