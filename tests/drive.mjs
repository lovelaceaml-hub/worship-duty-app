import playwright from 'playwright';
const [engine, device] = process.argv.slice(2);
const browser = await playwright[engine].launch();
for (const auto of ['1', 'refresh', 'schedule', 'choir']) {
  const context = await browser.newContext({ ...playwright.devices[device], serviceWorkers: 'block' });
  const page = await context.newPage();
  page.on('pageerror', error => console.log(String(error)));
  await page.goto('http://localhost:5199/?today=2026-07-07&tab=schedule&auto=' + auto);
  await page.waitForFunction(() => document.title === 'DONE', null, { timeout: 150000 });
  await context.close();
}
// The real menu, tapped, with the browser's own file chooser.
import fs from 'node:fs';
for (const option of ['Photos', 'Files']) {
  const context = await browser.newContext({ ...playwright.devices[device], serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.goto('http://localhost:5199/?today=2026-07-07&tab=schedule');
  await page.locator('#site-passcode').fill('2468'); await page.locator('form[data-act="site-unlock"] button').tap();
  await page.locator('#sign-in-member').selectOption('S. Grace'); await page.locator('#sign-in-pin').fill('1234');
  await page.locator('form[data-act="sign-in"] button').tap();
  await page.waitForTimeout(800); await page.locator('.assistant-launch').tap();
  await page.locator('#assistant-question').fill('Read this please');
  await page.locator('.assistant-add').tap();
  const chooser = page.waitForEvent('filechooser', { timeout: 8000 });
  await page.locator('.assistant-option', { hasText: option }).tap();
  await (await chooser).setFiles('tests/fake/files/large.jpg');
  await page.getByText(/Received image image\/jpeg/).waitFor({ timeout: 20000 });
  console.log('PASS tapped + then ' + option + ', real file chooser, large photo received (' + engine + ')');
  await context.close();
}
await browser.close();
