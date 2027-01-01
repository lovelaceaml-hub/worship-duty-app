import fs from 'node:fs'; import { execSync } from 'node:child_process';
import { resolveFrom } from './helpers/playwright.mjs';
import { startServer, launch, openPage, unlock, signIn, tab, manageDepartment, TODAY } from './browser/harness.mjs';
const mode = process.argv[2], out = '/tmp/shots'; fs.mkdirSync(out, { recursive: true });
const s = await startServer(); let bad = 0;
async function walk(page, name) {
  page.setDefaultTimeout(30000); page.on('pageerror', e => { bad++; console.log('ERROR', String(e)); });
  const snap = async n => {
    await page.waitForTimeout(900); await page.screenshot({ path: `${out}/${name}-${n}.png` }).catch(e => console.log('shot', e.message.split('\n')[0]));
    const r = await page.evaluate(() => ({ strip: document.documentElement.hasAttribute('data-strip'), at: ['.menu-button', '.header-tasks', 'nav.tabs', '.assistant-launch'].map(x => { const b = document.querySelector(x)?.getBoundingClientRect(); return b && [b.x, b.y, b.width, b.height].map(Math.round).join(','); }), over: document.documentElement.scrollWidth - innerWidth, size: [innerWidth, innerHeight], odd: [...document.querySelectorAll('#view :is(button.primary,button.ghost,.duty-pill,.plan-chip,.plan-quick-name,.mc-step)')].filter(e => e.offsetWidth > 1).map(e => { const c = getComputedStyle(e), h = e.getBoundingClientRect().height; return [e.className, Math.round(h), Math.round(h - 2 * parseFloat(c.borderTopWidth))]; }).filter(x => x[1] !== 44 || x[2] !== 36) }));
    if (r.over > 0 || r.odd.length) bad++; console.log(name, n, JSON.stringify(r));
  };
  await unlock(page); await signIn(page, 'B. Adam');
  await tab(page, 'my'); await page.locator('#view .duty-item:not(.is-past) [data-act="duty-row"]').first().click({ position: { x: 12, y: 12 } }); await snap('my');
  await page.locator('#view [data-act="request-open"]').first().click(); await page.locator('dialog[open]').getByText('Send request').waitFor(); await snap('sheet');
  await page.locator('dialog[open]').getByText('Cancel').click(); await page.waitForTimeout(700);
  await tab(page, 'schedule'); await snap('schedule'); await page.evaluate(() => scrollTo(0, 9999)); await snap('scrolled'); await page.evaluate(() => scrollTo(0, 0)); await tab(page, 'songs'); await snap('songs'); await tab(page, 'manage'); await snap('manage');
  await manageDepartment(page, 'Lobby'); await page.locator('[data-act="plan-filters"]').click(); await page.evaluate(() => scrollTo(0, 0)); await snap('plan');
}
if (mode === 'android') {
  const { chromium } = resolveFrom('playwright').module; const port = new URL(s.url).port;
  const sh = c => execSync(c, { stdio: 'pipe', timeout: 60000 }).toString(), wait = ms => new Promise(r => setTimeout(r, ms));
  sh(`adb reverse tcp:${port} tcp:${port}`);
  sh('adb shell am set-debug-app --persistent com.android.chrome');
  sh(`adb shell "echo 'chrome --disable-fre --no-default-browser-check --no-first-run' > /data/local/tmp/chrome-command-line"`);
  sh(`adb shell "am force-stop com.android.chrome; am start -a android.intent.action.VIEW -p com.android.chrome -d 'about:blank'"`);
  await wait(20000); sh('adb forward tcp:9222 localabstract:chrome_devtools_remote');
  const b = await chromium.connectOverCDP('http://localhost:9222', { timeout: 60000 }); const context = b.contexts()[0]; const page = context.pages()[0] || await context.newPage();
  const device = { close: () => b.close() };
  await page.addInitScript(() => { try { localStorage.setItem('wds-welcome-seen', '{"*":1}'); } catch {} });
  await page.clock.setSystemTime(new Date('2026-07-07T10:00:00-07:00'));
  await page.goto(`http://localhost:${port}/?today=${TODAY}&tab=schedule`); await walk(page, 'android'); fs.writeFileSync(`${out}/android-screen.png`, execSync('adb exec-out screencap -p', { maxBuffer: 5e7 })); await device.close();
} else {
  const b = await launch();
  for (const [w, h, dark, strip] of [[466, 678, false, true], [466, 678, true, true], [466, 678], [669, 951], [390, 844]]) { const { page, context, errors } = await openPage(b, s.url, { viewport: { width: w, height: h }, dark });
    if (strip) { await page.route('**/app/ui/side-strip.js*', async route => { const r = await route.fetch(); await route.fulfill({ response: r, body: (await r.text()).replace('env(safe-area-inset-right,0px)', '84px') }); }); await page.reload(); }
    await walk(page, (strip ? 'strip' : '') + w + (dark ? 'dark' : '')); console.log(errors); await context.close(); }
  await b.close();
}
s.stop(); process.exit(bad ? 1 : 0);
