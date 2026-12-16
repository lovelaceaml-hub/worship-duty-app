/* The side menu's sections, the How the app works screen, and the help rows
   in Settings (design boards: Main side menu, HowItWorks, Settings).
   Run: node --test tests/browser/account-board.test.mjs */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn } from './harness.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser?.close(); server?.stop(); });

async function as(member, options = {}) {
  const opened = await openPage(browser, server.url, options);
  await unlock(opened.page);
  await signIn(opened.page, member);
  return opened;
}

const menu = page => page.locator('[data-slot="menu"]');
const labels = page => menu(page).locator('.side-label:visible').allInnerTexts();

test('a member\'s menu has You and Help, with their departments and role under the name', async () => {
  const { context, page, errors } = await as('S. Naomi');
  await page.locator('.header [data-act="open-side-menu"]').click();
  assert.deepEqual(await labels(page), ['You', 'Help']);
  assert.equal(await menu(page).locator('[data-slot="member-line"]').innerText(), 'Usher Sisters · Member');
  assert.deepEqual((await menu(page).locator('[role="menuitem"]:visible').allInnerTexts()).map(text => text.trim()),
    ['Your serving', 'My availability', 'Settings', 'Little Assistant', 'How the app works', 'Sign out']);
  await menu(page).locator('[data-act="ask-little"]').click();
  await page.locator('#schedule-assistant-dialog[open]').waitFor();
  assert.equal(await menu(page).isHidden(), true, 'the menu closes behind the assistant');
  assert.deepEqual(errors, []);
  await context.close();
});

test('a leader\'s menu lists the departments they lead, with what waits there, and a row opens its duties', async () => {
  const { context, page, errors } = await as('S. Grace');
  await page.locator('.header [data-act="open-side-menu"]').click();
  assert.deepEqual(await labels(page), ['You', 'Help', 'Manage']);
  const row = menu(page).locator('[data-act="menu-department"]');
  assert.deepEqual(await row.evaluateAll(rows => rows.map(item => item.dataset.department)), ['Usher Sisters']);
  const expected = await page.evaluate(async () => {
    const { attentionCounts } = await import('/app/services/attention.js');
    return attentionCounts().total;
  });
  const badge = row.locator('.side-badge');
  if (expected) assert.equal(await badge.innerText(), String(expected), 'one department: its count is the whole count');
  else assert.equal(await badge.count(), 0, 'no badge when nothing waits');
  await row.click();
  await page.locator('#view .manage-page[data-page="services"] .manage-page-title', { hasText: 'Usher Sisters' }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.screen), 'manage');
  assert.deepEqual(errors, []);
  await context.close();
});

test('How the app works pages through four cards, opens its questions, and is reached from Settings', async () => {
  const { context, page, errors } = await as('S. Leah');
  await page.locator('.header [data-act="open-side-menu"]').click();
  await page.locator('[data-slot="menu"] [data-view="settings"]').click();
  await page.locator('#view .settings-row', { hasText: 'Little Assistant' }).waitFor();
  assert.equal(await page.locator('.header [data-act="open-side-menu"]').isVisible(), true, 'the header keeps the menu button on Settings');
  await page.locator('#view [data-act="account"][data-view="help"]').click();
  await page.locator('#view .screen-title', { hasText: 'How the app works' }).waitFor();
  const current = () => page.locator('#view .help-slide:not([inert]) .help-title').innerText();
  assert.equal(await current(), 'See every service');
  assert.equal(await page.locator('#view .help-back').isDisabled(), true);
  await page.locator('#view .help-next').click();
  assert.equal(await current(), 'Your duties');
  assert.equal(await page.locator('#view .help-slide:not([inert]) .help-mini-pill').innerText(), "Can't make it");
  const steps = await page.locator('#view .help-howto').first().innerText();
  assert.match(steps, /Swipe left/i);
  assert.match(steps, /computer, open the duty card/i);
  assert.match(steps, /Send request/i);
  await page.locator('#view .help-dot').nth(2).click();
  const colors = page.locator('#view .help-colors');
  assert.equal(await colors.locator('li').count(), 6);
  assert.match(await colors.innerText(), /Green change approved/);
  await page.locator('#view .help-dot').nth(3).click();
  assert.equal(await current(), 'Songs for your service');
  assert.equal(await page.locator('#view .help-next').innerText(), 'Done');
  const text = await page.locator('#view .help').innerText();
  assert.doesNotMatch(text, /swap|reminder/i, 'nothing about swaps or reminder times');
  await page.locator('#view .help-faq').first().click();
  const answer = await page.locator('#view .help-answer').innerText();
  assert.match(answer, /Open My Duty.*Swipe left.*computer.*Can't make it.*Send request/is);
  await page.locator('#view .help-ask').click();
  await page.locator('#schedule-assistant-dialog[open]').waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});
