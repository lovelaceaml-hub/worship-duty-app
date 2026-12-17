import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn } from './harness.mjs';

async function settings(page) {
  await page.locator('.header [data-act="open-side-menu"]').click();
  await page.locator('[data-slot="menu"] [data-view="settings"]').click();
  await page.locator('[data-little-placement]').waitFor();
}
async function drag(page, x, y) {
  const rect = await page.locator('.assistant-launch').boundingBox();
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(100);
}
test('Little can be docked, moved out, hidden and restored with persistent settings', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, context, errors } = await openPage(browser, server.url);
  await unlock(page);
  await signIn(page, 'B. Adam');
  const little = page.locator('.assistant-launch');
  const bar = page.locator('nav.tabs');
  await little.waitFor();
  assert.ok((await little.boundingBox()).y + (await little.boundingBox()).height <= (await bar.boundingBox()).y);
  await drag(page, 360, 825);
  assert.equal(await page.evaluate(() => localStorage.getItem('wds-little-placement')), 'bar');
  assert.ok((await little.boundingBox()).y >= (await bar.boundingBox()).y);
  const rect = await little.boundingBox();
  const tabs = await page.locator('nav.tabs .tab:visible').evaluateAll(items => items.map(el => el.getBoundingClientRect().right));
  assert.ok(Math.max(...tabs) <= rect.x + 1, 'navigation fits beside Little');
  await drag(page, 35, 350);
  assert.equal(await page.evaluate(() => localStorage.getItem('wds-little-placement')), 'floating');
  const moved = await little.boundingBox();
  assert.ok(Math.abs(moved.y + moved.height / 2 - 350) < 3);
  await settings(page);
  const select = page.locator('[data-little-placement]');
  assert.equal(await select.inputValue(), 'floating');
  await select.selectOption('hidden');
  assert.equal(await little.isVisible(), false);
  await select.selectOption('bar');
  assert.equal(await little.isVisible(), true);
  await page.reload();
  await little.waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem('wds-little-placement')), 'bar');
  await little.dispatchEvent('pointerdown', { pointerId: 42, pointerType: 'touch', clientX: 360, clientY: 825 });
  await little.dispatchEvent('pointermove', { pointerId: 42, pointerType: 'touch', clientX: 30, clientY: 350 });
  await little.dispatchEvent('pointercancel', { pointerId: 42, pointerType: 'touch' });
  assert.equal(await page.evaluate(() => localStorage.getItem('wds-little-placement')), 'bar');
  assert.deepEqual(errors, []);
  await context.close();
});
