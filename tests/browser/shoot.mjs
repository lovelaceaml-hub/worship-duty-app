/* Screenshots of common screens and dialogs, on a phone and a desktop, with the fake
   data. For checking how the app looks.
     node tests/browser/shoot.mjs --out /tmp/shots [--dark] [--only schedule] [--viewport phone|desktop]
   Files are named <viewport>-<screen>.png. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { startServer, launch, openPage, unlock, signIn, openDuty, tab, section, manageDepartment, PHONE, DESKTOP } from './harness.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => { const at = args.indexOf(name); return at === -1 ? fallback : args[at + 1]; };
const out = path.resolve(option('--out', 'screenshots'));
const only = option('--only', '');
const dark = args.includes('--dark');
const size = option('--viewport', '');
const sizes = [['phone', PHONE], ['desktop', DESKTOP]];
if (size !== '' && !sizes.some(([name]) => name === size)) throw new Error('Choose --viewport phone or desktop.');
await fs.mkdir(out, { recursive: true });

const server = await startServer(option('--root', '.'));
let browser;
let saved = 0;
const problems = [];

async function shoot(page, name, { fullPage = true } = {}) {
  if (only && !name.includes(only)) return;
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(out, name + '.png'), fullPage });
  saved++;
}

async function capture(label, viewport) {
  const { context, page, errors } = await openPage(browser, server.url, { viewport, dark });
  page.setDefaultTimeout(7000);
  await page.locator('#site-passcode').waitFor();
  await shoot(page, label + '-passcode');
  await unlock(page);
  await shoot(page, label + '-sign-in');
  await signIn(page, 'B. Adam');
  // The Schedule tab (Month, the default) and its day card, Week, View
  // options, then the My Duty tab with a card closed and open (View options is on the Schedule only).
  const schedule = async (act, attr, value) => { await page.locator(`[data-act="${act}"][${attr}="${value}"]`).click(); await page.waitForTimeout(350); };
  const viewOptions = async () => { await page.locator('.header [data-act="schedule-filters"]').click(); await page.locator('#schedule-view-options').waitFor(); };
  await page.evaluate(() => window.scrollTo(0, 0));
  await shoot(page, label + '-schedule');
  await shoot(page, label + '-schedule-month', { fullPage: false });
  await page.locator('#view .sch-daycard').scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -80));
  await shoot(page, label + '-schedule-day', { fullPage: false });
  await page.evaluate(() => window.scrollTo(0, 0));
  await viewOptions();
  await shoot(page, label + '-schedule-view-options', { fullPage: false });
  await schedule('schedule-mode', 'data-mode', 'week');
  await page.keyboard.press('Escape');
  await shoot(page, label + '-schedule-week');
  await viewOptions();
  await schedule('schedule-mode', 'data-mode', 'month');
  await page.keyboard.press('Escape');
  await tab(page, 'my');
  await shoot(page, label + '-my-duty-tab');
  await tab(page, 'schedule');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator('[data-act="open-side-menu"]').click();
  await page.waitForTimeout(500);
  await shoot(page, label + '-menu');
  await page.keyboard.press('Escape');
  await tab(page, 'my');
  await shoot(page, label + '-my-duties');
  await openDuty(page);
  await shoot(page, label + '-my-duties-open');
  await page.locator('#view [data-act="request-open"]').first().click();
  await page.locator('dialog.sheet [data-act="request-reason"]').first().click();
  await page.waitForTimeout(400);
  await shoot(page, label + '-my-duties-sheet');
  await page.locator('dialog.sheet [data-act="request-cancel"]').click();
  await page.waitForTimeout(500);
  if (await page.locator('#view .duty-item.is-past').count()) {
    await page.locator('#view .duty-item.is-past .duty-item-head').first().click();
    await page.locator('#view .duty-item.is-past').first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await shoot(page, label + '-my-duties-past', { fullPage: false });
    await page.evaluate(() => window.scrollTo(0, 0));
  }
  await page.locator('[data-act="open-side-menu"]').click();
  await page.locator('[data-slot="menu"] [data-view="availability"]').click();
  await page.waitForTimeout(400);
  await shoot(page, label + '-availability');
  await page.locator('[data-act="open-side-menu"]').click();
  await page.locator('[data-slot="menu"] [data-view="serving"]').click();
  await page.locator('#view .serving').waitFor();
  await shoot(page, label + '-serving');
  await page.locator('[data-act="open-side-menu"]').click();
  await page.locator('[data-slot="menu"] [data-view="settings"]').click();
  await shoot(page, label + '-settings');
  await page.locator('#view [data-act="account"][data-view="help"]').click();
  await page.waitForTimeout(600);
  await shoot(page, label + '-help');
  await page.locator('#view .help-next').click();
  await page.locator('#view .help-next').click();
  await page.waitForTimeout(600);
  await shoot(page, label + '-help-little');
  // Little's chat: anything waiting shows as Little's messages above the welcome.
  await page.locator('.assistant-launch').click();
  await page.locator('#schedule-assistant-dialog[open]').waitFor();
  await page.waitForTimeout(400);
  await shoot(page, label + '-little-chat', { fullPage: false });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await page.locator('[data-act="open-side-menu"]').click();
  await page.locator('[data-slot="view-as"]').click();
  await page.locator('#view .view-as-row[data-member="S. Grace"]').click();
  await page.waitForTimeout(500);
  await shoot(page, label + '-view-as', { fullPage: false });
  await page.locator('#view [data-act="view-as-start"]').click();
  await page.locator('#banners [data-act="view-as-stop"]').waitFor();
  await shoot(page, label + '-viewing', { fullPage: false });
  await page.locator('#banners [data-act="view-as-stop"]').click();
  await page.locator('.header [data-slot="header-tasks"]').click();
  await page.locator('#view .tasks-page').waitFor();
  await shoot(page, label + '-tasks');
  await page.locator('#view .tk-row [data-view="whats-new"]').click();
  await page.locator('#view .wn-page').waitFor();
  await shoot(page, label + '-whats-new');
  await tab(page, 'songs');
  await page.locator('#song-root .planner-sections').waitFor({ state: 'attached' });
  await shoot(page, label + '-presider-home');
  // Home's guided steps: Confirm, then Share (Confirm asks first while the Glory song is missing).
  await page.locator('#song-root [data-act="song-step"][data-step="confirm"]').click();
  await page.waitForTimeout(600);
  await shoot(page, label + '-presider-confirm');
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#song-root .guide [data-act="song-confirm"]').click();
  await page.locator('#song-root .guide-confirmed').waitFor();
  await page.waitForTimeout(600);
  await shoot(page, label + '-presider-share');
  for (const name of ['services', 'history']) {
    await section(page, 'song-section', name);
    await shoot(page, label + '-presider-' + name);
  }
  await tab(page, 'manage');
  for (const name of ['home', 'services', 'planning', 'requests', 'leaders', 'features', 'data', 'feedback']) {
    await section(page, 'manage-section', name);
    await shoot(page, label + '-manage-' + name);
  }
  await manageDepartment(page, 'Media', 'departments');
  await page.waitForTimeout(500);
  await shoot(page, label + '-manage-roster');
  await page.locator('[data-act="department-member"]').first().click();
  await shoot(page, label + '-manage-member');
  await section(page, 'manage-section', 'services');
  await page.locator('#view [data-act="plan-open"]').nth(1).click();
  await shoot(page, label + '-manage-service-open');
  if (errors.length) problems.push(label + ': ' + errors.join(' | '));
  await context.close();
}

try {
  browser = await launch();
  for (const [label, viewport] of sizes) {
    if (!size || size === label) await capture(label, viewport);
  }
} finally {
  try { await browser?.close(); } finally { server.stop(); }
}
if (!saved) throw new Error('No screenshot name matched ' + only);
console.log('Saved ' + saved + ' screenshots to ' + out);
if (problems.length) { console.error('Page errors:\n' + problems.join('\n')); process.exitCode = 1; }
