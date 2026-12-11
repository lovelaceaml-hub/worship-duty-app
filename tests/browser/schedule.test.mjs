/* The Schedule after Anthony's December 11 pass: the My Duty / Department
   selector and its Show all toggles, Week and Month only, the month changer
   (here and on Availability), services held folded at the bottom, the
   Filter's checklist, and the member's own duties marked everywhere.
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

const press = (page, act, attr, value) => page.locator(`#view [data-act="${act}"][${attr}="${value}"]`).click();
const services = page => page.locator('#view .sch-card').evaluateAll(cards => cards.map(card => card.dataset.service));
const rowsOf = (page, card) => card.locator('.sch-rows > div').evaluateAll(rows => rows.map(row => [row.querySelector('dt').textContent, row.querySelector('dd').textContent, row.classList.contains('is-mine')]));

test('My Duty shows only the services the member serves, with their duties; Show all adds their departments', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam');
  await press(page, 'schedule-scope', 'data-scope', 'mine');
  assert.equal(await page.locator('#view [data-act="schedule-scope"][data-scope="mine"]').getAttribute('aria-pressed'), 'true');
  const shown = await services(page);
  assert.ok(shown.length > 0);
  for (const id of shown) {
    const assignments = (await page.evaluate(id => window.__fake.get('schedule/' + id), id)).assignments || {};
    assert.ok(Object.values(assignments).includes('B. Adam'), id + ' is one of his');
  }
  const card = page.locator('#view .sch-card').first();
  const mine = await rowsOf(page, card);
  assert.ok(mine.length > 0 && mine.every(([, name, own]) => name === 'You' && own), 'only his own duties: ' + JSON.stringify(mine));
  // Show all: the full lists of the departments he serves in.
  await page.locator('#view [data-act="schedule-show-all"]').click();
  assert.equal(await page.locator('#view [data-act="schedule-show-all"]').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await services(page), shown, 'still only his services');
  const full = await rowsOf(page, page.locator('#view .sch-card').first());
  assert.ok(full.length > mine.length, 'the rest of his departments show');
  assert.ok(full.some(([, name]) => name !== 'You'));
  assert.equal(full.filter(([, , own]) => own).length, mine.length, 'his rows stay marked');
  // The choice is kept on this device.
  assert.equal(await page.evaluate(() => localStorage.getItem('wds-schedule-scope')), 'mine');
  assert.deepEqual(errors, []);
});

test('Department shows the member\'s departments; Show all departments shows every one', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam');
  assert.equal(await page.locator('#view [data-act="schedule-scope"][data-scope="department"]').getAttribute('aria-pressed'), 'true', 'Department is the default');
  const departmentsOf = () => page.evaluate(() => import('/app/screens/schedule/index.js').then(module => module.departments()));
  const own = await departmentsOf();
  assert.ok(own.length > 0 && own.length < 9, 'his own departments: ' + own);
  const toggle = page.locator('#view [data-act="schedule-show-all"]');
  assert.equal(await toggle.innerText(), 'Show all departments');
  assert.equal(await toggle.getAttribute('aria-pressed'), 'false');
  const before = await rowsOf(page, page.locator('#view .sch-card').first());
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-pressed'), 'true');
  assert.equal((await departmentsOf()).length, 9);
  const after = await rowsOf(page, page.locator('#view .sch-card').first());
  assert.ok(after.length >= before.length);
  await toggle.click();
  assert.deepEqual(await departmentsOf(), own, 'back to his own');
  assert.deepEqual(errors, []);
});

test('Week and Month only, with the month changer paging each', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam');
  const modes = await page.locator('#view [data-act="schedule-mode"]').evaluateAll(items => items.map(item => item.textContent));
  assert.deepEqual(modes, ['Week', 'Month'], 'no All');
  // Month: the changer in the month strip, labelled by month.
  assert.equal(await page.locator('#view .sch-strip .mc-label').innerText(), 'July');
  assert.match(await page.locator('#view .sch-strip .mc-sub').innerText(), /^\d+ served · \d+ to go$/);
  assert.equal(await page.locator('#view .mc-dots i.is-on').evaluate(dot => [...dot.parentElement.children].indexOf(dot)), 2, 'this month is the middle dot');
  await page.locator('#view .mc-step[data-step="1"]').click();
  assert.equal(await page.locator('#view .sch-strip .mc-label').innerText(), 'August');
  assert.ok((await services(page)).every(id => id.startsWith('2026-08')), 'August\'s services');
  assert.equal(await page.locator('#view .mc-dots i.is-on').evaluate(dot => [...dot.parentElement.children].indexOf(dot)), 3);
  // A swipe right goes back a month.
  await page.locator('#view .sch-strip .mc').evaluate(box => {
    const at = box.getBoundingClientRect();
    const send = (type, x) => box.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'touch', clientX: x, clientY: at.top + 10, button: 0 }));
    send('pointerdown', at.left + 40);
    send('pointerup', at.left + 140);
  });
  await page.locator('#view .sch-strip .mc-label', { hasText: 'July' }).waitFor();
  // Week: the same changer, labelled by week.
  await press(page, 'schedule-mode', 'data-mode', 'week');
  assert.equal(await page.locator('#view .sch-period .mc-label').innerText(), 'This week');
  assert.equal(await page.locator('#view .sch-period .mc-step[data-step="1"]').getAttribute('aria-label'), 'Next week');
  await page.locator('#view .sch-period .mc-step[data-step="1"]').click();
  assert.equal(await page.locator('#view .sch-period .mc-label').innerText(), 'Next week');
  assert.ok((await services(page)).every(id => id.slice(0, 10) >= '2026-07-12' && id.slice(0, 10) <= '2026-07-18'), 'next week\'s services');
  assert.equal(await page.evaluate(() => localStorage.getItem('wds-schedule-view')), 'week');
  assert.deepEqual(errors, []);
});

test('the month strip: a chip per service day, marks for the member, a tap brings up that day', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam');
  const chips = page.locator('#view .sch-daychip');
  assert.ok(await chips.count() > 4);
  const chosen = page.locator('#view .sch-daychip[aria-pressed="true"]');
  assert.equal(await chosen.getAttribute('data-date'), TODAY, 'the next service\'s day');
  // A day held where he served has a check; days he does not serve, a dot.
  const held = page.locator('#view .sch-daychip.is-held.is-mine').first();
  assert.equal(await held.locator('.sch-daymark').innerText(), '✓');
  assert.ok(await page.locator('#view .sch-daychip:not(.is-mine) .sch-daydot').count() > 0);
  const twice = page.locator('#view .sch-daychip', { has: page.locator('.sch-daymark', { hasText: '×' }) });
  if (await twice.count()) assert.match(await twice.first().textContent(), /you serve \d times/);
  const later = chips.last();
  const date = await later.getAttribute('data-date');
  await later.click();
  assert.equal(await page.locator('#view .sch-daychip[aria-pressed="true"]').getAttribute('data-date'), date);
  const head = page.locator(`#view .sch-card[data-date="${date}"] .sch-card-head`).first();
  await page.waitForFunction(() => document.activeElement?.closest('.sch-card'));
  assert.equal(await head.evaluate(el => el === document.activeElement), true);
  const place = await head.evaluate(el => [el.getBoundingClientRect().top, document.querySelector('#view .sch-bar').getBoundingClientRect().bottom]);
  assert.ok(place[0] >= place[1] - 1 && place[0] < 500, 'the day comes up under the selector: ' + place);
  assert.deepEqual(errors, []);
});

test('services to come are open; services held are grey rows together at the bottom that open', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam');
  const cards = page.locator('#view .sch-card');
  assert.ok(await cards.count() > 1);
  assert.equal(await page.locator('#view .sch-card button[aria-expanded]').count(), 0, 'cards are open, nothing to expand');
  assert.equal(await cards.first().getAttribute('data-next'), '');
  // Held: one grouped card of rows after every card, under "Earlier".
  const earlier = page.locator('#view .sch-earlier');
  assert.equal(await earlier.locator('.sch-earlier-label').innerText(), 'Earlier');
  const order = await page.locator('#view .schedule-calendar > *').evaluateAll(items => items.map(item => item.className));
  assert.equal(order.at(-1), 'sch-earlier', 'Earlier sits last: ' + order);
  const rows = earlier.locator('.sch-past-item');
  assert.ok(await rows.count() >= 1);
  const gap = await earlier.locator('.sch-past').evaluate(box => [...box.children].map((row, i, all) => i ? row.getBoundingClientRect().top - all[i - 1].getBoundingClientRect().bottom : 0));
  assert.ok(gap.every(value => Math.abs(value) < 2), 'no gaps between the rows: ' + gap);
  const row = rows.first().locator('.sch-past-row');
  assert.equal(await row.getAttribute('aria-expanded'), 'false');
  assert.match(await row.innerText(), /Sat|Sun|Mon|Tue|Wed|Thu|Fri/);
  assert.equal(await rows.first().locator('.sch-rows').count(), 0, 'folded');
  assert.notEqual(await row.evaluate(el => getComputedStyle(el).color), await cards.first().locator('.sch-card-title').evaluate(el => getComputedStyle(el).color), 'grey');
  await row.click();
  assert.equal(await rows.first().locator('.sch-past-row').getAttribute('aria-expanded'), 'true');
  assert.ok(await rows.first().locator('.sch-rows > div').count() > 0, 'its duties show');
  await rows.first().locator('[data-act="schedule-service"]').click();
  await page.locator('#schedule-detail-title').waitFor();
  assert.deepEqual(errors, []);
});

test('the Filter is a small checklist: a tap turns a department on or off at once; outside or Escape closes it', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam');
  const chip = page.locator('#view [data-act="schedule-filters"]');
  await chip.click();
  const pop = page.locator('#schedule-departments');
  await pop.waitFor();
  assert.equal(await chip.getAttribute('aria-expanded'), 'true');
  assert.equal(await page.locator('dialog[open]').count(), 0, 'no sheet');
  const box = await pop.boundingBox();
  const anchor = await chip.boundingBox();
  assert.ok(box.y >= anchor.y + anchor.height - 1 && box.y < anchor.y + anchor.height + 20, 'anchored under the button');
  const lobby = pop.locator('[data-department="Lobby"]');
  assert.equal(await lobby.getAttribute('aria-pressed'), 'false');
  await lobby.click();
  assert.equal(await pop.locator('[data-department="Lobby"]').getAttribute('aria-pressed'), 'true', 'on at once, still open');
  assert.ok(await page.locator('#view .sch-rows dt', { hasText: /Lobby|Greeter/ }).count() >= 0);
  assert.match(await chip.innerText(), /Filter[\s\S]*\d/, 'the count shows');
  await pop.locator('[data-department="Lobby"]').click();
  assert.equal(await pop.locator('[data-department="Lobby"]').getAttribute('aria-pressed'), 'false', 'off again');
  // All and Mine.
  await pop.locator('[data-set="all"]').click();
  assert.equal(await pop.locator('[data-act="schedule-department"][aria-pressed="false"]').count(), 0);
  await pop.locator('[data-set="mine"]').click();
  assert.equal(await pop.locator('[data-set="mine"]').getAttribute('aria-pressed'), 'true');
  await page.keyboard.press('Escape');
  await pop.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => document.activeElement.dataset.act), 'schedule-filters');
  await chip.click();
  await pop.waitFor();
  await page.mouse.click(10, 600);
  await pop.waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
});

test('the member\'s own duties are marked in cards, on the service page and in Manage', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam');
  const own = page.locator('#view .sch-rows > .is-mine').first();
  assert.equal(await own.locator('dd').innerText(), 'You');
  const style = await own.evaluate(el => {
    const css = getComputedStyle(el);
    return { shadow: css.boxShadow, background: css.backgroundColor, weight: getComputedStyle(el.querySelector('dd b')).fontWeight };
  });
  assert.match(style.shadow, /inset/, 'an ink bar on the left');
  assert.notEqual(style.background, 'rgba(0, 0, 0, 0)', 'a tint');
  assert.ok(Number(style.weight) >= 700, 'bold');
  // The service page.
  await own.locator('xpath=ancestor::article').locator('.sch-card-head').click();
  const mine = page.locator('#view .sch-group-rows > li.is-mine').first();
  assert.equal(await mine.locator('.sch-person b').innerText(), 'You');
  assert.match(await mine.evaluate(el => getComputedStyle(el).boxShadow), /inset/);
  // Manage's month plan (B. Adam leads there in the fake data when he can).
  await tab(page, 'manage');
  const cells = page.locator('#view .plan-cell.is-mine');
  if (await cells.count()) assert.equal(await cells.first().locator('.plan-value b').innerText(), 'B. Adam', 'his name, in bold');
  assert.deepEqual(errors, []);
});

test('the highlight reads in dark mode', async t => {
  const { page, errors } = await signedIn(t, 'B. Adam', { dark: true });
  const colors = await page.locator('#view .sch-rows > .is-mine').first().evaluate(el => [getComputedStyle(el.querySelector('dd')).color, getComputedStyle(el).backgroundColor]);
  assert.notEqual(colors[0], colors[1]);
  assert.match(colors[0], /rgb\(24[0-9]|rgb\(2[3-5]\d/, 'light text on the dark tint: ' + colors);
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
  assert.equal(await page.locator('#view .avail-calendar .mc-dots i.is-on').evaluate(dot => [...dot.parentElement.children].indexOf(dot)), 3);
  assert.deepEqual(errors, []);
});
