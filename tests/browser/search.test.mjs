/* One search for everything (app/ui/search.js): people, services, duties,
   songs, pages and the leaders' Actions, the keyboard, recent searches, and
   that a member sees only what they could already see. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn } from './harness.mjs';

const SATURDAY = '2026-07-11'; // the harness's today is Tuesday 2026-07-07

/* Search sits on the Tasks page (the header's checklist button). */
async function open(page) {
  const tasks = page.locator('.header [data-slot="header-tasks"]');
  if (await tasks.isVisible()) { await tasks.click(); await page.locator('#view .tasks-page').waitFor(); }
  await page.getByRole('button', { name: 'Search everything', exact: true }).click();
  const field = page.locator('#search-field');
  await field.waitFor({ state: 'visible' });
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'search-field', 'the field has focus');
  return field;
}

const groups = page => page.locator('.search-sheet .search-group-label').allTextContents();
const options = page => page.locator('.search-sheet [role="option"]');

async function session(t, member) {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url);
  await unlock(page);
  await signIn(page, member);
  return { page, errors };
}

test('a member finds people, services and duties, with the keyboard, and sees no leader actions or songs', async t => {
  const { page, errors } = await session(t, 'S. Naomi');
  const field = await open(page);

  await field.fill('leah');
  const person = options(page).first();
  await person.waitFor();
  assert.deepEqual(await groups(page), ['People']);
  assert.equal(await person.locator('.search-title b').textContent(), 'Leah', 'the matched text is bold');
  assert.match(await person.locator('.search-sub').textContent(), /^Next: /);
  // Not her leader: Enter shows what she serves instead of a member page.
  await field.press('Enter');
  await page.locator('.search-detail-head h2', { hasText: 'S. Leah' }).waitFor();
  assert.ok(await options(page).count() > 0);
  await field.press('Escape'); // back to the results, the sheet stays open
  await page.locator('.search-detail-head').waitFor({ state: 'hidden' });
  assert.ok(await page.locator('.search-sheet').evaluate(dialog => dialog.open));

  await field.fill('sat');
  await page.locator('.search-group-label', { hasText: 'Services' }).waitFor();
  const sat = await options(page).allTextContents();
  assert.ok(sat.some(text => /Sat, Jul 11 · Morning/.test(text)), sat.join(' | '));
  assert.equal(await options(page).first().locator('b').first().textContent(), 'Sat, Jul 11');

  await field.fill('usher door');
  await page.locator('.search-group-label', { hasText: 'Duties' }).waitFor();
  assert.match(await options(page).first().textContent(), /Usher Door/);

  // No Actions for a member, and no songs without the Presider tab.
  await field.fill('fill sat');
  await page.waitForTimeout(100);
  assert.ok(!(await groups(page)).includes('Actions'));
  await field.fill('311');
  await page.waitForTimeout(100);
  assert.ok(!(await groups(page)).includes('Songs'));

  // Arrow keys move through the results; Enter opens the chosen service.
  await field.fill('sat');
  await field.press('ArrowDown');
  await field.press('ArrowDown');
  const active = await field.getAttribute('aria-activedescendant');
  assert.equal(active, 'search-option-1');
  assert.equal(await page.locator('#search-option-1').getAttribute('aria-selected'), 'true');
  await field.press('ArrowUp');
  assert.equal(await field.getAttribute('aria-activedescendant'), 'search-option-0');
  await field.press('Enter');
  await page.locator('.search-sheet').waitFor({ state: 'hidden' });
  await page.waitForFunction(date => document.documentElement.dataset.screen === 'schedule' &&
    !!document.querySelector(`#view [data-act="schedule-day"][data-date="${date}"][aria-pressed="true"]`), SATURDAY);

  // The search is kept as a recent one.
  await open(page);
  await page.locator('.search-group-label', { hasText: 'Recent' }).waitFor();
  assert.deepEqual(await options(page).allTextContents().then(list => list.map(text => text.trim())), ['sat', 'leah']);
  assert.deepEqual(errors, []);
});

test('a leader opens a member page, fills a service and sees who is free', async t => {
  const { page, errors } = await session(t, 'E. Joseph');
  const field = await open(page);

  await field.fill('hannah');
  const person = options(page).first();
  await person.waitFor();
  assert.match(await person.locator('.search-sub').textContent(), /Worship · member page/);
  await person.click();
  await page.waitForFunction(() => document.documentElement.dataset.screen === 'manage');
  await page.locator('#view', { hasText: 'S. Hannah' }).waitFor();
  await page.waitForFunction(() => !!document.querySelector('#view [data-act="department-member-back"]'));

  // A member page has its own top bar on a phone; ⌘K / Ctrl+K opens the search from anywhere.
  await page.keyboard.press('Control+K');
  await field.waitFor({ state: 'visible' });
  await field.fill('who\'s free sat');
  await page.locator('.search-group-label', { hasText: 'Actions' }).waitFor();
  const free = options(page).filter({ hasText: 'Sat, Jul 11 · Morning' });
  await free.first().click();
  await page.locator('.search-detail-head h2', { hasText: 'Who\'s free' }).waitFor();
  await page.locator('.search-group-label', { hasText: 'Worship' }).waitFor();
  assert.ok(await options(page).count() > 0, 'members free that day are listed');
  assert.equal(await page.locator('.search-back svg.ic-chevron-left').isVisible(), true, 'Back shows its arrow');
  assert.equal(await page.locator('.search-option .search-sub', { hasText: /^Free$/ }).count(), 0, 'no "Free" repeated on every row');

  await field.fill('fill sat morning');
  const fill = options(page).filter({ hasText: 'Fill gaps' }).first();
  await fill.waitFor();
  assert.match(await fill.textContent(), /Sat, Jul 11 · Morning/);
  await field.press('Enter');
  await page.waitForFunction(() => document.documentElement.dataset.screen === 'manage');
  await page.waitForFunction(() => /Fill proposed|usual duties|No one is free/.test(document.body.textContent));
  assert.deepEqual(errors, []);
});

test('an administrator finds songs, pages and the new-service action', async t => {
  const { page, errors } = await session(t, 'B. Adam');
  const field = await open(page);

  await field.fill('new serv');
  const action = options(page).filter({ hasText: 'New service' }).first();
  await action.waitFor();
  await field.press('Enter');
  await page.waitForFunction(() => !!document.querySelector('#view form[data-act="service-add"]'));

  await open(page);
  await field.fill('311');
  await page.locator('.search-group-label', { hasText: 'Songs' }).waitFor();
  const song = options(page).first();
  assert.match(await song.textContent(), /311\s+I Repent of My Sin/);
  assert.equal(await song.locator('b').textContent(), '311');
  await field.fill('repent');
  await page.locator('.search-option', { hasText: 'I Repent of My Sin' }).first().click();
  await page.waitForFunction(() => document.documentElement.dataset.screen === 'songs');
  await page.waitForFunction(() => document.querySelector('#view [data-input="song-pick-search"]')?.value === '311');

  await open(page);
  await field.fill('help');
  const help = options(page).filter({ hasText: 'How the app works' });
  await help.waitFor();
  await help.click();
  await page.locator('#view .screen-title', { hasText: 'How the app works' }).waitFor();

  await open(page);
  await field.fill('avail');
  await page.locator('.search-group-label', { hasText: 'Pages' }).waitFor();
  await field.press('Enter');
  await page.waitForFunction(() => document.documentElement.dataset.screen === 'availability');
  assert.deepEqual(errors, []);
});
