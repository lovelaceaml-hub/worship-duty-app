import playwright from 'playwright';
const [engine, device] = process.argv.slice(2);
const browser = await playwright[engine].launch();
for (const auto of ['1', 'refresh']) {
  const context = await browser.newContext({ ...playwright.devices[device], serviceWorkers: 'block' });
  const page = await context.newPage();
  page.on('pageerror', error => console.log(String(error)));
  await page.goto('http://localhost:5199/?today=2026-07-07&tab=schedule&auto=' + auto);
  await page.waitForFunction(() => document.title === 'DONE', null, { timeout: 150000 });
  await context.close();
}
await browser.close();
