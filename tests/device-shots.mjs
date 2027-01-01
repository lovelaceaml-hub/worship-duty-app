import fs from 'node:fs'; import { execSync } from 'node:child_process';
import { resolveFrom } from './helpers/playwright.mjs';
import { startServer, launch, openPage, unlock, signIn, tab, manageDepartment, TODAY } from './browser/harness.mjs';
const mode = process.argv[2], out = '/tmp/shots'; fs.mkdirSync(out, { recursive: true });
const s = await startServer(); let bad = 0;
async function walk(page, name) {
  page.setDefaultTimeout(30000);
  const snap = async n => {
    await page.waitForTimeout(900); await page.screenshot({ path: `${out}/${name}-${n}.png` }).catch(e => console.log('shot', e.message.split('\n')[0]));
    const r = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, size: [innerWidth, innerHeight], odd: [...document.querySelectorAll('#view :is(button.primary,button.ghost,.duty-pill,.plan-chip,.plan-quick-name,.mc-step,.manage-back)')].filter(e => e.offsetWidth > 1).map(e => { const c = getComputedStyle(e), h = e.getBoundingClientRect().height; return [e.className, Math.round(h), Math.round(h - 2 * parseFloat(c.borderTopWidth))]; }).filter(x => x[1] !== 44 || x[2] !== 36) }));
    if (r.over > 0 || r.odd.length) bad++; console.log(name, n, JSON.stringify(r));
  };
  await unlock(page); await signIn(page, 'B. Adam');
  await tab(page, 'my'); await page.locator('#view .duty-item:not(.is-past) [data-act="duty-row"]').first().click({ position: { x: 12, y: 12 } }); await snap('my');
  await page.locator('#view [data-act="request-open"]').first().click(); await page.locator('dialog[open]').getByText('Send request').waitFor(); await snap('sheet');
  await page.locator('dialog[open]').getByText('Cancel').click(); await page.waitForTimeout(700);
  await tab(page, 'schedule'); await snap('schedule'); await tab(page, 'songs'); await snap('songs'); await tab(page, 'manage'); await snap('manage');
  await manageDepartment(page, 'Lobby'); await page.locator('[data-act="plan-filters"]').click(); await page.evaluate(() => scrollTo(0, 0)); await snap('plan');
}
if (mode === 'android') {
  const { _android } = resolveFrom('playwright').module; const port = new URL(s.url).port;
  execSync(`adb reverse tcp:${port} tcp:${port}`);
  const [device] = await _android.devices(); const context = await device.launchBrowser(); const page = await context.newPage();
  await page.addInitScript(() => { try { localStorage.setItem('wds-welcome-seen', '{"*":1}'); } catch {} });
  await page.goto(`http://localhost:${port}/?today=${TODAY}&tab=schedule`); await walk(page, 'android'); await context.close(); await device.close();
} else {
  const b = await launch();
  for (const [w, h, dark] of [[466, 678], [466, 678, true], [669, 951], [390, 844]]) { const { page, context, errors } = await openPage(b, s.url, { viewport: { width: w, height: h }, dark }); await walk(page, w + (dark ? 'dark' : '')); console.log(errors); await context.close(); }
  await b.close();
}
s.stop(); process.exit(bad ? 1 : 0);
