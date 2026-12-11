/* Shared browser test setup: starts the fake-data server (scripts/serve.mjs
   --fake) on a free port and opens pages signed in as a made-up member.
   Nothing here reaches Firebase. */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '../helpers/playwright.mjs';

export const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const PASSCODE = '2468';
export const PIN = '1234';
/* A fixed Pacific date and time: Tuesday, before the Tuesday evening service. */
export const TODAY = '2026-07-07';
export const NOW = '2026-07-07T10:00:00-07:00';
export const PHONE = { width: 390, height: 850 };
export const DESKTOP = { width: 1280, height: 900 };

export async function startServer(root = '.', { draftOnly = false } = {}) {
  // The server takes its own free port (--port 0) and names it. Picking a
  // port here and handing it over let two test files that run at once end
  // up on the same port, so one test's page could reach the other's server
  // after that one stopped.
  const child = spawn(process.execPath, [path.join(repo, 'scripts/serve.mjs'), '--fake', ...(draftOnly ? ['--draft-only'] : []), '--port', '0', '--root', root], { stdio: ['ignore', 'pipe', 'inherit'] });
  const port = await new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', chunk => {
      out += chunk;
      const found = /Serving .* at http:\/\/[^:]+:(\d+)/.exec(out);
      if (found) resolve(Number(found[1]));
    });
    child.on('exit', code => reject(new Error('Server stopped: ' + code)));
  });
  return { url: 'http://localhost:' + port, stop: () => child.kill() };
}

/* WDS_CHROMIUM names a Chromium already on this computer, for when the one
   this Playwright version expects has not been downloaded. */
export async function launch() {
  return chromium.launch(process.env.WDS_CHROMIUM ? { executablePath: process.env.WDS_CHROMIUM } : {});
}

/* A page at `url` with the fake data and a fixed clock. `fixture` adds to
   the fake data (see tests/fake/fixture.js); `hash` is added to the address,
   as an invite link does. `scheduleView` is the Schedule's opening view
   ('month' or 'week'; most Schedule tests work on Month), as if the member
   had picked it before. Pages open on the Schedule, as a ?tab=
   link does, unless `landing` is true: then the app opens as it would
   without a link (app/services/landing.js). The first-run welcome is
   marked seen unless `welcome` is true. */
export async function openPage(browser, url, { viewport = PHONE, dark = false, query = '', now = NOW, hash = '', fixture = null, scheduleView = 'month', welcome = false, landing = false } = {}) {
  const context = await browser.newContext({ viewport, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', serviceWorkers: 'block', colorScheme: dark ? 'dark' : 'light' });
  await context.addInitScript(({ overrides, scheduleView, welcome }) => {
    if (overrides) window.__fixtureOverrides = overrides;
    try {
      for (const store of [localStorage, sessionStorage]) {
        if (scheduleView && store.getItem('wds-schedule-view') === null) store.setItem('wds-schedule-view', scheduleView);
        // The first-run welcome (app/ui/welcome.js) shows only when a test asks for it.
        if (!welcome && store.getItem('wds-welcome-seen') === null) store.setItem('wds-welcome-seen', '{"*":1}');
      }
    } catch (_error) { /* no storage on this page */ }
  }, { overrides: fixture, scheduleView, welcome });
  // Fail every fake-browser test on a live Sheet request, even if caught by the app.
  const liveSheetRequests = [];
  await context.route('https://docs.google.com/**', route => {
    liveSheetRequests.push(route.request().url());
    return route.abort('blockedbyclient');
  });
  const close = context.close.bind(context);
  context.close = async (...args) => {
    await close(...args);
    if (liveSheetRequests.length) throw new Error('Fake test requested live Sheet data: ' + liveSheetRequests.join(', '));
  };
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.clock.setSystemTime(new Date(now));
  await page.goto(url + '/?today=' + TODAY + (landing ? '' : '&tab=schedule') + (query ? '&' + query : '') + hash);
  return { context, page, errors };
}

export async function unlock(page) {
  await page.locator('#site-passcode').fill(PASSCODE);
  await page.locator('form[data-act="site-unlock"] button').click();
  await page.locator('#sign-in-member').waitFor();
}

export async function signIn(page, member) {
  await page.locator('#sign-in-member').selectOption(member);
  await page.locator('#sign-in-pin').fill(PIN);
  await page.locator('form[data-act="sign-in"] button').click();
  await page.waitForFunction(() => !document.querySelector('nav.tabs').hidden || document.querySelector('#new-pin'));
  await page.waitForTimeout(300);
}

/* Open a tab. 'my' is My Duties, now the Schedule's My Duty view: the
   app opens it the way old links and Little's targets do. */
export async function tab(page, name) {
  if (name === 'my') {
    await page.evaluate(() => import('/app/navigation.js').then(module => module.openTab('my')));
    await page.waitForTimeout(300);
    return;
  }
  await page.locator(`nav.tabs [data-tab="${name}"]`).click();
  await page.waitForTimeout(300);
}

/* Open the Schedule's View options (the header's sliders button) at its
   checklist of departments (Department view), unless it is open already. */
/* My Duty opens on closed duty cards. Open the first one still to come (or
   the first for `duty`) so its actions show; returns the card. */
export async function openDuty(page, { duty = '' } = {}) {
  const head = page.locator('#view .duty-item:not(.is-past) [data-act="duty-row"]' + (duty ? '[data-key$=":' + duty + '"]' : '')).first();
  await head.waitFor();
  if (await head.getAttribute('aria-expanded') !== 'true') await head.click();
  const card = head.locator('xpath=ancestor::article[1]');
  await card.locator('.duty-item-body').waitFor();
  return card;
}

export async function scheduleFilters(page) {
  const scope = page.locator('#view [data-act="schedule-scope"][data-scope="department"]');
  if (await scope.count() && await scope.getAttribute('aria-pressed') !== 'true') await scope.click();
  const chip = page.locator('.header [data-act="schedule-filters"]');
  if (await chip.getAttribute('aria-expanded') !== 'true') await chip.click();
  await page.locator('#schedule-departments').waitFor();
}

/* Show one department on the Schedule (Department view), or 'All'. */
export async function scheduleDepartment(page, name) {
  await scheduleFilters(page);
  await page.locator('#schedule-departments [data-set="all"]').click();
  if (name !== 'All') {
    for (const other of await page.locator('#schedule-departments [data-act="schedule-department"][aria-pressed="true"]').evaluateAll(items => items.map(item => item.dataset.department))) {
      if (other !== name) await page.locator(`#schedule-departments [data-act="schedule-department"][data-department="${other}"]`).click();
    }
  }
  await page.keyboard.press('Escape');
}

/* Open the Little Assistant chat. A coloured sheep shows Little's card of
   waiting items first; its "Ask Little Assistant" opens the chat. */
export async function openAssistant(page) {
  await page.locator('.assistant-launch').click();
  const card = page.locator('#little-card');
  if (await card.isVisible()) await card.getByRole('button', { name: 'Ask Little Assistant', exact: true }).click();
  await page.locator('#schedule-assistant-dialog[open]').waitFor();
}

/* Open a department from Manage home on one of its pages: 'services' (its
   duties), 'departments' (Members), 'requests' or 'planning'. */
export async function manageDepartment(page, name, target = 'services') {
  await section(page, 'manage-section', 'home');
  const all = page.locator('#view [data-act="manage-scope"][data-scope="all"]');
  if (await all.count()) await all.click();
  await page.locator(`#view .department-open[data-department="${name}"]`).click();
  await page.waitForTimeout(150);
  if (target !== 'services') await section(page, 'manage-section', target);
}

/* Click a section button whether it shows in the page or in the phone row. */
export async function section(page, action, value) {
  const selector = `[data-act="${action}"][data-section="${value}"]`;
  const inPage = page.locator('#view ' + selector).first();
  if (await inPage.isVisible()) await inPage.click();
  else if (action === 'manage-section') {
    // Manage's pages open from Manage home and a department's page; a test
    // that only needs to be on one goes there directly.
    await page.evaluate(id => {
      const button = Object.assign(document.createElement('button'), { type: 'button', hidden: true });
      Object.assign(button.dataset, { act: 'manage-section', section: id });
      document.getElementById('view').append(button);
      button.click();
      button.remove();
    }, value);
  } else {
    const index = await inPage.evaluate(button => [...button.parentElement.querySelectorAll('button')].indexOf(button));
    await page.locator(`.subnav-top button[data-index="${index}"]`).click();
  }
  await page.waitForTimeout(300);
}
