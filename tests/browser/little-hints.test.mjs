/* Little's inline hints in a browser, on the fake data: the Manage empty-duty
   hint gives the duty to Fill's pick through the usual save, a dismissed hint
   stays away, and phone screenshots of each place a hint shows.
   Run: node --test tests/browser/little-hints.test.mjs */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer, launch, openPage, unlock, signIn, tab, section } from './harness.mjs';

const SHOTS = process.env.LITTLE_HINT_SHOTS || '';
let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser?.close(); server?.stop(); });

async function as(member, options = {}) {
  const opened = await openPage(browser, server.url, options);
  await unlock(opened.page);
  await signIn(opened.page, member);
  return opened;
}
const shoot = async (page, name) => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: SHOTS + '/' + name + '.png', fullPage: false });
};

/* Two Saturday mornings with Usher Door empty (the fake mornings usually have it). */
const doorEmpty = {
  'schedule/2026-07-18_morning': { assignments: { 'Usher Front': 'S. Esther' } },
  'schedule/2026-07-25_morning': { assignments: { 'Usher Front': 'S. Leah' } }
};

test('Manage: the empty-duty hint gives the duty to Fill\'s pick, and a dismissed hint stays away', async () => {
  const { context, page, errors } = await as('S. Grace', { fixture: { patch: doorEmpty } });
  await tab(page, 'manage');
  await section(page, 'manage-section', 'services');
  const hint = page.locator('#view .little-hint[data-hint^="empty|2026-07-18_morning|Usher Door|"]');
  await hint.waitFor();
  const text = await hint.locator('.little-hint-text').innerText();
  assert.match(text, /^S\. \w+ is free (and usually takes|for) Usher Door\. Give it to them\?$/);
  const name = text.split(' is free')[0];
  assert.equal(await hint.locator('.little-hint-sheep').getAttribute('src'), 'assets/sheep/check.webp?v=DEV');
  await page.locator('#view .plan-day', { has: page.locator('.little-hint[data-hint^="empty|2026-07-18_morning|"]') }).scrollIntoViewIfNeeded();
  await shoot(page, 'manage-empty-duty');

  // Dismiss the other morning's hint: it is remembered on this device.
  const other = page.locator('#view .little-hint[data-hint^="empty|2026-07-25_morning|Usher Door|"]');
  if (await other.count()) {
    const id = await other.getAttribute('data-hint');
    await other.locator('[data-act="little-hint-dismiss"]').click();
    await other.waitFor({ state: 'detached' });
    assert.ok((await page.evaluate(() => JSON.parse(localStorage.getItem('wds-little-hints-dismissed')))).includes(id));
    await tab(page, 'my');
    await tab(page, 'manage');
    await page.locator('#view .plan-toolbar').waitFor();
    assert.equal(await page.locator(`#view .little-hint[data-hint="${id}"]`).count(), 0, 'a dismissed hint does not come back');
  }

  // Give it: the usual save puts them on the duty.
  await hint.locator('[data-act="little-hint-go"]').click();
  await page.waitForFunction(async who => {
    const doc = window.__fake.get('schedule/2026-07-18_morning');
    return doc && doc.assignments && doc.assignments['Usher Door'] === who;
  }, name);
  await page.locator('#view .plan-row[data-key="2026-07-18_morning|Usher Door"] .plan-value', { hasText: name }).waitFor();
  assert.equal(await page.locator('#view .little-hint[data-hint^="empty|2026-07-18_morning|Usher Door|"]').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('My Duty has no hint above its cards, Presider none, and the availability hint under the list (phone screenshots)', async () => {
  // B. Adam serves three times on the next Saturday: that shows on the cards, not as a hint.
  const duties = await as('B. Adam', { now: '2026-07-09T10:00:00-07:00', fixture: { patch: { 'setlists/2026-07-11_morning': { songs: [] } } } });
  await tab(duties.page, 'my');
  await duties.page.locator('#view .duty-item').first().waitFor();
  assert.equal(await duties.page.locator('#view .little-hint[data-hint^="twice|"]').count(), 0);

  // Presider has no hint: its guided home already says no songs are picked.
  await tab(duties.page, 'songs');
  await duties.page.locator('#song-root').waitFor();
  await duties.page.waitForTimeout(300);
  assert.equal(await duties.page.locator('#view .little-hint').count(), 0);
  assert.deepEqual(duties.errors, []);
  await duties.context.close();

  // The last days of a month: next month's availability.
  const late = await as('S. Naomi', { now: '2026-07-25T10:00:00-07:00' });
  await tab(late.page, 'my');
  const mark = late.page.locator('#view .little-hint[data-hint="availability|S. Naomi|2026-08"]');
  await mark.waitFor();
  const order = await late.page.locator('#view .schedule-calendar.is-mine').evaluate(root => [...root.children].map(el => el.className));
  assert.ok(order.indexOf('little-hints') > order.indexOf('duty-lists'), 'under the list: ' + order.join(' | '));
  await mark.scrollIntoViewIfNeeded();
  await shoot(late.page, 'my-duties-availability');
  await mark.locator('[data-act="account"]').click();
  await late.page.locator('#view .availability').waitFor();
  await late.context.close();

  const dark = await as('S. Grace', { dark: true, fixture: { patch: doorEmpty } });
  await tab(dark.page, 'manage');
  await section(dark.page, 'manage-section', 'services');
  const row = dark.page.locator('#view .little-hint').first();
  await row.waitFor();
  await row.scrollIntoViewIfNeeded();
  await shoot(dark.page, 'manage-dark');
  await dark.context.close();
});
