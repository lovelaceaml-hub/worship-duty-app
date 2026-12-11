import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn } from './harness.mjs';

/* The round Little Assistant button is the notification light: a red sheep
   when a duty needs a replacement, with the reason as its description, while
   its name stays "Ask Little". */
test('the assistant sheep turns red when a duty needs a replacement', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const id = '2026-07-18_morning';
  const { page, errors } = await openPage(browser, server.url, {
    fixture: { patch: { ['schedule/' + id]: {
      assignments: { 'Usher Door': 'S. Leah' },
      needsReplacement: { 'Usher Door': { memberName: 'S. Leah', at: 1 } }
    } } }
  });
  await unlock(page);
  await signIn(page, 'B. Adam');
  const sheep = page.getByRole('button', { name: 'Ask Little', exact: true });
  await sheep.waitFor({ state: 'visible' });
  await page.waitForFunction(() => document.querySelector('.assistant-launch')?.dataset.alert === 'x');
  const state = await sheep.evaluate(button => ({
    description: button.getAttribute('aria-description'),
    image: button.querySelector('img').getAttribute('src'),
    ring: getComputedStyle(button).getPropertyValue('--ring').trim()
  }));
  assert.equal(state.description, '1 duty needs a replacement');
  assert.match(state.image, /assets\/sheep\/x\.webp/);
  assert.equal(state.ring, '#e2413b');
  const loaded = await sheep.evaluate(button => new Promise(done => {
    const img = button.querySelector('img');
    if (img.complete) done(img.naturalWidth); else img.onload = () => done(img.naturalWidth);
  }));
  assert.equal(loaded, 192, 'the sheep image is served');
  assert.deepEqual(errors, []);
});

/* With something waiting, the first tap shows Little's card: every waiting
   item, most important first, each with a button to where it is handled.
   The chat's welcome shows the same list. A request of the member's own
   that a leader approved turns up green and clears on My Duties. */
const waitingFixture = { patch: {
  'schedule/2026-07-18_morning': { assignments: { 'Usher Door': 'S. Leah' }, needsReplacement: { 'Usher Door': { memberName: 'S. Leah', at: 1 } } },
  'requests/2026-07-25_morning_adam': { id: '2026-07-25_morning_adam', svcId: '2026-07-25_morning', name: 'B. Adam', memberId: 'B. Adam',
    requesterUid: 'member:B. Adam', date: '2026-07-25', service: 'Morning', duty: 'Usher Door', department: 'Usher Brothers', note: '', status: 'approved', createdAt: 1 }
} };

test('a coloured sheep shows Little’s card of everything waiting, by keyboard too', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url, { fixture: waitingFixture });
  await unlock(page);
  await signIn(page, 'B. Adam');
  const sheep = page.locator('.assistant-launch');
  await page.waitForFunction(() => document.querySelector('.assistant-launch')?.dataset.alert === 'x');
  await sheep.click();
  const card = page.getByRole('dialog', { name: 'Little', exact: true });
  await card.waitFor();
  assert.equal(await page.locator('#schedule-assistant-dialog').evaluate(dialog => dialog.open), false, 'the chat stays closed');
  assert.equal(await sheep.getAttribute('aria-expanded'), 'true');
  assert.equal(await card.locator('.little-head span').innerText(), '3 things for you');
  assert.deepEqual(await card.locator('.little-items li').evaluateAll(rows => rows.map(row => [row.dataset.alert, row.querySelector('.little-go').textContent])),
    [['x', 'Review'], ['warning', 'Review'], ['check', 'See duties']]);
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Review', 'focus moves to the first action');
  await page.keyboard.press('Escape');
  assert.equal(await card.isVisible(), false);
  assert.equal(await sheep.evaluate(button => button === document.activeElement), true, 'Escape returns focus to the sheep');
  assert.equal(await sheep.getAttribute('aria-expanded'), 'false');

  // Enter on the sheep opens the card again; "Ask Little" opens the chat with the same list.
  await page.keyboard.press('Enter');
  await card.waitFor();
  await card.getByRole('button', { name: 'Ask Little', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Little Assistant' });
  const noticed = dialog.locator('.assistant-noticed');
  await noticed.waitFor();
  assert.equal(await noticed.locator('li').count(), 3);
  assert.equal(await card.isVisible(), false);

  // An item goes to where it is handled: the approval to My Duties, which marks it seen.
  await noticed.getByRole('button', { name: 'See duties: Your change request was approved' }).click();
  await page.waitForFunction(() => document.documentElement.dataset.screen === 'my');
  assert.equal(await dialog.isVisible(), false);
  await sheep.click();
  assert.deepEqual(await card.locator('.little-items li').evaluateAll(rows => rows.map(row => row.dataset.alert)), ['x', 'warning'], 'green clears once seen');

  // A leader item goes to Manage home and stays until handled.
  await card.locator('.little-go').first().click();
  await page.waitForFunction(() => document.documentElement.dataset.screen === 'manage');
  assert.equal(await page.locator('.manage-page').getAttribute('data-page'), 'home');
  assert.equal(await sheep.getAttribute('data-alert'), 'x');
  assert.deepEqual(errors, []);
});

test('the white sheep opens the chat straight away, without a noticed card', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  // No services, so nothing is waiting.
  const { page, errors } = await openPage(browser, server.url, { fixture: { emptySchedule: true } });
  await unlock(page);
  await signIn(page, 'S. Naomi');
  const sheep = page.locator('.assistant-launch');
  await sheep.waitFor();
  assert.equal(await sheep.getAttribute('data-alert'), 'none');
  assert.equal(await sheep.getAttribute('aria-expanded'), null);
  await sheep.click();
  const dialog = page.getByRole('dialog', { name: 'Little Assistant' });
  await dialog.locator('.assistant-hello').waitFor();
  assert.equal(await page.locator('#little-card').count(), 0);
  assert.equal(await dialog.locator('.assistant-noticed').count(), 0);
  assert.deepEqual(errors, []);
});
