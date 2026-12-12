/* Phone screenshots for the header, icons, spacing and scroll work:
   My Duties, Schedule and Manage at the top and after scrolling.
   node tests/browser/shoot-chrome.mjs <out-dir> [label] */
import { startServer, launch, openPage, unlock, signIn, tab, openAssistant } from './harness.mjs';

const out = process.argv[2] || '.';
const label = process.argv[3] || 'shot';
const server = await startServer('.');
const browser = await launch();
try {
  const { page, context } = await openPage(browser, server.url, { scheduleView: 'week' });
  if (process.env.MOTION) await page.emulateMedia({ reducedMotion: 'no-preference' });
  await unlock(page);
  await signIn(page, 'B. Adam');
  for (const name of ['my', 'schedule', 'manage']) {
    await tab(page, name);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${out}/${label}-${name}-top.png` });
    await page.evaluate(() => window.scrollTo(0, 600));
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${out}/${label}-${name}-scrolled.png` });
  }
  if (process.env.SHEETS) {
    await tab(page, 'schedule');
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator('#view [data-act="schedule-filters"]').click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${out}/${label}-sheet-filters.png` });
    await page.keyboard.press('Escape');
    await openAssistant(page);
    await page.locator('#schedule-assistant-dialog [data-act="assistant-activity"]').click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${out}/${label}-sheet-activity.png` });
    await page.keyboard.press('Escape');
  }
  await context.close();
} finally {
  await browser.close();
  server.stop();
}
