/* The app shell, end to end on the fake data: redraws that keep focus and
   unsaved fields, toasts and banners, signing out on a shared device,
   offline and start-up, the minute the schedule moves on, releases and the
   offline copy, the song planner's Signal copy, and the dev server.
   Run: node --test tests/browser/core.test.mjs */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { repo, startServer, launch, openPage, unlock, signIn, tab, openDuty, section, scheduleFilters, scheduleDepartment, PHONE, DESKTOP, TODAY, NOW, PASSCODE } from './harness.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser?.close(); server?.stop(); });

async function as(member, options = {}) {
  const opened = await openPage(browser, server.url, options);
  await unlock(opened.page);
  await signIn(opened.page, member);
  return opened;
}

async function signOut(page) {
  await page.locator('[data-act="open-side-menu"]').click(); // Settings puts the bell where the chip was.
  await page.locator('[data-slot="menu"] [data-act="sign-out"]').click();
  await page.locator('#sign-in-member').waitFor();
}

async function fromMenu(page, action, view = '') {
  await page.locator('[data-act="open-side-menu"]').click(); // Settings puts the bell where the chip was.
  await page.locator(`[data-slot="menu"] [data-act="${action}"]${view ? `[data-view="${view}"]` : ''}`).click();
  await page.waitForTimeout(300);
}

/* A change to the shared schedule arrives, the way another leader's edit
   would; resolves once the screen was drawn again. */
async function liveUpdate(page, { signedIn = true } = {}) {
  await page.evaluate(signedIn => {
    const view = document.getElementById('view');
    Array.from(view.children).forEach(child => { child.__before = true; });
    if (!signedIn) { window.__fake.set('app/settings', { ...window.__fake.get('app/settings'), touched: Date.now() }); return; }
    const docPath = window.__fake.paths('schedule/').sort().pop();
    window.__fake.set(docPath, Object.assign(window.__fake.get(docPath), { choirSong: '#' + Date.now() + ' A New Song' }));
  }, signedIn);
  await page.waitForFunction(() => Array.from(document.getElementById('view').children).every(child => !child.__before));
}

const fakeDoc = (page, docPath) => page.evaluate(docPath => window.__fake.get(docPath), docPath);
const active = page => page.evaluate(() => {
  const el = document.activeElement;
  return el ? { tag: el.tagName, id: el.id, act: el.dataset.act || el.dataset.change || '', key: el.dataset.key || '', service: el.dataset.service || '', duty: el.dataset.duty || '' } : null;
});

/* ---- redraws keep the member's place ---- */

test('a redraw keeps keyboard focus on the control the member used, and through live updates', async () => {
  const { context, page, errors } = await as('B. Adam');
  await tab(page, 'my');
  const toggle = page.locator('.duty-item-head').first();
  const key = await toggle.getAttribute('data-key');
  await toggle.focus();
  // The next duty starts open: Enter steps it to all duties, then closes it;
  // Enter again opens it.
  const state = () => page.evaluate(k => {
    const head = document.querySelector('[data-act="duty-row"][data-key="' + k + '"]');
    return head.getAttribute('aria-expanded') + (head.closest('.duty-item').classList.contains('is-all') ? ' all' : '');
  }, key);
  for (let step = 0; step < 2 && (await state()).startsWith('true'); step++) {
    const before = await state();
    await page.keyboard.press('Enter');
    await page.waitForFunction(([k, before]) => {
      const head = document.querySelector('[data-act="duty-row"][data-key="' + k + '"]');
      return head.getAttribute('aria-expanded') + (head.closest('.duty-item').classList.contains('is-all') ? ' all' : '') !== before;
    }, [key, before]);
  }
  await page.locator('[data-act="duty-row"][data-key="' + key + '"][aria-expanded="false"]').waitFor();
  assert.deepEqual([(await active(page)).act, (await active(page)).key], ['duty-row', key], 'focus stays on the row toggle through its steps');
  await page.keyboard.press('Enter');
  await page.locator('.duty-item.is-open').first().waitFor();
  assert.deepEqual([(await active(page)).act, (await active(page)).key], ['duty-row', key], 'focus stays on the row toggle');
  await liveUpdate(page);
  assert.deepEqual([(await active(page)).act, (await active(page)).key], ['duty-row', key], 'and after a live update');
  assert.deepEqual(errors, []);
  await context.close();
});

test('a live update keeps the sign-in name and PIN a member has started to enter', async () => {
  const { context, page, errors } = await openPage(browser, server.url);
  await unlock(page);
  await page.locator('#sign-in-member').selectOption('S. Lydia');
  await page.locator('#sign-in-pin').fill('12');
  await page.evaluate(() => document.activeElement.blur());
  await liveUpdate(page, { signedIn: false });
  assert.equal(await page.locator('#sign-in-member').inputValue(), 'S. Lydia');
  assert.equal(await page.locator('#sign-in-pin').inputValue(), '12');
  assert.deepEqual(errors, []);
  await context.close();
});

test('a live update keeps a half-filled "Days that are different" row', async () => {
  const { context, page, errors } = await as('S. Leah');
  await fromMenu(page, 'account', 'availability');
  await page.locator('[data-act="expand"][data-key="availability-part"]').click();
  const form = page.locator('form[data-act="availability-add"]');
  await form.locator('input[name="date"]').fill('2026-08-15');
  await form.locator('select[name="key"]').selectOption({ index: 2 });
  const chosen = await form.locator('select[name="key"]').inputValue();
  await page.evaluate(() => document.activeElement.blur());
  await liveUpdate(page);
  assert.equal(await form.locator('input[name="date"]').inputValue(), '2026-08-15');
  assert.equal(await form.locator('select[name="key"]').inputValue(), chosen);
  // Adding the day uses the values; the form is then drawn empty again.
  await form.locator('button[type="submit"]').click();
  await page.locator('.exception', { hasText: 'August 15' }).waitFor();
  assert.equal(await form.locator('input[name="date"]').inputValue(), '');
  assert.deepEqual(errors, []);
  await context.close();
});

test('changing a planner cell with the keyboard keeps focus on that cell', async () => {
  const { context, page, errors } = await as('S. Grace', { viewport: DESKTOP });
  await tab(page, 'manage');
  await section(page, 'manage-section', 'services');
  const cell = page.locator('#view select[data-change="plan-assign"]:not([disabled])').first();
  const where = { service: await cell.getAttribute('data-service'), duty: await cell.getAttribute('data-duty') };
  await cell.focus();
  await page.keyboard.press('ArrowDown');
  await page.waitForFunction(where => {
    const el = document.activeElement;
    return el && el.dataset.change === 'plan-assign' && el.dataset.service === where.service && el.dataset.duty === where.duty && !el.disabled;
  }, where);
  assert.deepEqual(errors, []);
  await context.close();
});

test('with no department picked the Schedule says so, and View options brings them back', async () => {
  const { context, page, errors } = await as('S. Leah');
  const view = page.locator('#view');
  await scheduleDepartment(page, 'Parking Lot');
  await scheduleFilters(page);
  await page.locator('#schedule-departments [data-department="Parking Lot"]').click();
  await page.keyboard.press('Escape');
  await view.locator('.schedule-empty', { hasText: 'Choose a department in View options.' }).waitFor();
  await view.locator('.schedule-empty [data-act="schedule-filters"]').click();
  await page.locator('#schedule-departments [data-set="mine"]').click();
  await view.locator('.sch-card').first().waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test('a tab still opens while View options is open', async () => {
  const { context, page, errors } = await as('B. Adam', { viewport: DESKTOP });
  await page.locator('.header [data-act="schedule-filters"]').click();
  await page.locator('#schedule-departments').waitFor();
  await page.evaluate(() => document.querySelector('nav.tabs [data-tab="manage"]').click());
  await page.locator('#view .manage-page').first().waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.screen), 'manage');
  await page.evaluate(() => document.querySelector('nav.tabs [data-tab="schedule"]').click());
  await page.locator('#view .sch-card').first().waitFor();
  assert.equal(await page.locator('#schedule-departments').count(), 0, 'View options is closed on coming back');
  assert.deepEqual(errors, []);
  await context.close();
});

/* ---- toasts and banners ---- */

test('a confirmation is a toast that goes by itself; a problem is a banner with a named 44px close button', async () => {
  const { context, page, errors } = await as('S. Naomi');
  await page.evaluate(() => import('/app/ui/banners.js').then(module => module.notice('Your request was sent to your leader.')));
  const toast = page.locator('#toasts .toast', { hasText: 'Your request was sent to your leader.' });
  await toast.waitFor();
  assert.equal(await page.locator('#toasts').getAttribute('role'), 'status');
  assert.equal(await page.locator('#banners .banner', { hasText: 'feedback' }).count(), 0, 'a confirmation is not a banner');
  await page.clock.runFor(5000);
  await toast.waitFor({ state: 'detached' });

  await page.evaluate(() => import('/app/ui/banners.js').then(module => module.notice('That was not saved: the server could not be reached.', true)));
  const close = page.locator('#banners .banner.is-alert .banner-close');
  const box = await close.boundingBox();
  assert.ok(box.width >= 44 && box.height >= 44, 'close button is ' + box.width + 'x' + box.height);
  assert.match(await close.getAttribute('aria-label'), /^Dismiss: That was not saved/);
  await close.click();
  assert.equal(await page.locator('#banners .banner', { hasText: 'That was not saved' }).count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a new duty and a duty taken away show in Recent updates and the sheep, with no banner', async () => {
  const { context, page, errors } = await as('S. Naomi');
  const ids = await page.evaluate(today => window.__fake.paths('schedule/').sort().filter(docPath => docPath.slice(9, 19) > today), TODAY);
  const free = await page.evaluate(ids => ids.find(id => !Object.values(window.__fake.get(id).assignments).includes('S. Naomi')), ids);
  await page.evaluate(free => window.__fake.set(free, Object.assign(window.__fake.get(free), {
    assignments: Object.assign(window.__fake.get(free).assignments, { 'Usher Back': 'S. Naomi' })
  })), free);
  await page.waitForFunction(() => Number(localStorage.getItem('wds-unread-S. Naomi') || 0) > 0);
  assert.equal(await page.locator('#banners .banner', { hasText: /new dut/i }).count(), 0, 'the sheep carries the news, not a banner');
  await tab(page, 'my');
  await page.locator('#view .update', { hasText: 'New duty: Usher Back' }).waitFor();
  assert.equal(await page.locator('#banners .banner', { hasText: 'new duty' }).count(), 0);

  await tab(page, 'schedule');
  const held = await page.evaluate(ids => {
    const id = ids.find(docPath => Object.values(window.__fake.get(docPath).assignments).includes('S. Naomi'));
    const service = window.__fake.get(id);
    const duty = Object.keys(service.assignments).find(key => service.assignments[key] === 'S. Naomi');
    service.assignments[duty] = 'S. Esther';
    window.__fake.set(id, service);
    return duty;
  }, ids);
  await tab(page, 'my');
  await page.locator('#view .update', { hasText: 'No longer on: ' + held }).waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

/* ---- signing out on a shared device ---- */

test('signing out leaves nothing of the member: drafts, banners, name, alerts and push token', async () => {
  const { context, page, errors } = await as('S. Leah');
  await page.evaluate(() => {
    localStorage.setItem('wds-fcm-token', 'device-token-1');
    localStorage.setItem('wds-fcm-name', 'S. Leah');
    window.__fake.set('tokens/device-token-1', { name: 'S. Leah', updatedAt: 1 });
  });
  await fromMenu(page, 'account', 'availability');
  const evening = page.locator('input[data-change="availability-week"][data-key="evening"]');
  await evening.uncheck();
  await page.locator('[data-act="availability-save"]:not([disabled])').waitFor();
  await page.evaluate(() => import('/app/ui/banners.js').then(module => module.notice('Only for S. Leah.', true)));
  await page.locator('#banners .banner', { hasText: 'Only for S. Leah.' }).waitFor();

  let asked = '';
  page.once('dialog', dialog => { asked = dialog.message(); dialog.accept(); });
  await signOut(page);
  assert.match(asked, /not saved/, 'signing out with unsaved changes asks first');
  assert.equal(await fakeDoc(page, 'tokens/device-token-1'), undefined, 'the push token document is deleted');
  const stored = await page.evaluate(() => ['wds-me', 'wds-fcm-token', 'wds-seen-S. Leah'].map(key => localStorage.getItem(key)));
  assert.deepEqual(stored, [null, null, null]);

  await signIn(page, 'S. Naomi');
  assert.equal(await page.locator('#banners .banner', { hasText: 'Only for S. Leah.' }).count(), 0);
  await fromMenu(page, 'account', 'availability');
  assert.equal(await evening.isChecked(), true, 'Naomi sees her own pattern');
  assert.equal(await page.locator('.availability-unsaved').count(), 0, 'and nothing waits to be saved');

  // Offline after the sign-out, the app does not open as anyone.
  await signOut(page);
  await context.route('**/tests/fake/firebase-app.js', route => route.abort());
  await page.reload();
  await page.locator('.gate-title', { hasText: 'You are offline' }).waitFor();
  assert.equal(await page.locator('nav.tabs').isHidden(), true);
  assert.deepEqual(errors.filter(text => !/Failed to load|ERR_FAILED|firebase-app/.test(text)), []);
  await context.close();
});

test('Fill proposals left by one leader are gone for the next one who signs in', async () => {
  const fixture = { patch: { 'schedule/2026-07-18_morning': { assignments: {} } } };
  const { context, page, errors } = await as('S. Grace', { viewport: DESKTOP, fixture });
  await tab(page, 'manage');
  await section(page, 'manage-section', 'services');
  await page.locator('#view [data-act="plan-fill"]').click();
  await page.locator('#view .plan-cell.is-proposed').first().waitFor();
  await signOut(page);
  await signIn(page, 'B. Adam');
  await tab(page, 'manage');
  await section(page, 'manage-section', 'services');
  await page.locator('#view .plan-grid, #view .plan-days').first().waitFor();
  assert.equal(await page.locator('#view .plan-cell.is-proposed').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

/* ---- offline, start-up and the clock ---- */

test('offline, a member action says so in plain words, and the app says it is offline', async () => {
  const { context, page } = await as('S. Naomi');
  await tab(page, 'my');
  await context.route('**/tests/fake/firebase-app.js', route => route.abort());
  await page.reload();
  await page.locator('#banners .banner', { hasText: 'You are offline. This is the schedule saved on this device.' }).waitFor();
  await tab(page, 'my');
  await tab(page, 'schedule');
  await page.locator('#view .sch-card').first().waitFor();
  assert.equal(await page.locator('nav.tabs [data-tab="schedule"]').getAttribute('aria-current'), 'page');
  assert.equal(await page.locator('#banners .banner.is-alert').count(), 0, 'personal read-only navigation works from the cached session');

  await tab(page, 'my');
  await openDuty(page);
  await page.locator('#view [data-act="request-open"]').first().click();
  const refusal = page.locator('#banners .banner.is-alert', { hasText: 'You are offline. Connect to do that.' });
  await refusal.waitFor();
  assert.equal(await page.locator('#banners', { hasText: 'not allowed' }).count(), 0);
  await context.close();
});

test('start-up shows the saved schedule while the app connects', async () => {
  const { context, page, errors } = await as('S. Naomi');
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await context.route('**/tests/fake/firebase-auth.js', async route => { await held; await route.continue(); });
  await page.reload();
  await page.locator('[data-slot="sync"]', { hasText: 'Connecting' }).waitFor();
  await page.locator('#view .sch-card').first().waitFor();
  assert.equal(await page.locator('nav.tabs').isHidden(), false);
  release();
  await page.locator('[data-slot="sync"][data-link="live"]').waitFor({ state: 'attached' });
  assert.deepEqual(errors, []);
  await context.close();
});

test('signing out before the app has connected is refused, so the saved sign-in cannot come back', async () => {
  const { context, page, errors } = await as('S. Naomi');
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await context.route('**/tests/fake/firebase-auth.js', async route => { await held; await route.continue(); });
  await page.reload();
  await page.locator('[data-slot="sync"]', { hasText: 'Connecting' }).waitFor();
  await page.locator('.header [data-act="open-side-menu"]').click();
  await page.locator('[data-slot="menu"] [data-act="sign-out"]').click();
  await page.locator('#banners .banner', { hasText: 'The app is still opening. Try again in a moment.' }).waitFor();
  assert.equal(await page.locator('nav.tabs').isHidden(), false, 'the app stays as it was');
  release();
  await page.locator('[data-slot="sync"][data-link="live"]').waitFor({ state: 'attached' });
  await signOut(page);
  assert.equal(await page.locator('.gate .form-error').count(), 0, 'a member who signs out is not asked to sign in again');
  await page.reload();
  await page.locator('#sign-in-member').waitFor();
  assert.equal(await page.locator('nav.tabs').isHidden(), true, 'signed out once connected, it stays signed out');
  assert.deepEqual(errors, []);
  await context.close();
});

test('a session the server ended (PIN reset, role change, name fix) signs the member out cleanly', async () => {
  const { context, page, errors } = await as('S. Naomi');
  await fromMenu(page, 'account', 'availability');
  await page.locator('input[data-change="availability-week"][data-key="evening"]').uncheck();
  await page.evaluate(() => {
    window.__fakeCalls.push = () => { throw Object.assign(new Error('Your session has ended.'), { code: 'functions/unauthenticated', details: { reason: 'session-ended' } }); };
  });
  await page.locator('[data-act="availability-save"]').click();
  await page.locator('#sign-in-member').waitFor();
  await page.locator('.gate .form-error', { hasText: 'Please sign in again.' }).waitFor();
  assert.equal(await page.locator('nav.tabs').isHidden(), true);
  assert.equal(await page.evaluate(() => localStorage.getItem('wds-me')), null);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a late claims response cannot restore the previous member after sign-out', async t => {
  const { context, page, errors } = await as('S. Naomi');
  t.after(() => context.close());
  await page.evaluate(async () => {
    const { fb } = await import('/app/firebase.js');
    const { onAuthChange } = await import('/app/services/session.js');
    const user = fb.auth.currentUser;
    const token = await user.getIdTokenResult();
    user.getIdTokenResult = () => new Promise(resolve => { window.finishClaims = () => resolve(token); });
    window.pendingClaims = onAuthChange(user);
  });
  await signOut(page);
  const status = await page.evaluate(async () => {
    window.finishClaims();
    await window.pendingClaims;
    const { session } = await import('/app/store.js');
    return [session.status, localStorage.getItem('wds-me')];
  });
  assert.deepEqual(status, ['signedOut', null]);
  assert.deepEqual(errors, []);
});

test('a delayed refusal from the previous account leaves the current member signed in', async t => {
  const { context, page, errors } = await as('S. Naomi');
  t.after(() => context.close());
  await page.evaluate(async () => {
    const { fb } = await import('/app/firebase.js');
    const { watchSessionEnd } = await import('/app/services/session.js');
    const callable = fb.callable;
    fb.callable = () => () => new Promise((resolve, reject) => {
      window.refusePreviousCall = () => reject(Object.assign(new Error('Session ended'), { details: { reason: 'session-ended' } }));
    });
    watchSessionEnd();
    window.previousCall = fb.callable('delayed')({}).catch(error => error.details.reason);
    fb.callable = callable;
  });
  await signOut(page);
  await signIn(page, 'S. Grace');
  const result = await page.evaluate(async () => {
    window.refusePreviousCall();
    const reason = await window.previousCall;
    const { fb } = await import('/app/firebase.js');
    return [reason, fb.auth.currentUser?.uid];
  });
  assert.deepEqual(result, ['session-ended', 'member:S. Grace']);
  assert.deepEqual(errors, []);
});

test('a session Firebase ends by itself asks the member to sign in again, and the device forgets them', async () => {
  const { context, page, errors } = await as('S. Naomi');
  // A session the server revoked (PIN reset, role change, name fix) ends in
  // the Firebase SDK at its next token refresh: it signs the user out.
  await page.evaluate(() => import('/tests/fake/firebase-auth.js').then(module => module.signOut()));
  await page.locator('.gate .form-error', { hasText: 'Please sign in again.' }).waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem('wds-me')), null);
  await context.route('**/tests/fake/firebase-app.js', route => route.abort());
  await page.reload();
  await page.locator('.gate-title', { hasText: 'You are offline' }).waitFor();
  assert.equal(await page.locator('nav.tabs').isHidden(), true, 'offline, the app does not open as the member');
  assert.deepEqual(errors.filter(text => !/Failed to load|ERR_FAILED|firebase-app/.test(text)), []);
  await context.close();
});

test('a member whose name is fixed while the app is open is signed out, and told nothing false about their duties', async () => {
  const { context, page, errors } = await as('S. Naomi');
  // What Manage, Data, Fix a member's name writes (functions/rename-member.js):
  // the name map, every service the member serves in, then the member list.
  // The server ends the old name's session at the same time.
  await page.evaluate(() => {
    const fix = name => (name === 'S. Naomi' ? 'S. Naomi Reyes' : name);
    window.__fakeAccounts['S. Naomi Reyes'] = { pin: '1234', claims: Object.assign({}, window.__fakeAccounts['S. Naomi'].claims, { memberId: 'S. Naomi Reyes', memberName: 'S. Naomi Reyes' }) };
    window.__fake.set('app/nameMap', { map: { 'S. Naomi': 'S. Naomi Reyes' } });
    window.__fake.paths('schedule/').forEach(path => {
      const service = window.__fake.get(path);
      if (!Object.values(service.assignments || {}).includes('S. Naomi')) return;
      const assignments = Object.fromEntries(Object.entries(service.assignments).map(([duty, name]) => [duty, fix(name)]));
      window.__fake.set(path, Object.assign({}, service, { assignments, planBatch: 'rename-1' }));
    });
    const members = window.__fake.get('app/members');
    window.__fake.set('app/members', Object.assign({}, members, { list: members.list.map(fix).sort() }));
  });
  await page.locator('.gate .form-error', { hasText: 'Please sign in again.' }).waitFor();
  assert.equal(await page.locator('#banners .banner', { hasText: 'no longer on' }).count(), 0);
  assert.equal(await page.evaluate(() => localStorage.getItem('wds-alerts-S. Naomi')), null);

  // Signed in again under the new name, the duties are there and are not news.
  await signIn(page, 'S. Naomi Reyes');
  await tab(page, 'my');
  await page.locator('#view .duty-item').first().waitFor();
  assert.equal(await page.locator('#banners .banner', { hasText: /new dut|no longer on/i }).count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a member whose PIN is locked after too many tries is told to wait', async () => {
  const { context, page } = await openPage(browser, server.url);
  await unlock(page);
  await page.evaluate(() => import('/app/firebase.js').then(({ fb }) => {
    const real = fb.callable;
    fb.callable = name => name !== 'verifyMemberPin' ? real(name)
      : async () => { throw Object.assign(new Error('Too many attempts. Try again later.'), { code: 'functions/resource-exhausted' }); };
  }));
  await page.locator('#sign-in-member').selectOption('S. Lydia');
  await page.locator('#sign-in-pin').fill('1234');
  await page.locator('form[data-act="sign-in"] button').click();
  await page.locator('.form-error', { hasText: 'Too many tries. Wait 15 minutes, then try again.' }).waitFor();
  await context.close();
});

test('an open Schedule marks the service Now at its start minute, and moves on after it, by itself', async () => {
  const { context, page, errors } = await as('B. Adam', { now: '2026-07-07T19:59:10-07:00' });
  const card = page.locator('#view .sch-card[data-service="2026-07-07_evening"]');
  assert.equal(await page.locator('#view .sch-card[data-next]').getAttribute('data-service'), '2026-07-07_evening');
  assert.equal(await card.locator('.service-now').count(), 0);
  await page.clock.runFor(90 * 1000);
  await card.locator('.service-now').waitFor();
  assert.equal(await card.getAttribute('data-service'), '2026-07-07_evening', 'the service under way stays on');
  await page.clock.runFor(20 * 60 * 1000);
  await page.waitForFunction(() => document.querySelector('#view .sch-card[data-next]')?.dataset.service === '2026-07-11_morning');
  assert.equal(await page.locator('#view .sch-cell[aria-pressed="true"]').getAttribute('data-date'), '2026-07-11', 'the calendar moves on to its day');
  assert.equal(await page.locator('#view .sch-cell[data-date="2026-07-07"]').evaluate(cell => cell.classList.contains('is-held')), true);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a reminder for a service without a stored time uses its usual time', async () => {
  const fixture = { patch: { 'schedule/2026-07-07_evening': { time: '' } } };
  const { context, page, errors } = await openPage(browser, server.url, { fixture });
  await unlock(page);
  // Whoever has Usher Door at tonight's service.
  await signIn(page, await page.evaluate(() => window.__fake.get('schedule/2026-07-07_evening').assignments['Usher Door']));
  const reminder = page.locator('#banners .banner', { hasText: 'A little reminder:' });
  await reminder.waitFor();
  assert.match(await reminder.innerText(), /Tue, Jul 7, 7:30 PM/);
  assert.equal(await reminder.evaluate(el => el.classList.contains('is-alert')), false);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a deleted service leaves the Schedule at the next update', async () => {
  const { context, page, errors } = await as('B. Adam', { viewport: DESKTOP });
  const card = page.locator('#view .sch-card').first();
  const id = await card.getAttribute('data-service');
  await page.evaluate(id => window.__fake.remove('schedule/' + id), id);
  await page.waitForFunction(id => document.querySelector('#view .sch-card')?.dataset.service !== id, id);
  assert.equal(await page.locator(`#view [data-service="${id}"]`).count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

/* ---- the shell's design ---- */

test('on a phone, the round assistant button floats above the tabs, the account menu has no feedback form or Appearance, and no tab is lit in Availability', async () => {
  const { context, page, errors } = await as('S. Naomi');
  const button = await page.locator('.feedback-button').boundingBox();
  const bar = await page.locator('nav.tabs').boundingBox();
  const last = await page.locator('nav.tabs .tab:visible').last().boundingBox();
  assert.ok(button.width >= 44 && button.y + button.height <= bar.y);
  assert.ok(last.x + last.width <= bar.x + bar.width, 'tabs fit the bar');
  await page.locator('.header [data-act="open-side-menu"]').click();
  await page.locator('[data-slot="menu"] [data-view="availability"]').waitFor();
  assert.equal(await page.locator('[data-slot="menu"] [data-act="feedback-open"]').count(), 0);
  assert.equal(await page.locator('[data-slot="menu"] [data-act="appearance-open"]').count(), 0);
  await page.locator('[data-slot="menu"] [data-view="availability"]').click();
  await page.waitForTimeout(300);
  assert.equal(await page.locator('nav.tabs .is-active').count(), 0, 'Availability belongs to no tab');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Manage does not scroll sideways on a computer or a phone, and every tool can be reached', async () => {
  const { context, page, errors } = await as('B. Adam', { viewport: DESKTOP });
  await tab(page, 'manage');
  for (const width of [DESKTOP.width, 375]) {
    await page.setViewportSize({ width, height: 812 });
    await section(page, 'manage-section', 'home');
    const feedback = await page.locator('#view .manage-tool[data-section="feedback"]').boundingBox();
    assert.ok(feedback.x >= 0 && feedback.x + feedback.width <= width, 'the Feedback row is not cut off');
    await section(page, 'manage-section', 'services');
    await page.locator('#view .plan-toolbar').waitFor();
    const widths = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    assert.ok(widths[0] <= widths[1], 'page ' + widths[0] + 'px wide in a ' + widths[1] + 'px window');
  }
  assert.deepEqual(errors, []);
  await context.close();
});

/* ---- the song planner ---- */

test('Copy for Signal names the Presider and gives the Glory and Thanks songs a heading each', async () => {
  const { context, page, errors } = await as('B. Adam', { viewport: DESKTOP });
  await tab(page, 'songs');
  await section(page, 'song-section', 'services');
  const card = page.locator('#song-root .svc-card', { has: page.locator('[data-act="song-copy"]') }).first();
  await card.waitFor();
  const id = await card.locator('[data-act="song-copy"]').getAttribute('data-id');
  const copy = async () => {
    await page.evaluate(() => { navigator.clipboard.writeText = async text => { window.__copied = text; }; });
    await card.locator('[data-act="song-copy"]').click();
    await page.waitForFunction(() => window.__copied);
    return page.evaluate(() => { const text = window.__copied; window.__copied = ''; return text; });
  };
  await page.evaluate(id => window.__fake.set('setlists/' + id, Object.assign(window.__fake.get('setlists/' + id), { glorySong: '003', songs: ['001', '015', '003'] })), id);
  await page.waitForTimeout(200);
  let text = await copy();
  assert.match(text, /^Sabbath Day Morning - \w{3}, \w{3} \d+\nPresider: B\. Adam\nOpening Prayer: /);
  assert.match(text, /\n\nGlory Song\n\n\* 003 [^\n]+$/);
  assert.doesNotMatch(text, /Thanks Song|Glory & Thanks/);
  await page.evaluate(id => window.__fake.set('setlists/' + id, Object.assign(window.__fake.get('setlists/' + id), { thanksSong: '004', songs: ['001', '015', '003', '004'] })), id);
  await page.waitForTimeout(200);
  text = await copy();
  assert.match(text, /\n\nGlory Song\n\n\* 003 [^\n]+\n\n\nThanks Song\n\n\* 004 [^\n]+$/);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a song editor with no Presider duty sees a clear empty Home, and history does not repeat itself', async () => {
  const { context, page, errors } = await as('M. Ruth', { viewport: DESKTOP });
  // M. Ruth edits songs; here she presides nowhere.
  await page.evaluate(() => window.__fake.paths('schedule/').forEach(docPath => {
    const service = window.__fake.get(docPath);
    if (service.assignments.Presider === 'M. Ruth') { service.assignments.Presider = 'B. Caleb'; window.__fake.set(docPath, service); }
  }));
  await tab(page, 'songs');
  await page.locator('#song-root .planner-role', { hasText: 'Song editor' }).waitFor();
  const empty = page.locator('#song-root .guide-empty');
  await empty.getByText('No Presider duty coming up').waitFor();
  assert.equal(await page.locator('#song-root .guide-steps').count(), 0, 'no steps without a Presider duty');
  assert.equal(await page.locator('#song-root .svc-card').count(), 0, 'Home no longer lists every service');
  await empty.locator('[data-act="song-section"][data-section="services"]').click();
  await page.locator('#song-root .svc-card').first().waitFor();
  await section(page, 'song-section', 'home');
  // Every song is on Home to look through, with no way to add it anywhere.
  await page.locator('#song-root .guide-browse .guide-result.is-static .time').first().waitFor();
  assert.equal(await page.locator('#song-root .guide-browse [data-act="song-add"]').count(), 0);
  await section(page, 'song-section', 'history');
  // History: the headline numbers, the month chart and a table that sorts.
  await page.locator('#song-root .stats-strip .stat-label', { hasText: 'Never sung' }).waitFor();
  const months = page.locator('#song-root .hist-month');
  assert.equal(await months.count(), 12);
  await months.first().click();
  await page.locator('#song-root .hist-month.is-picked[aria-pressed="true"]').first().waitFor();
  assert.equal(await page.locator('#song-root .hist-month.is-picked').count(), 1);
  const table = page.locator('#song-root .hist-card', { has: page.locator('.card-subtitle', { hasText: 'Every song' }) });
  await table.locator('.hint', { hasText: 'never been sung' }).waitFor();
  const sort = table.locator('[data-change="song-history-order"]');
  if (await sort.isVisible()) await sort.selectOption('times:desc');
  else await table.locator('[data-act="song-history-sort"][data-key="times"][data-dir="desc"]').click();
  await table.locator('th[aria-sort="descending"]').waitFor({ state: 'attached' });
  const most = await table.locator('tbody td.times').allInnerTexts();
  const counts = most.map(text => parseInt(text, 10));
  assert.ok(counts.length && counts.every((count, index) => index === 0 || counts[index - 1] >= count), 'most sung first: ' + most.join(', '));
  // A category bar narrows the table to its songs.
  const category = page.locator('#song-root .hist-cat').first();
  await category.click();
  await table.locator('.guide-filter-on', { hasText: 'songs only' }).waitFor();
  await table.locator('[data-act="song-history-category"]', { hasText: 'Show all' }).click();
  await table.locator('.guide-filter-on').waitFor({ state: 'detached' });
  await page.setViewportSize({width:390, height:796});
  await sort.waitFor();
  for (const [px, expectedRows] of [[16,1],[32,5]]) {
    await page.evaluate(px => { document.documentElement.style.fontSize = px + 'px'; }, px);
    // Live updates can replace the strip between Playwright calls. Read
    // the current visible layout and its rectangles in the same frame.
    const sample = await page.waitForFunction(({px, flow}) => {
      const strip = document.querySelector('#song-root .stats-strip');
      if (!strip || !strip.offsetHeight || innerWidth !== 390 ||
          parseFloat(getComputedStyle(document.documentElement).fontSize) !== px ||
          getComputedStyle(strip).gridAutoFlow !== flow) return false;
      const cells = [...strip.querySelectorAll('.stat')].map(c => c.getBoundingClientRect());
      if (!cells.length || cells.some(rect => !rect.height || !rect.width)) return false;
      return { cells: cells.length, rows: new Set(cells.map(c => Math.round(c.top))).size,
        scroll: strip.scrollWidth > strip.clientWidth };
    }, {px, flow:expectedRows === 1 ? 'column' : 'row'}, {timeout:5000});
    assert.deepEqual(await sample.jsonValue(), {cells:5, rows:expectedRows, scroll:false},
      'no stranded or scrolling statistics at ' + px + 'px');
    await sample.dispose();
  }
  assert.deepEqual(errors, []);
  await context.close();
});

test('a list counted as sung stays as it was sung, even for a song editor', async () => {
  const sung = { id: '2026-07-04_morning', date: '2026-07-04', worshipType: 'Sabbath Day', serviceLabel: 'Morning', presider: 'S. Hannah',
    songs: ['001', '015', '002'], status: 'sung', sungAt: 1, confirmedAt: 1, updatedAt: 1, source: 'manual' };
  const { context, page, errors } = await as('M. Ruth', { viewport: DESKTOP, fixture: { patch: { 'setlists/2026-07-04_morning': sung } } });
  await tab(page, 'songs');
  await section(page, 'song-section', 'services');
  await page.locator('#song-root [data-act="song-toggle-past"]').click();
  const card = page.locator('#song-root .svc-card', { has: page.locator('[data-id="2026-07-04_morning"]') });
  await card.locator('[data-act="song-toggle-songs"]').waitFor();
  assert.match(await card.innerText(), /Sung/);
  for (const act of ['song-edit', 'song-delete', 'song-confirm']) {
    assert.equal(await card.locator('[data-act="' + act + '"]').count(), 0, 'no ' + act + ' on a sung list');
  }
  assert.deepEqual(errors, []);
  await context.close();
});

test('adding a past song date keeps history newer than the planner snapshot', async t => {
  const { context, page } = await as('M. Ruth', { viewport: DESKTOP });
  t.after(() => context.close());
  await tab(page, 'songs');
  await page.locator('#song-root .planner-title').waitFor();
  await section(page, 'song-section', 'history');
  await page.locator('[data-act="song-past-date"]').click();
  const form = page.locator('form[data-act="song-past-save"]');
  await form.locator('[name="song"]').selectOption('001');
  await form.locator('[name="date"]').fill('2026-07-01');
  await page.evaluate(async () => {
    const { planner } = await import('/app/presider/state.js');
    const history = [{ date: '2026-07-04', service: '2026-07-04_morning', by: 'S. Hannah', markedAt: 1 }];
    window.__fake.set('songStats/001', { songId: '001', timesSung: 1, lastSung: '2026-07-04', history });
    planner.stats['001'] = { timesSung: 0, history: [] };
  });
  await form.locator('button[type="submit"]').click();
  await page.getByText('Past date saved.').waitFor();
  const saved = await fakeDoc(page, 'songStats/001');
  assert.equal(saved.timesSung, 2);
  assert.deepEqual(saved.history.map(entry => entry.date), ['2026-07-04', '2026-07-01']);
});

test('on a new device, the passcode waits for the settings, so a changed passcode works', async () => {
  // The passcode was changed to 1357 in Manage; the settings arrive a moment after the app opens.
  const fixture = { patch: { 'app/settings': { sitePinHash: 'f3e055913a0b1eb0f07317896f9a1bc466b9a50db85a7f882f3ffde9ffb23aca' } },
    delays: { 'app/settings': 1500, songStats: 40 } };
  const { context, page, errors } = await openPage(browser, server.url, { fixture });
  await page.locator('#site-passcode').fill('1357');
  await page.locator('form[data-act="site-unlock"] button').click();
  await page.locator('#sign-in-member').waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test('a passcode typed while the app is still connecting is taken once it connects', async () => {
  const { context, page, errors } = await openPage(browser, server.url, {});
  // Firebase is slow: the app opens as offline after 8 seconds, then connects.
  await context.route('**/tests/fake/firebase-app.js', route => setTimeout(() => route.continue().catch(() => {}), 9500));
  await page.reload();
  await page.locator('#site-passcode').waitFor({ timeout: 15000 });
  await page.locator('#site-passcode').fill(PASSCODE);
  await page.locator('form[data-act="site-unlock"] button').click();
  await page.locator('#sign-in-member').waitFor({ timeout: 20000 });
  assert.deepEqual(errors.filter(text => !/Failed to load|ERR_FAILED/.test(text)), []);
  await context.close();
});

/* ---- releases and the offline copy ---- */

function freePort() {
  return new Promise(resolve => {
    const probe = net.createServer();
    probe.listen(0, () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
  });
}

/* A fake-data server for `root` on a fixed port, so one origin can be
   stopped and started again (offline, then a new release). */
async function serveAt(root, port) {
  const child = spawn(process.execPath, [path.join(repo, 'scripts/serve.mjs'), '--fake', '--port', String(port), '--root', root], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((resolve, reject) => {
    child.stdout.on('data', chunk => { if (String(chunk).includes('Serving')) resolve(); });
    child.on('exit', code => reject(new Error('Server stopped: ' + code)));
  });
  return () => new Promise(resolve => { child.once('exit', resolve); child.kill(); });
}

async function build(out, stamp) {
  const built = spawnSync(process.execPath, ['scripts/build.mjs', '--out', out], { cwd: repo, encoding: 'utf8', env: Object.assign({}, process.env, { RELEASE_STAMP: stamp }) });
  assert.equal(built.status, 0, built.stderr);
}

async function publish(from, site) {
  await fs.rm(site, { recursive: true, force: true });
  await fs.cp(from, site, { recursive: true });
}

test('a page opened before a release asks for a reload instead of loading the new song planner', async () => {
  const out = await fs.mkdtemp(path.join(os.tmpdir(), 'wds-release-'));
  try {
    await build(path.join(out, 'r1'), 'r1');
    await build(path.join(out, 'r2'), 'r2');
    const site = path.join(out, 'site');
    await publish(path.join(out, 'r1'), site);
    const live = await startServer(site);
    const { context, page } = await openPage(browser, live.url);
    try {
      await unlock(page);
      await signIn(page, 'B. Adam');
      await publish(path.join(out, 'r2'), site);
      const next = [];
      page.on('request', request => { if (request.url().includes('v=r2')) next.push(request.url()); });
      await tab(page, 'songs');
      await page.locator('#song-root', { hasText: 'The app was updated. Reload to open the song planner.' }).waitFor();
      assert.deepEqual(next, [], 'no file of the next release was loaded');
      await Promise.all([page.waitForEvent('load'), page.locator('#song-root [data-act="reload"]').click()]);
      assert.match(await page.evaluate(() => document.querySelector('script[type="module"]').src), /v=r2/);
    } finally {
      await context.close();
      live.stop();
    }
  } finally {
    await fs.rm(out, { recursive: true, force: true });
  }
});

test('the first visit, and the first visit after a release, leave a working offline copy', async () => {
  const out = await fs.mkdtemp(path.join(os.tmpdir(), 'wds-offline-'));
  const port = await freePort();
  const url = 'http://localhost:' + port + '/?today=' + TODAY;
  const context = await browser.newContext({ viewport: PHONE, serviceWorkers: 'allow', reducedMotion: 'reduce' });
  let stop = null;
  const stored = page => page.evaluate(async () => {
    const names = await caches.keys();
    return Promise.all(names.map(async name => [name, (await (await caches.open(name)).keys()).length]));
  });
  // The release's worker has stored every file, taken over, and removed the last copy.
  const settled = async (page, release) => {
    for (let tries = 0; tries < 150; tries++) {
      const done = await page.evaluate(async release => {
        const names = (await caches.keys()).filter(name => name.startsWith('wds-'));
        const worker = navigator.serviceWorker.controller;
        return names.length === 1 && names[0] === 'wds-' + release && !!worker && worker.scriptURL.endsWith('sw.js') &&
          (await navigator.serviceWorker.getRegistration()).active === worker && !(await navigator.serviceWorker.getRegistration()).installing;
      }, release).catch(() => false);
      if (done) return;
      await page.waitForTimeout(200);
    }
    throw new Error('The ' + release + ' offline copy did not settle: ' + JSON.stringify(await stored(page)));
  };
  try {
    await build(path.join(out, 'r1'), 'r1');
    await build(path.join(out, 'r2'), 'r2');
    const site = path.join(out, 'site');
    await publish(path.join(out, 'r1'), site);
    stop = await serveAt(site, port);
    const page = await context.newPage();
    await page.goto(url);
    await page.locator('#site-passcode').waitFor();
    await settled(page, 'r1');
    assert.ok((await stored(page))[0][1] > 40, 'the whole release is stored: ' + JSON.stringify(await stored(page)));

    await page.goto(url + '&check=offline-copy');
    await page.locator('#site-passcode').waitFor();
    assert.ok(await page.evaluate(async () => (await fetch('release.json', { cache: 'no-store' })).ok));
    const cachedURLs = await page.evaluate(async () => (await (await caches.open('wds-r1')).keys()).map(request => request.url));
    assert.ok(cachedURLs.every(url => !/check=|release\.json/.test(url)), 'the cache only contains release files');

    await page.evaluate(() => caches.open('other-app').then(() => true));
    // Offline on the second open: the stored copy opens.
    await stop(); stop = null;
    await page.reload();
    await page.locator('#site-passcode').waitFor();

    // A release goes live; the device opens the app online once.
    await publish(path.join(out, 'r2'), site);
    stop = await serveAt(site, port);
    await page.reload();
    await settled(page, 'r2');
    assert.ok(await page.evaluate(() => caches.has('other-app')), 'a release only retires Worship Duty caches');
    await stop(); stop = null;
    await page.reload();
    await page.locator('#site-passcode').waitFor();
    assert.match(await page.evaluate(() => document.querySelector('script[type="module"]').src), /v=r2/);
  } finally {
    await context.close();
    if (stop) await stop();
    await fs.rm(out, { recursive: true, force: true });
  }
});

test('a release that cannot be stored whole leaves the last offline copy in charge', async () => {
  const out = await fs.mkdtemp(path.join(os.tmpdir(), 'wds-partial-'));
  const port = await freePort();
  const context = await browser.newContext({ viewport: PHONE, serviceWorkers: 'allow', reducedMotion: 'reduce' });
  let stop = null;
  const caches = page => page.evaluate(async () => (await caches.keys()).sort());
  try {
    await build(path.join(out, 'r1'), 'r1');
    await build(path.join(out, 'r2'), 'r2');
    const site = path.join(out, 'site');
    await publish(path.join(out, 'r1'), site);
    stop = await serveAt(site, port);
    const page = await context.newPage();
    await page.goto('http://localhost:' + port + '/?today=' + TODAY);
    await page.locator('#site-passcode').waitFor();
    for (let tries = 0; ; tries++) {
      const ready = await page.evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration();
        return (await caches.keys()).join() === 'wds-r1' && !!registration && !!registration.active && !registration.installing &&
          navigator.serviceWorker.controller === registration.active;
      });
      if (ready) break;
      assert.ok(tries < 150, 'the r1 offline copy did not settle');
      await page.waitForTimeout(200);
    }

    // r2 goes live, but one of its files does not load on this phone.
    await stop(); stop = null;
    await publish(path.join(out, 'r2'), site);
    await fs.rm(path.join(site, 'app', 'lib', 'reasons.js'));
    stop = await serveAt(site, port);
    const failed = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      try { await registration.update(); } catch (_error) { /* the install fails */ }
      for (let tries = 0; tries < 100 && registration.installing; tries++) await new Promise(resolve => setTimeout(resolve, 100));
      return !registration.waiting && registration.active.scriptURL.endsWith('sw.js');
    });
    assert.ok(failed, 'the r2 worker did not take over');
    assert.deepEqual(await caches(page), ['wds-r1'], 'the r1 copy stays, and no half copy is kept');

    // Offline, the r1 copy still opens.
    await stop(); stop = null;
    await page.reload();
    await page.locator('#site-passcode').waitFor();
  } finally {
    await context.close();
    if (stop) await stop();
    await fs.rm(out, { recursive: true, force: true });
  }
});

test('"The app was updated" shows on a page left open across a release, not on the first open of the new one', async () => {
  const out = await fs.mkdtemp(path.join(os.tmpdir(), 'wds-banner-'));
  const port = await freePort();
  const context = await browser.newContext({ viewport: PHONE, serviceWorkers: 'allow', reducedMotion: 'reduce', timezoneId: 'America/Los_Angeles' });
  let stop = null;
  // That release's worker has stored it, taken over the page, and removed the last copy.
  const settled = async (page, release) => {
    for (let tries = 0; tries < 150; tries++) {
      const done = await page.evaluate(async release => {
        const names = await caches.keys();
        const registration = await navigator.serviceWorker.getRegistration();
        return names.length === 1 && names[0] === 'wds-' + release && !!navigator.serviceWorker.controller &&
          !!registration && registration.active === navigator.serviceWorker.controller && !registration.installing;
      }, release).catch(() => false);
      if (done) return;
      await page.waitForTimeout(200);
    }
    throw new Error('The ' + release + ' worker did not take over.');
  };
  const updated = page => page.locator('#banners .banner', { hasText: 'The app was updated.' });
  try {
    for (const release of ['r1', 'r2', 'r3']) await build(path.join(out, release), release);
    const site = path.join(out, 'site');
    await publish(path.join(out, 'r1'), site);
    stop = await serveAt(site, port);
    const page = await context.newPage();
    await page.clock.setSystemTime(new Date(NOW));
    await page.goto('http://localhost:' + port + '/?today=' + TODAY);
    await unlock(page);
    await signIn(page, 'S. Naomi');
    await settled(page, 'r1');
    // The app opens again, now under the r1 worker.
    await page.reload();
    await page.locator('nav.tabs:not([hidden])').waitFor();

    // A release goes live while the page is open: its worker takes over a page of the last release.
    await publish(path.join(out, 'r2'), site);
    await page.evaluate(() => navigator.serviceWorker.getRegistration().then(registration => registration.update()));
    await updated(page).waitFor();

    // The first open after a release loads the new page, then the new worker takes over.
    await publish(path.join(out, 'r3'), site);
    await page.reload();
    await page.locator('nav.tabs:not([hidden])').waitFor();
    assert.match(await page.evaluate(() => document.querySelector('script[type="module"]').src), /v=r3/);
    await settled(page, 'r3');
    await page.waitForTimeout(500);
    assert.equal(await updated(page).count(), 0, 'the page already runs the new release');
  } finally {
    await context.close();
    if (stop) await stop();
    await fs.rm(out, { recursive: true, force: true });
  }
});

/* ---- the dev server ---- */

test('the dev server serves only the app, inside its folder, and survives a bad address', async () => {
  const get = async address => (await fetch(server.url + address)).status;
  assert.equal(await get('/'), 200);
  assert.equal(await get('/app/main.js'), 200);
  assert.equal(await get('/tests/fake/fixture.js'), 200);
  for (const address of ['/.git/config', '/functions/index.js', '/package.json', '/app/package.json', '/.claude/settings.json', '/app/../.git/config']) {
    assert.equal(await get(address), 404, address);
  }
  assert.equal(await get('/%E0%A4%A'), 400);
  assert.equal(await get('/..%2f' + path.basename(repo) + '-secret/token.txt'), 403);
  assert.equal(await get('/index.html'), 200, 'still serving after a bad address');
});
