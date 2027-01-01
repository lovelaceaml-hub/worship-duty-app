import { webkit, devices } from 'playwright';
const browser = await webkit.launch();
const phones = { 'iphone-15': devices['iPhone 15 Pro'], 'duo-closed': { ...devices['iPhone 15 Pro'], viewport: { width: 466, height: 678 } }, 'duo-open': { ...devices['iPhone 15 Pro'], viewport: { width: 669, height: 951 } } };
for (const [name, phone] of Object.entries(phones)) for (const auto of ['leader', 'member']) {
  const context = await browser.newContext({ ...phone, serviceWorkers: 'block' });
  const page = await context.newPage();
  page.on('pageerror', error => console.log('PAGE ERROR ' + error));
  await page.goto('http://localhost:5199/?today=2026-07-07&tab=schedule&auto=' + auto);
  await page.waitForFunction(() => document.title === 'DONE', null, { timeout: 90000 }).catch(e => console.log(name, String(e)));
  await context.close();
}
await browser.close();
