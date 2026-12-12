/* Undo instead of "Are you sure?", and the save marker: a duty given in the
   month plan saves at once with Undo in a toast; the marker says Saving…,
   Saved ✓, or Offline, will save when connected; a failed save rolls back
   and offers Retry. Run: node --test tests/browser/undo.test.mjs
   SHOTS=<folder> also saves phone screenshots there. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { startServer, launch, openPage, unlock, signIn, tab, section, DESKTOP, PHONE } from './harness.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser?.close(); server?.stop(); });

const SHOTS = process.env.SHOTS || '';
async function shot(page, name) {
  if (!SHOTS) return;
  await fs.mkdir(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name + '.png') });
}

async function as(member, options = {}) {
  const opened = await openPage(browser, server.url, options);
  await unlock(opened.page);
  await signIn(opened.page, member);
  return opened;
}

async function monthPlan(page) {
  await tab(page, 'manage');
  await section(page, 'manage-section', 'services');
  await page.locator('#view .plan-toolbar').waitFor();
}

const ID = '2026-07-11_morning';
const DUTY = 'Usher Back';
const holderIn = (page, id = ID, duty = DUTY) => page.evaluate(([id, duty]) => (window.__fake.get('schedule/' + id).assignments || {})[duty] || '', [id, duty]);
const select = page => page.locator(`#view select[data-change="plan-assign"][data-service="${ID}"][data-duty="${DUTY}"]`);
const marker = page => page.locator('.save-marker');
const toast = (page, text) => page.locator('#toasts .toast:not(.is-leaving)', { hasText: text });

/* A member the duty can go to: the first one listed who is not on it now. */
async function someoneElse(page) {
  return select(page).evaluate(element => [...element.options].map(option => option.value)
    .find(value => value.startsWith('member:') && value !== element.value));
}

test('a duty given in the month plan saves at once, and Undo puts the one before back', async () => {
  const { context, page, errors } = await as('S. Grace', { viewport: DESKTOP });
  await monthPlan(page);
  const first = await holderIn(page);
  const uid = await someoneElse(page);
  const name = uid.replace('member:', '');
  let asked = '';
  page.on('dialog', dialog => { asked = dialog.message(); dialog.dismiss(); });
  await select(page).selectOption(uid);
  const undo = toast(page, 'Gave Usher Back to');
  await undo.waitFor();
  assert.match(await undo.locator('.toast-text').innerText(), new RegExp('^Gave Usher Back to '));
  await page.waitForFunction(([id, duty, name]) => window.__fake.get('schedule/' + id).assignments[duty] === name, [ID, DUTY, name]);
  await undo.getByRole('button', { name: 'Undo' }).click();
  await page.waitForFunction(([id, duty, first]) => (window.__fake.get('schedule/' + id).assignments[duty] || '') === first, [ID, DUTY, first]);
  await toast(page, 'Undone.').waitFor();
  await page.waitForFunction(([id, duty, first]) => {
    const element = document.querySelector(`#view select[data-change="plan-assign"][data-service="${id}"][data-duty="${duty}"]`);
    return element && element.selectedOptions[0] && (element.value === 'member:' + first || (!first && !element.value.startsWith('member:')));
  }, [ID, DUTY, first]);
  assert.equal(asked, '', 'no "Are you sure?" along the way');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Remove takes someone off a duty without asking, and Undo puts them back', async () => {
  const { context, page, errors } = await as('S. Grace', { viewport: PHONE });
  await monthPlan(page);
  const holder = await holderIn(page, ID, 'Usher Door');
  assert.ok(holder, 'the fixture has someone on Usher Door');
  let asked = '';
  page.on('dialog', dialog => { asked = dialog.message(); dialog.dismiss(); });
  await page.locator(`#view [data-act="plan-row"][data-key="${ID}|Usher Door"]`).first().click();
  const remove = page.locator(`#view [data-act="plan-clear"][data-service="${ID}"][data-duty="Usher Door"]`).first();
  await remove.click();
  await toast(page, 'off Usher Door').waitFor();
  await page.waitForFunction(([id]) => !window.__fake.get('schedule/' + id).assignments['Usher Door'], [ID]);
  await toast(page, 'off Usher Door').getByRole('button', { name: 'Undo' }).click();
  await page.waitForFunction(([id, holder]) => window.__fake.get('schedule/' + id).assignments['Usher Door'] === holder, [ID, holder]);
  assert.equal(asked, '');
  assert.deepEqual(errors, []);
  await context.close();
});

test('the save marker says Saving…, then Saved ✓, then goes; on a phone too', async () => {
  const { context, page, errors } = await as('S. Grace', { viewport: PHONE });
  await monthPlan(page);
  await page.evaluate(() => { window.__fakeDelay = { saveDepartmentAssignments: 1500 }; });
  const uid = await someoneElse(page);
  await select(page).selectOption(uid);
  await marker(page).filter({ hasText: 'Saving…' }).waitFor();
  assert.equal(await marker(page).getAttribute('data-state'), 'saving');
  await toast(page, 'Gave Usher Back to').waitFor();
  await shot(page, 'phone-saving-undo');
  await marker(page).filter({ hasText: 'Saved ✓' }).waitFor();
  await shot(page, 'phone-saved');
  await marker(page).waitFor({ state: 'hidden', timeout: 5000 });
  assert.deepEqual(errors, []);
  await context.close();
});

test('offline, a change waits and says so, then saves when the connection is back', async () => {
  const { context, page, errors } = await as('S. Grace', { viewport: PHONE });
  await monthPlan(page);
  const first = await holderIn(page);
  const uid = await someoneElse(page);
  await context.setOffline(true);
  await select(page).selectOption(uid);
  await marker(page).filter({ hasText: 'Offline, will save when connected' }).waitFor();
  await page.waitForTimeout(400);
  assert.equal(await holderIn(page), first, 'nothing is sent while offline');
  assert.equal(await select(page).inputValue(), uid, 'the screen shows the change already');
  await shot(page, 'phone-offline');
  await context.setOffline(false);
  await page.waitForFunction(([id, duty, name]) => window.__fake.get('schedule/' + id).assignments[duty] === name, [ID, DUTY, uid.replace('member:', '')]);
  await marker(page).filter({ hasText: 'Saved ✓' }).waitFor();
  assert.deepEqual(errors.filter(text => !/net::ERR_INTERNET_DISCONNECTED/.test(text)), []);
  await context.close();
});

test('a save that fails rolls back and offers Retry, which saves it', async () => {
  const { context, page, errors } = await as('S. Grace', { viewport: PHONE });
  await monthPlan(page);
  const first = await holderIn(page);
  const uid = await someoneElse(page);
  await page.evaluate(() => { window.__fakeFail = { saveDepartmentAssignments: 'unavailable' }; });
  await select(page).selectOption(uid);
  const failed = page.locator('#toasts .toast.is-error', { hasText: /Usher Back \(.*\) was not saved: / });
  await failed.waitFor();
  await marker(page).filter({ hasText: 'Not saved' }).waitFor();
  // Said once: the Retry toast, with no banner repeating it.
  assert.equal(await page.locator('#banners .banner, #toasts .toast', { hasText: 'was not saved' }).count(), 1, 'one announcement');
  // On a phone's Manage page the marker sits in the page's top bar, not over a card.
  assert.equal(await marker(page).evaluate(el => !!el.closest('.manage-bar, .header')), true, 'the marker is docked');
  assert.equal(await holderIn(page), first);
  await page.waitForFunction(([id, duty, uid]) => document.querySelector(`#view select[data-change="plan-assign"][data-service="${id}"][data-duty="${duty}"]`)?.value !== uid, [ID, DUTY, uid]);
  await shot(page, 'phone-failed-retry');
  await page.evaluate(() => { window.__fakeFail = {}; });
  await failed.getByRole('button', { name: 'Retry' }).click();
  await page.waitForFunction(([id, duty, name]) => window.__fake.get('schedule/' + id).assignments[duty] === name, [ID, DUTY, uid.replace('member:', '')]);
  await toast(page, 'Gave Usher Back to').waitFor();
  assert.deepEqual(errors.filter(text => !/unavailable/i.test(text)), []);
  await context.close();
});

test('an undo toast can be swiped away', async () => {
  const { context, page, errors } = await as('S. Grace', { viewport: PHONE, dark: true });
  await monthPlan(page);
  await select(page).selectOption(await someoneElse(page));
  const undo = toast(page, 'Gave Usher Back to');
  await undo.waitFor();
  await shot(page, 'phone-undo-dark');
  const box = await undo.boundingBox();
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + 30, y);
  await page.mouse.down();
  for (let step = 1; step <= 8; step += 1) await page.mouse.move(box.x + 30 + step * 25, y);
  await page.mouse.up();
  await page.locator('#toasts .toast', { hasText: 'Gave Usher Back to' }).waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
  await context.close();
});
