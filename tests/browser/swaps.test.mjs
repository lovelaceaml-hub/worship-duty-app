/* Swaps with a named teammate, end to end in a browser on the fake data: a
   member asks, the teammate accepts, the leader approves and the duty
   changes hands; and the ways a swap ends early (the teammate declines, the
   member cancels). Run: node --test tests/browser/swaps.test.mjs */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn, tab, openDuty, section } from './harness.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser?.close(); server?.stop(); });

async function as(member, options = {}) {
  const opened = await openPage(browser, server.url, options);
  await unlock(opened.page);
  await signIn(opened.page, member);
  return opened;
}

async function signOut(page) {
  await page.locator('.header [data-act="open-side-menu"]').click();
  await page.locator('[data-slot="menu"] [data-act="sign-out"]').click();
  await page.locator('#sign-in-member').waitFor();
}

const banner = (page, text) => page.locator('#banners .banner, #toasts .toast', { hasText: text }).first().waitFor();
const fakeDoc = (page, docPath) => page.evaluate(docPath => window.__fake.get(docPath), docPath);
const swaps = page => page.evaluate(() => window.__fake.paths('requests/').map(docPath => window.__fake.get(docPath)).filter(item => item.type === 'swap'));
const calls = (page, name) => page.evaluate(name => window.__fakeCalls.filter(call => call.name === name).map(call => call.payload), name);

/* The first Swap button in view on My Duties: the duty cards open on tap,
   so a card is opened until one shows. */
async function swapOpener(page) {
  await page.locator('#view .duty-item').first().waitFor();
  if (!(await page.locator('#view [data-act="swap-open"]:visible').count())) {
    const rows = page.locator('#view .duty-item:has(.duty-item-head[aria-expanded="false"])');
    for (let i = 0; i < await rows.count(); i++) {
      await rows.nth(i).locator('.duty-item-head').click();
      if (await page.locator('#view [data-act="swap-open"]:visible').count()) break;
    }
  }
  return page.locator('#view [data-act="swap-open"]:visible').first();
}

/* S. Leah opens the picker on her first duty that can be swapped, picks the
   first teammate offered and sends. Returns the stored swap. */
async function sendFirstSwap(page, { note = '' } = {}) {
  await tab(page, 'my');
  await (await swapOpener(page)).click();
  const sheet = page.locator('dialog.swap-sheet[open]');
  await sheet.waitFor();
  assert.equal(await sheet.locator('.swap-primary').isDisabled(), true, 'nothing chosen yet');
  const chip = sheet.locator('[data-act="swap-partner"]').first();
  await chip.waitFor();
  await chip.click();
  assert.equal(await sheet.locator('[data-act="swap-partner"]').first().getAttribute('aria-pressed'), 'true');
  // A teammate who serves in that service already can only trade: pick the first duty in return.
  if (!(await sheet.locator('[data-act="swap-back"][aria-pressed="true"]').count())) {
    await sheet.locator('[data-act="swap-back"]').first().click();
  }
  if (note) await sheet.locator('#swap-note').fill(note);
  await sheet.locator('.swap-primary').click();
  await banner(page, 'Swap sent to');
  await sheet.waitFor({ state: 'detached' }).catch(() => {});
  assert.equal(await page.locator('dialog.swap-sheet[open]').count(), 0, 'the sheet closes');
  const [swap] = await swaps(page);
  return swap;
}

test('a member asks a teammate to swap, the teammate accepts, the leader approves', async () => {
  const { context, page, errors } = await as('S. Leah');
  const swap = await sendFirstSwap(page, { note: 'A wedding that day.' });
  assert.deepEqual([swap.status, swap.name, swap.department, swap.note, swap.requesterUid], ['pending', 'S. Leah', 'Usher Sisters', 'A wedding that day.', 'member:S. Leah']);
  assert.notEqual(swap.partnerName, 'S. Leah');
  const [asked] = await calls(page, 'listSwapPartners');
  assert.deepEqual(asked, { serviceId: swap.svcId, duty: swap.duty });
  // Her own swap shows at the top, waiting for the teammate.
  await page.locator('.swap-sent .swap-row', { hasText: 'Waiting for' }).waitFor();

  await signOut(page);
  await signIn(page, swap.partnerName);
  await tab(page, 'my');
  const card = page.locator(`.swap-card[data-swap="${swap.id}"]`);
  await card.waitFor();
  assert.match(await card.innerText(), /S\. Leah asks you to/);
  assert.match(await card.innerText(), /A wedding that day\./);
  await card.locator('[data-act="swap-accept"]').click();
  await banner(page, 'Accepted.');
  await card.waitFor({ state: 'detached' });
  assert.equal((await fakeDoc(page, 'requests/' + swap.id)).status, 'accepted');

  await signOut(page);
  await signIn(page, 'S. Grace');
  await tab(page, 'manage');
  await section(page, 'manage-section', 'requests');
  const row = page.locator(`.swap-card[data-swap="${swap.id}"]`);
  await row.waitFor();
  assert.match(await row.innerText(), /Ready to approve/);
  // The accepted swap counts in Manage's attention.
  const counts = () => page.evaluate(async () => (await import('/app/services/attention.js')).attentionCounts());
  const before = await counts();
  assert.equal(before.swaps, 1, 'one swap ready to approve');
  await row.locator('[data-act="swap-approve"]').click();
  await banner(page, 'Swap approved.');
  await row.waitFor({ state: 'detached' });
  assert.equal((await counts()).swaps, 0);
  const stored = await fakeDoc(page, 'requests/' + swap.id);
  assert.equal(stored.status, 'approved');
  const service = await fakeDoc(page, 'schedule/' + swap.svcId);
  assert.equal(service.assignments[swap.duty], swap.partnerName, 'the teammate has the duty');
  if (swap.returnDuty) assert.equal((await fakeDoc(page, 'schedule/' + swap.returnSvcId)).assignments[swap.returnDuty], 'S. Leah', 'and S. Leah theirs');
  const [payload] = await calls(page, 'resolveDutyAttention');
  assert.deepEqual(payload, { departmentId: 'Usher Sisters', serviceId: swap.svcId, duty: swap.duty, requestId: swap.id, decision: 'approved' });
  assert.deepEqual(errors, []);
  await context.close();
});

test('the leader cannot approve before the teammate accepts; the teammate declines and the member keeps the duty', async () => {
  const { context, page, errors } = await as('S. Leah');
  const swap = await sendFirstSwap(page);

  await signOut(page);
  await signIn(page, 'S. Grace');
  await tab(page, 'manage');
  await section(page, 'manage-section', 'requests');
  const row = page.locator(`.swap-card[data-swap="${swap.id}"]`);
  await row.waitFor();
  assert.equal(await row.locator('[data-act="swap-approve"]').isDisabled(), true);
  assert.equal((await page.evaluate(async () => (await import('/app/services/attention.js')).attentionCounts())).swaps, 0, 'not the leader\'s to act on yet');
  assert.match(await row.innerText(), new RegExp('Waiting for ' + swap.partnerName.replace('.', '\\.')));

  await tab(page, 'schedule');
  await signOut(page);
  await signIn(page, swap.partnerName);
  await tab(page, 'my');
  page.once('dialog', dialog => dialog.accept());
  await page.locator(`.swap-card[data-swap="${swap.id}"] [data-act="swap-decline"]`).click();
  await banner(page, 'Declined.');
  assert.equal((await fakeDoc(page, 'requests/' + swap.id)).status, 'partner-declined');
  assert.equal((await fakeDoc(page, 'schedule/' + swap.svcId)).assignments[swap.duty], 'S. Leah');
  assert.deepEqual(errors, []);
  await context.close();
});

test('the member cancels a swap before it is approved; the sheet closes with Escape and keeps focus', async () => {
  const { context, page, errors } = await as('S. Leah');
  await tab(page, 'my');
  const opener = await swapOpener(page);
  await opener.click();
  await page.locator('dialog.swap-sheet[open] [data-act="swap-partner"]').first().waitFor();
  await page.keyboard.press('Escape');
  await page.locator('dialog.swap-sheet[open]').waitFor({ state: 'detached' }).catch(() => {});
  assert.equal(await page.locator('dialog.swap-sheet[open]').count(), 0);
  assert.equal(await opener.evaluate(button => button === document.activeElement), true, 'focus goes back to Swap');

  const swap = await sendFirstSwap(page);
  page.once('dialog', dialog => dialog.accept());
  await page.locator(`.swap-row[data-swap="${swap.id}"] [data-act="swap-cancel"]`).click();
  await banner(page, 'Swap cancelled.');
  assert.equal((await fakeDoc(page, 'requests/' + swap.id)).status, 'withdrawn');
  await page.locator(`.swap-row[data-swap="${swap.id}"]`).waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
  await context.close();
});

test('with Swaps off in Manage, Features, no Swap button shows', async () => {
  const { context, page, errors } = await as('S. Leah', { fixture: { patch: { 'app/settings': { features: { swaps: false } } } } });
  await tab(page, 'my');
  await openDuty(page);
  await page.locator('[data-act="request-open"]').first().waitFor();
  assert.equal(await page.locator('[data-act="swap-open"]').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});
