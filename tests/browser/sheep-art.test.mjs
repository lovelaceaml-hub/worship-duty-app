/* Little the sheep in empty states and loading (toasts carry the Lottie check).
   Run: node --test tests/browser/sheep-art.test.mjs
   WDS_SHEEP_SHOTS=<folder> also saves phone screenshots, light and dark. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { startServer, launch, openPage, unlock, signIn, tab, manageDepartment } from './harness.mjs';

const SHOTS = process.env.WDS_SHEEP_SHOTS || '';
let server, browser;
before(async () => { server = await startServer(); browser = await launch(); if (SHOTS) await fs.mkdir(SHOTS, { recursive: true }); });
after(async () => { await browser?.close(); server?.stop(); });

async function as(member, options = {}) {
  const opened = await openPage(browser, server.url, options);
  await unlock(opened.page);
  await signIn(opened.page, member);
  return opened;
}

async function shot(page, name, dark) {
  if (!SHOTS) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(SHOTS, name + (dark ? '-dark' : '-light') + '.png') });
}

/* The block shows its sheep at the given size and stays compact. */
async function checkSheep(block, pose, size) {
  const art = block.locator('.sheep-art svg');
  await art.waitFor();
  assert.equal(await block.locator('.sheep-art').getAttribute('data-sheep'), pose);
  const box = await art.boundingBox();
  assert.equal(Math.round(box.width), size);
  assert.equal(Math.round(box.height), size);
  const height = (await block.boundingBox()).height;
  assert.ok(height <= 212, 'the block is ' + height + 'px tall');
}

for (const dark of [false, true]) {
  const mode = dark ? 'dark' : 'light';

  test('a member with no duties sees a resting sheep (' + mode + ')', async () => {
    const { context, page, errors } = await as('S. Naomi', { dark, fixture: { emptySchedule: true } });
    await tab(page, 'my');
    const block = page.locator('#view .sheep-empty', { hasText: 'You have no upcoming duties.' });
    await checkSheep(block, 'resting', 64);
    assert.equal(await block.locator('.sheep-empty-title').textContent(), 'You have no upcoming duties.');
    assert.match(await block.locator('.sheep-empty-body').textContent(), /They show up here as soon as one is assigned to you\./);
    const colors = await block.evaluate(el => ({
      title: getComputedStyle(el.querySelector('.sheep-empty-title')).fontSize + ' ' + getComputedStyle(el.querySelector('.sheep-empty-title')).fontWeight,
      body: getComputedStyle(el.querySelector('.sheep-empty-body')).fontSize,
      wool: getComputedStyle(el.querySelector('.sheep-wool circle')).fill
    }));
    assert.equal(colors.title, '16px 600');
    assert.equal(colors.body, '14px');
    assert.equal(colors.wool, dark ? 'rgb(244, 244, 246)' : 'rgb(255, 255, 255)');
    await shot(page, 'empty-my-duties', dark);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('a month with nothing for the member on the Schedule shows a resting sheep (' + mode + ')', async () => {
    const { context, page, errors } = await as('S. Leah', { dark });
    const view = page.locator('#view');
    await view.locator('[data-act="schedule-scope"][data-scope="mine"]').click();
    for (let step = 0; step < 6 && !(await view.locator('.sheep-empty').count()); step++) await view.locator('[data-act="schedule-step"][data-step="-1"]').click();
    const block = view.locator('.sheep-empty', { hasText: 'No duties for you' });
    await checkSheep(block, 'resting', 64);
    await shot(page, 'empty-schedule', dark);
    assert.deepEqual(errors, []);
    await context.close();
  });

  test('a leader with no requests waiting sees a sleeping sheep (' + mode + ')', async () => {
    const { context, page, errors } = await as('E. Joseph', { dark });
    await tab(page, 'manage');
    await manageDepartment(page, 'Worship', 'requests');
    const block = page.locator('#view .sheep-empty', { hasText: 'No requests waiting' });
    await checkSheep(block, 'sleeping', 64);
    assert.equal(await block.locator('.sheep-z path').count(), 3);
    await shot(page, 'empty-requests', dark);
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('while the schedule loads, My Duties shows a looking sheep with dots', async () => {
  const { context, page, errors } = await openPage(browser, server.url, { fixture: { delays: { schedule: 600000, songStats: 40 } } });
  await unlock(page);
  await signIn(page, 'S. Naomi');
  await tab(page, 'my');
  const block = page.locator('#view .sheep-loading', { hasText: 'Loading the schedule…' });
  await checkSheep(block, 'looking', 40);
  assert.equal(await block.getAttribute('role'), 'status');
  assert.equal(await block.locator('.sheep-dots circle').count(), 3);
  assert.deepEqual(errors, []);
  await context.close();
});

test('the sheep moves, and holds still with a fade under reduced motion', async () => {
  const { context, page, errors } = await as('S. Naomi', { fixture: { emptySchedule: true } });
  await tab(page, 'my');
  const block = page.locator('#view .sheep-empty');
  await block.waitFor();
  const reduced = await block.evaluate(el => ({
    body: getComputedStyle(el.querySelector('.sheep-body')).animationName,
    svg: getComputedStyle(el.querySelector('.sheep-svg')).animationName
  }));
  assert.deepEqual(reduced, { body: 'none', svg: 'sheep-fade' });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const moving = await block.evaluate(el => getComputedStyle(el.querySelector('.sheep-body')).animationName);
  assert.equal(moving, 'sheep-breathe');
  assert.deepEqual(errors, []);
  await context.close();
});
