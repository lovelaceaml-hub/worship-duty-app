import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn, openAssistant } from './harness.mjs';

/* On a phone Little is a sheet, not the whole screen (Anthony, 2026-12-19):
   the page shows above it, and the close button, a tap on the page or a drag
   of the header down puts it away. Sized like the iPhone Duo's outer screen. */
const DUO = { width: 466, height: 678 };
const isOpen = page => page.evaluate(() => document.querySelector('#schedule-assistant-dialog').open);

test('on a phone Little is a sheet that a tap, a drag or the close button puts away', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url, { viewport: DUO, dark: true });
  await unlock(page);
  await signIn(page, 'B. Adam');
  const dialog = page.locator('#schedule-assistant-dialog');

  await openAssistant(page);
  await page.waitForTimeout(400);
  const box = await dialog.boundingBox();
  assert.ok(box.y >= 50, 'the page stays visible above the sheet');
  assert.equal(Math.round(box.y + box.height), DUO.height, 'the sheet sits on the bottom edge');
  const close = await dialog.getByRole('button', { name: 'Close assistant' }).boundingBox();
  assert.ok(close.x < DUO.width / 2, 'close sits on the left, clear of the Dynamic Island side');
  await page.screenshot({ path: process.env.LITTLE_SHOT || '/tmp/little-sheet.png' });

  // A tap on the dimmed page above closes it.
  await page.mouse.click(DUO.width / 2, 20);
  await page.waitForFunction(() => !document.querySelector('#schedule-assistant-dialog').open);

  // The close button closes it.
  await openAssistant(page);
  await dialog.getByRole('button', { name: 'Close assistant' }).click();
  assert.equal(await isOpen(page), false);

  // A short drag of the header springs back; a long one closes it.
  await openAssistant(page);
  await page.waitForTimeout(400);
  const drag = async distance => {
    const name = await dialog.locator('.assistant-scope').boundingBox();
    const x = name.x + name.width / 2, y = name.y + name.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let step = 1; step <= 10; step++) { await page.mouse.move(x, y + distance * step / 10); await page.waitForTimeout(30); }
    await page.mouse.up();
  };
  await drag(40);
  await page.waitForTimeout(350);
  assert.equal(await isOpen(page), true, 'a short drag keeps it open');
  assert.equal(await dialog.evaluate(el => el.style.translate), '');
  await drag(320);
  await page.waitForFunction(() => !document.querySelector('#schedule-assistant-dialog').open);
  assert.deepEqual(errors, []);
});
