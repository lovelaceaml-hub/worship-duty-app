/* Shared by the accessibility test and its audit: opens each main screen on
   the fake data and runs axe-core on it. */
import { createRequire } from 'node:module';
import { openPage, unlock, signIn, tab, section } from './harness.mjs';

const require = createRequire(import.meta.url);
export const AXE = require.resolve('axe-core/axe.min.js');

export async function axe(page) {
  if (!(await page.evaluate(() => !!window.axe))) await page.addScriptTag({ path: AXE });
  // Colours are judged as they rest: a screen that is still fading in reads
  // lighter than it is. Endless animations (a spinner) are left running.
  await page.evaluate(async () => {
    const running = () => document.getAnimations().filter(animation => animation.playState === 'running' && animation.effect?.getTiming().iterations !== Infinity);
    const frame = () => new Promise(resolve => requestAnimationFrame(() => resolve()));
    await frame(); await frame();
    for (let round = 0; round < 10 && running().length; round++) {
      await Promise.all(running().map(animation => animation.finished.catch(() => {})));
      await frame();
    }
  });
  return page.evaluate(async () => {
    const result = await window.axe.run(document, { resultTypes: ['violations'] });
    return result.violations.map(v => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map(n => n.target.join(' ') + ' :: ' + (n.failureSummary || '').split('\n').slice(1, 3).join(' ')) }));
  });
}

async function account(page, view) {
  await page.locator('[data-act="open-side-menu"]').click();
  await page.locator(`nav.side-menu [data-view="${view}"]`).click();
  await page.waitForTimeout(300);
}

/* The Schedule's Department view in Week or Month (View options), left
   open when `open`. */
async function scheduleView(page, name, ready, open = false) {
  await tab(page, 'schedule');
  const department = page.locator('#view [data-act="schedule-scope"][data-scope="department"]');
  if (await department.getAttribute('aria-pressed') !== 'true') await department.click();
  await page.locator('.header [data-act="schedule-filters"]').click();
  await page.getByRole('group', { name: 'View' }).getByRole('button', { name }).click();
  if (!open) await page.keyboard.press('Escape');
  await page.locator(ready).first().waitFor();
  await page.waitForTimeout(300);
}

/* Each screen: a name and how to get there from a signed-in admin. */
export const SCREENS = [
  ['Schedule week', page => scheduleView(page, 'Week', '.sch-card')],
  ['Schedule month', page => scheduleView(page, 'Month', '.sch-daycard')],
  ['Schedule view options', page => scheduleView(page, 'Month', '#schedule-departments', true)],
  ['My Duties', async page => { await tab(page, 'my'); await page.locator('#view .schedule-calendar.is-mine').waitFor(); }],
  ['Presider', async page => { await tab(page, 'songs'); await page.locator('#song-root').waitFor({ state: 'attached' }); await page.waitForTimeout(300); }],
  ['Manage home', async page => { await tab(page, 'manage'); await section(page, 'manage-section', 'home'); }],
  ['Settings', page => account(page, 'settings')],
  ['Availability', page => account(page, 'availability')],
];

export async function signedIn(browser, url, options = {}) {
  const opened = await openPage(browser, url, options);
  await unlock(opened.page);
  await signIn(opened.page, 'B. Adam');
  return opened;
}
