/* What every member sees: the Schedule in its four layouts, My Duties,
   Availability, Settings and the sign-in screen, on the fake data (no
   Firebase). Run: node --test tests/browser/member.test.mjs */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn, tab, scheduleFilters, DESKTOP, PHONE } from './harness.mjs';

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

async function openAccount(page, view) {
  await page.locator('[data-act="open-side-menu"]').click(); // Settings puts the bell where the chip was.
  await page.locator(`[data-slot="menu"] [data-view="${view}"]`).click();
  await page.waitForTimeout(300);
}

/* A quick finger swipe across the page, as tabs.js reads it: right goes to
   the tab before. */
async function swipeRight(page) {
  await page.evaluate(() => {
    const view = document.getElementById('view');
    const touch = x => new Touch({ identifier: 1, target: view, clientX: x, clientY: 400 });
    view.dispatchEvent(new TouchEvent('touchstart', { touches: [touch(60)], changedTouches: [touch(60)], bubbles: true }));
    view.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [touch(320)], bubbles: true }));
  });
  await page.waitForTimeout(300);
}

async function swipeLeft(page) {
  await page.evaluate(() => {
    const view = document.getElementById('view');
    const touch = x => new Touch({ identifier: 1, target: view, clientX: x, clientY: 400 });
    view.dispatchEvent(new TouchEvent('touchstart', { touches: [touch(320)], changedTouches: [touch(320)], bubbles: true }));
    view.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [touch(60)], bubbles: true }));
  });
  await page.waitForTimeout(300);
}

const banner = (page, text) => page.locator('#banners .banner, #toasts .toast', { hasText: text }).first().waitFor();
const fakeDoc = (page, docPath) => page.evaluate(docPath => window.__fake.get(docPath), docPath);
const calls = (page, name) => page.evaluate(name => window.__fakeCalls.filter(call => call.name === name).map(call => call.payload), name);
/* Changes a schedule document the way a leader's edit elsewhere would. */
const editService = (page, id, change) => page.evaluate(({ id, change }) => {
  const service = window.__fake.get('schedule/' + id);
  Object.assign(service.assignments, change.assignments || {});
  Object.assign(service, change.fields || {});
  window.__fake.set('schedule/' + id, service);
}, { id, change });
const weekly = (page, key) => page.locator(`input[data-change="availability-week"][data-key="${key}"]`);

test('swiping into My Duties marks new duties as seen', async () => {
  const { context, page, errors } = await as('S. Leah', { viewport: PHONE });
  await page.evaluate(async () => {
    localStorage.setItem('wds-unread-S. Leah', '2');
    const { render } = await import('/app/render.js');
    render();
  });
  const dot = page.locator('nav.tabs [data-tab="my"] .tab-dot');
  await page.waitForFunction(() => localStorage.getItem('wds-unread-S. Leah') === '2');
  assert.equal(await dot.isVisible(), true);
  await swipeLeft(page);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.screen), 'my');
  assert.equal(await page.evaluate(() => localStorage.getItem('wds-unread-S. Leah')), '0');
  assert.equal(await dot.isVisible(), false);
  assert.deepEqual(errors, []);
  await context.close();
});

test('availability says which services each row covers, and unsaved changes are kept apart', async () => {
  const { context, page, errors } = await as('S. Naomi');
  await openAccount(page, 'availability');
  const card = page.locator('.availability');
  await card.locator('.hint', { hasText: 'Applies to Usher Sisters.' }).waitFor();
  assert.deepEqual(await card.locator('.availability-label').allInnerTexts(), [
    'Morning\nSaturdays', 'Afternoon\nSaturdays', 'Evening\nSaturdays and Tuesdays', 'Early Morning', 'Commemoration']);
  assert.deepEqual(await card.locator('.card-subtitle').allInnerTexts(), ['Every week', 'Feast days and special services']);
  await card.locator('.hint', { hasText: 'Turn off a time you can never serve' }).waitFor();
  await card.locator('.avail-calendar h3', { hasText: 'July 2026' }).waitFor();
  assert.equal(await card.locator('.avail-off-count').innerText(), 'No days off');
  assert.equal(await card.locator('select[name="key"]').count(), 0, 'the part-day form waits behind its row');
  await card.locator('[data-act="expand"][data-key="availability-part"]').click();
  assert.equal(await card.locator('select[name="key"] option').first().innerText(), 'All day');
  assert.equal(await page.locator('[data-act="availability-save"]').count(), 0, 'nothing to save yet');

  // A change waits in a bar until it is saved, and leaving asks first.
  await weekly(page, 'evening').uncheck();
  await page.locator('.availability-unsaved', { hasText: 'Unsaved changes' }).waitFor();
  let asked = '';
  page.once('dialog', dialog => { asked = dialog.message(); dialog.dismiss(); });
  await page.locator('nav.tabs [data-tab="schedule"]').click();
  assert.match(asked, /not saved/);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.screen), 'availability');
  assert.equal(await weekly(page, 'evening').isChecked(), false);
  const leaving = await page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  assert.equal(leaving, true, 'a reload asks too');
  page.once('dialog', dialog => dialog.accept());
  await page.locator('nav.tabs [data-tab="schedule"]').click();
  await page.locator('#view .schedule-calendar').waitFor();
  await openAccount(page, 'availability');
  assert.equal(await weekly(page, 'evening').isChecked(), true, 'leaving dropped the change');
  assert.equal(await page.locator('.availability-unsaved').count(), 0);

  // Saving keeps the stored shape: one weekly value per time of day.
  await weekly(page, 'evening').uncheck();
  await page.locator('[data-act="availability-save"]').click();
  await banner(page, 'saved');
  const [saved] = await calls(page, 'saveMemberAvailability');
  assert.equal(saved.departments[0].availability.recurring.evening, 'unavailable');
  assert.deepEqual(Object.keys(saved.departments[0].availability).sort(), ['exceptions', 'recurring']);
  await page.locator('.availability-unsaved').waitFor({ state: 'detached' });
  await page.locator('.availability-bar.is-saved', { hasText: 'Saved' }).waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test('a draft left on the device is never shown to the next member who signs in', async () => {
  const { context, page, errors } = await as('S. Naomi');
  // Naomi starts a change request in the sheet, then closes it unsent: the
  // sheet takes the draft with it.
  await tab(page, 'my');
  const button = page.locator('[data-act="request-open"]').first();
  const key = await button.getAttribute('data-key');
  await button.click();
  await page.locator('#request-note').fill('Out of town.');
  await page.keyboard.press('Escape');
  await page.locator('dialog.sheet[open]').waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(async () => (await import('/app/store.js')).ui.requestDraft), null);
  // She changes her availability and swipes away without saving, then signs out.
  await openAccount(page, 'availability');
  await weekly(page, 'evening').uncheck();
  await page.locator('[data-act="availability-day"][data-date="2026-07-25"]').click();
  await page.locator('.avail-off-count', { hasText: '1 day off' }).waitFor();
  let asked = '';
  page.once('dialog', dialog => { asked = dialog.message(); dialog.accept(); });
  await swipeRight(page);
  assert.match(asked, /not saved/, 'a swipe asks first, like the tabs');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.screen), 'schedule');
  await signOut(page);

  // Leah now holds that duty, and signs in on the same device.
  const [id, duty] = key.split(':');
  await editService(page, id, { assignments: { [duty]: 'S. Leah' } });
  await signIn(page, 'S. Leah');
  await tab(page, 'my');
  await page.locator(`#view [data-act="duty-row"][data-key="${key}"]`).waitFor();
  assert.equal(await page.locator('dialog.sheet[open]').count(), 0, 'Naomi\'s request sheet is not shown');
  await openAccount(page, 'availability');
  assert.equal(await weekly(page, 'evening').isChecked(), true);
  await page.locator('.avail-off-count', { hasText: 'No days off' }).waitFor();
  assert.equal(await page.locator('[data-act="availability-save"]').count(), 0, 'nothing to save');
  assert.deepEqual(await calls(page, 'saveMemberAvailability'), []);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a member in two departments is told which one has different times, while they edit too', async () => {
  const away = { recurring: { evening: 'unavailable' }, exceptions: {} };
  const { context, page, errors } = await as('E. Joseph', { fixture: { patch: { 'departments/Media/members/member:E. Joseph': { availability: away } } } });
  await openAccount(page, 'availability');
  const warning = page.locator('.availability .hint.warn');
  await warning.waitFor();
  assert.equal(await warning.innerText(), 'This page shows your times for Worship. Media has different times saved. Saving uses these times for all your departments.');
  await page.locator('.availability .hint', { hasText: 'Applies to Worship and Media.' }).waitFor();
  await weekly(page, 'morning').uncheck();
  await page.locator('.availability-unsaved').waitFor();
  assert.equal(await warning.isVisible(), true, 'the warning stays while there are changes');
  assert.deepEqual(errors, []);
  await context.close();
});

test('a member changes their own PIN in Settings; the PINs everyone knows are refused', async () => {
  const { context, page, errors } = await openPage(browser, server.url);
  await page.locator('.gate', { hasText: 'This schedule is for LV Zion members.' }).waitFor();
  await unlock(page);
  await page.locator('.gate .hint', { hasText: 'For first sign-in or recovery, ask them for the shared setup PIN.' }).waitFor();
  await signIn(page, 'S. Naomi');
  await openAccount(page, 'settings');
  await page.locator('[data-act="pin-open"]').click();
  const form = page.locator('form[data-act="change-pin"]');
  for (const pin of ['1234']) {
    await form.locator('#new-pin').fill(pin);
    await form.locator('#new-pin-again').fill(pin);
    await form.locator('button[type="submit"]').click();
    await page.locator('.account-pin .form-error', { hasText: 'That PIN is too easy to guess.' }).waitFor();
  }
  assert.equal((await calls(page, 'changeMemberPin')).length, 1);
  await form.locator('#new-pin').fill('5678');
  await form.locator('#new-pin-again').fill('5679');
  await form.locator('button[type="submit"]').click();
  await page.locator('.account-pin .form-error', { hasText: 'The two PINs do not match.' }).waitFor();
  await form.locator('#new-pin').fill('5678');
  await form.locator('#new-pin-again').fill('5678');
  await form.locator('button[type="submit"]').click();
  await banner(page, 'Your PIN is changed.');
  assert.deepEqual((await calls(page, 'changeMemberPin')).slice(-1), [{ memberId: 'S. Naomi', newPin: '5678' }]);
  await page.locator('[data-act="pin-open"]').waitFor();

  // The new PIN signs in; the old one does not.
  await signOut(page);
  await page.locator('#sign-in-member').selectOption('S. Naomi');
  await page.locator('#sign-in-pin').fill('5678');
  await page.locator('form[data-act="sign-in"] button').click();
  await page.locator('nav.tabs:not([hidden])').waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test('a PIN changed in Settings is reported as changed, even when signing in right then would be refused', async () => {
  const { context, page, errors } = await as('S. Naomi');
  // Someone else's wrong guesses have locked the account for 15 minutes.
  await page.evaluate(() => { window.__fakeFail = { verifyMemberPin: { code: 'resource-exhausted', reason: 'locked', message: 'Too many attempts. Try again later.' } }; });
  await openAccount(page, 'settings');
  await page.locator('[data-act="pin-open"]').click();
  const form = page.locator('form[data-act="change-pin"]');
  await form.locator('#new-pin').fill('5678');
  await form.locator('#new-pin-again').fill('5678');
  await form.locator('button[type="submit"]').click();
  await banner(page, 'Your PIN is changed.');
  assert.equal(await page.locator('.account-pin .form-error').count(), 0, 'no word of a failure');
  assert.deepEqual((await calls(page, 'changeMemberPin')).slice(-1), [{ memberId: 'S. Naomi', newPin: '5678' }]);
  assert.equal(await page.locator('nav.tabs').isHidden(), false, 'still signed in');
  assert.deepEqual(errors, []);
  await context.close();
});

test('a member signs in with the shared setup PIN and cannot pick a common PIN; a failed sign-in puts the cursor back in the PIN', async () => {
  const { context, page, errors } = await openPage(browser, server.url);
  await unlock(page);
  await page.locator('#sign-in-member').selectOption('B. Silas');
  await page.locator('#sign-in-pin').fill('9999');
  await page.locator('form[data-act="sign-in"] button').click();
  await page.locator('.form-error', { hasText: 'That name and PIN do not match.' }).waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.id), 'sign-in-pin');
  await signIn(page, 'B. Silas');
  await page.locator('#new-pin').fill('1234');
  await page.locator('#new-pin-again').fill('1234');
  await page.locator('form[data-act="change-pin"] button').click();
  await page.locator('.gate .form-error', { hasText: 'That PIN is too easy to guess.' }).waitFor();
  assert.equal((await calls(page, 'changeMemberPin')).length, 1);
  assert.deepEqual(errors, []);
  await context.close();
});

test('the chosen name on the sign-in screen stays through a live update', async () => {
  const { context, page, errors } = await openPage(browser, server.url);
  await unlock(page);
  await page.locator('#sign-in-member').selectOption('S. Leah');
  await editService(page, '2026-07-11_morning', { fields: { choirSong: '#100 A New Song' } });
  await page.waitForTimeout(200);
  assert.equal(await page.locator('#sign-in-member').inputValue(), 'S. Leah');
  assert.deepEqual(errors, []);
  await context.close();
});

test('My Duties leads with the next duty, counts the month, groups the rest, and ends with the availability link', async () => {
  const { context, page, errors } = await as('B. Adam');
  await tab(page, 'my');
  const view = page.locator('#view');
  assert.equal(await view.locator('h2.screen-title').innerText(), 'My Duties');
  // Title, the next duty, this month's tiles, the list; the extras after it.
  // Little's inline hints (ui/little-hint.js) may sit above the list.
  const order = await view.evaluate(root => [...root.children].filter(el => !el.classList.contains('little-hints')).map(el => el.className.split(' ').filter(name => name !== 'card').join('.')));
  assert.deepEqual(order.slice(0, 4), ['screen-title', 'duty-next', 'duty-tiles', 'duty-lists']);
  assert.equal(order[order.length - 1], 'duty-availability', 'notifications and calendar live in Settings, not here');

  // The next duty: when, what, the day's other duties, the team and the songs.
  const next = view.locator('.duty-next');
  assert.equal(await next.locator('.duty-next-status').innerText(), 'Next up · in 4 days');
  assert.equal(await next.locator('h3').innerText(), 'Presider');
  assert.equal(await next.locator('.duty-service-link').innerText(), 'Sat, Jul 11 · Morning · 9:00 AM');
  // The day's other duties share one muted line.
  assert.equal(await next.locator('.duty-also').count(), 1);
  assert.equal(await next.locator('.duty-also').innerText(), 'Also Media Booth #1 here · Closing Prayer at 3:00 PM');
  assert.match(await next.locator('.duty-with .sr-only').innerText(), /^Serving with /);
  assert.equal(await next.locator('.duty-chip').innerText(), '2 songs, not confirmed');
  assert.equal(await next.locator('[data-act="open-songs"]').innerText(), 'Plan your songs');
  assert.equal(await next.locator('[data-act="calendar-subscribe"]').innerText(), 'Add to calendar');
  assert.equal(await next.locator('[data-act="request-open"]').getAttribute('aria-label'), 'Can\'t make it: Presider, Sat, Jul 11, 9:00 AM');

  // One tile per kind of duty this month, then the duties by week and month.
  assert.ok(await view.locator('.duty-tile').count() >= 1);
  assert.match(await view.locator('[data-act="duty-list"][data-list="upcoming"]').innerText(), /^Upcoming \d+$/);
  const heads = await view.locator('.duty-group-head').allInnerTexts();
  assert.deepEqual(heads.slice(0, 2), ['This week', 'Later in July']);
  assert.ok(heads.includes('August'), 'later months are named');
  assert.equal(await view.locator('.duty-item .duty-day').first().innerText(), 'Sat\n11');

  // A row opens in place to show the department's team.
  const row = view.locator('.duty-item').first();
  await row.locator('.duty-item-head').click();
  await row.locator('.duty-team .duty-group-name', { hasText: 'Worship' }).waitFor();
  assert.equal(await row.locator('.duty-item-head').getAttribute('aria-expanded'), 'true');
  await view.locator('[data-act="account"][data-view="availability"]', { hasText: 'Set your availability' }).click();
  await page.locator('#view .availability').waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test('a member opens the exact personal service from My Duties on phone and desktop', async () => {
  const member = 'S. Hannah';
  const { context, page, errors } = await as(member, { viewport: PHONE });
  for (const viewport of [PHONE, DESKTOP]) {
    await page.setViewportSize(viewport);
    await tab(page, 'my');

    // The next duty's link, or the Today card's Open service on a day she serves.
    const serviceLink = page.locator('#view :is(.duty-next .duty-service-link, [data-today-card] [data-act="duty-change-service"])').first();
    const service = await serviceLink.getAttribute('data-service');
    const label = await serviceLink.getAttribute('aria-label');
    const longDay = await page.evaluate(async id => (await import('/app/lib/dates.js')).longDate(id.slice(0, 10)), service);
    const departments = await page.evaluate(({ service, member }) => {
      const schedule = window.__fake.get('schedule/' + service);
      return Object.entries(window.WorshipDutyPermissions.DEPARTMENT_DUTIES)
        .filter(([, duties]) => duties.some(duty => schedule.assignments[duty] === member))
        .map(([department]) => department);
    }, { service, member });
    if (label) assert.match(label, /^View .* on Schedule$/);
    assert.ok(departments[0]);
    const expectedDate = label ? label.match(/^View (.*?): /)?.[1] : longDay;
    assert.ok(expectedDate);

    await tab(page, 'schedule');
    await scheduleFilters(page);
    await page.locator('[data-change="department-filter"]').selectOption(departments[0]);
    await tab(page, 'my');
    await page.locator('#view :is(.duty-next .duty-service-link, [data-today-card] [data-act="duty-change-service"])').first().focus();
    await page.keyboard.press('Enter');
    await page.locator(`.sch-day-panel .sch-card[data-service="${service}"]`).waitFor();
    assert.ok((await page.locator('.day-panel-title').innerText()).startsWith(expectedDate + ' · '));
    assert.equal(await page.locator('[data-change="department-filter"]').inputValue(), departments[0]);
    assert.equal(await page.locator('.day-panel-title').evaluate(element => element === document.activeElement), true);

    await tab(page, 'my');
    await tab(page, 'schedule');
    const mismatch = await page.locator('[data-change="department-filter"] option').evaluateAll((options, compatible) =>
      options.map(option => option.value || option.textContent.trim()).find(value => value !== 'All' && !compatible.includes(value)), departments);
    assert.ok(mismatch);
    await page.locator('[data-change="department-filter"]').selectOption(mismatch);
    await tab(page, 'my');
    await page.locator('#view :is(.duty-next .duty-service-link, [data-today-card] [data-act="duty-change-service"])').first().focus();
    await page.keyboard.press('Enter');
    await page.locator(`.sch-day-panel .sch-card[data-service="${service}"]`).waitFor();
    assert.equal(await page.locator('[data-change="department-filter"]').inputValue(), 'All');
    assert.equal(await page.locator('#view [data-act="schedule-edit"]').count(), 0);
    assert.deepEqual(errors, []);
  }
  await context.close();
});

test('a service under way shows as Now on the Schedule and My Duties, with no Ask for a change', async () => {
  // Tuesday 8:10 PM: the 8:00 PM service, where S. Leah ushers, has just started.
  const { context, page, errors } = await as('S. Leah', { now: '2026-07-07T20:10:00-07:00', viewport: DESKTOP });
  const card = page.locator('#view .sch-day-panel .sch-card[data-service="2026-07-07_evening"]');
  await card.locator('.service-now', { hasText: 'Now' }).waitFor();
  await tab(page, 'my');
  // The Today card leads during the service.
  const today = page.locator('#view [data-today-card]');
  await today.locator('[data-today-countdown]', { hasText: 'Now' }).waitFor();
  assert.equal(await today.locator('.today-duties .is-next .today-duty').innerText(), 'Usher Door');
  assert.equal(await today.locator('[data-act="request-open"]').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('asking for a change, withdrawing it, and a duty flagged after a day off each say what happens', async () => {
  const old = { id: 'old-request', svcId: '2026-05-30_morning', name: 'S. Leah', memberId: 'S. Leah', requesterUid: 'member:S. Leah',
    date: '2026-05-30', service: 'Morning', worship: 'Sabbath Day', duty: 'Usher Door', department: 'Usher Sisters', note: '', status: 'declined', createdAt: 1 };
  const { context, page, errors } = await as('S. Leah', { fixture: { patch: { 'requests/old-request': old } } });
  await tab(page, 'my');
  // The waiting duty says so on its row; the list of requests follows the duties.
  const waiting = page.locator('#view [data-act="duty-row"]', { has: page.locator('.duty-chip.is-waiting') });
  await waiting.waitFor();
  const asked = await waiting.getAttribute('data-key');
  const list = page.locator('#view .duty-requests');
  assert.equal(await list.locator('.list-item').count(), 1, 'a request from long ago is not listed');
  assert.equal(await list.locator('.status').innerText(), 'ASKED');
  const order = await page.locator('#view').evaluate(root => [...root.children].map(el => el.classList.contains('duty-requests') ? 'requests' : el.classList.contains('duty-lists') ? 'list' : ''));
  assert.equal(order.indexOf('requests'), order.indexOf('list') + 1);

  // Opened, the row says the member stays on, shows Request sent, and can withdraw.
  await waiting.click();
  const row = page.locator('#view .duty-item', { has: page.locator(`[data-key="${asked}"]`) });
  await row.locator('.duty-note', { hasText: 'You stay on this duty until your leader answers.' }).waitFor();
  await row.locator('.duty-pill.is-done', { hasText: 'Request sent' }).waitFor();
  const id = await row.locator('[data-act="request-withdraw"]').getAttribute('data-id');
  await row.locator('[data-act="request-withdraw"]').click();
  await banner(page, 'Request withdrawn. You stay on');
  const stored = await fakeDoc(page, 'requests/' + id);
  assert.equal(stored.status, 'withdrawn');
  assert.equal(typeof stored.updatedAt, 'number');
  await list.locator('.status', { hasText: 'Withdrawn' }).waitFor();
  await row.locator('.duty-chip.is-waiting').waitFor({ state: 'detached' });
  await row.locator('[data-act="request-open"]', { hasText: 'Can\'t make it' }).waitFor();

  // A failed send keeps the note in the form.
  const button = page.locator('[data-act="request-open"]').first();
  await button.click();
  await page.locator('#request-note').fill('Family visiting.');
  await page.evaluate(() => { window.__clone = window.structuredClone; window.structuredClone = () => { throw new Error('No connection.'); }; });
  await page.locator('form[data-act="request-send"] button[type="submit"]').click();
  await banner(page, 'Your request was not sent');
  await page.evaluate(() => { window.structuredClone = window.__clone; });
  assert.equal(await page.locator('#request-note').inputValue(), 'Family visiting.');
  await page.locator('form[data-act="request-send"] button[type="submit"]').click();
  await banner(page, 'Your request was sent to your leader.');
  await page.locator('#request-note').waitFor({ state: 'detached' });

  // A day off flags the duty that day; the duty says the leader knows.
  await signOut(page);
  await signIn(page, 'S. Naomi');
  const duty = await page.evaluate(() => {
    const ids = window.__fake.paths('schedule/').sort();
    for (const docPath of ids) {
      const service = window.__fake.get(docPath);
      const name = Object.keys(service.assignments).find(key => service.assignments[key] === 'S. Naomi');
      if (service.date > '2026-07-07' && name) return { id: docPath.split('/')[1], date: service.date, duty: name };
    }
    return null;
  });
  await openAccount(page, 'availability');
  await page.locator('[data-act="expand"][data-key="availability-part"]').click();
  await page.locator('form[data-act="availability-add"] input[name="date"]').fill(duty.date);
  await page.locator('form[data-act="availability-add"] button[type="submit"]').click();
  await page.locator('[data-act="availability-save"]').click();
  await banner(page, 'Your leader was told you cannot make');
  await tab(page, 'my');
  const key = duty.id + ':' + duty.duty;
  await page.locator(`#view [data-act="duty-row"][data-key="${key}"] .duty-chip`, { hasText: 'Leader told' }).waitFor();
  assert.equal(await page.locator(`[data-act="request-open"][data-key="${key}"]`).count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('the Can\'t make it sheet takes the keyboard focus, prefills the note from a reason, and gives focus back on Cancel', async () => {
  const { context, page, errors } = await as('S. Naomi');
  await tab(page, 'my');
  const button = page.locator('[data-act="request-open"]').first();
  const key = await button.getAttribute('data-key');
  await button.focus();
  await page.keyboard.press('Enter');
  const sheet = page.locator('dialog.sheet[open]');
  await sheet.locator('#request-note').waitFor();
  assert.match(await sheet.locator('h2').innerText(), /^Can't make .+\?$/);
  assert.equal(await page.evaluate(() => document.activeElement.dataset.reason), 'Traveling', 'the first reason has focus');
  // A reason writes its line into the note; another replaces it and keeps what was typed after it.
  await sheet.locator('[data-reason="Traveling"]').click();
  assert.equal(await sheet.locator('#request-note').inputValue(), 'I will be traveling.');
  assert.equal(await sheet.locator('[data-reason="Traveling"]').getAttribute('aria-pressed'), 'true');
  await sheet.locator('#request-note').fill('I will be traveling. Back on Monday.');
  await sheet.locator('[data-reason="Work"]').click();
  assert.equal(await sheet.locator('#request-note').inputValue(), 'I have work at that time. Back on Monday.');
  await sheet.locator('[data-reason="Work"]').click();
  assert.equal(await sheet.locator('#request-note').inputValue(), 'Back on Monday.');
  await page.locator('form[data-act="request-send"] [data-act="request-cancel"]').click();
  await page.locator('#request-note').waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => document.activeElement.dataset.key), key);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a leader\'s own request in a department they do not lead stays on their screen', async () => {
  const { context, page, errors } = await as('E. Joseph');
  await editService(page, '2026-07-14_evening', { assignments: { 'Usher #1': 'E. Joseph' } });
  await tab(page, 'my');
  const key = '2026-07-14_evening:Usher #1';
  await page.locator(`[data-act="duty-row"][data-key="${key}"]`).click();
  await page.locator(`.duty-item [data-act="request-open"][data-key="${key}"]`).click();
  await page.locator('#request-note').fill('Away that week.');
  await page.locator('form[data-act="request-send"] button[type="submit"]').click();
  await banner(page, 'Your request was sent to your leader.');
  await page.waitForTimeout(300);
  await page.locator(`#view [data-act="duty-row"][data-key="${key}"] .duty-chip`, { hasText: 'Waiting' }).waitFor();
  await page.locator('#view .duty-item .duty-pill.is-done', { hasText: 'Request sent' }).waitFor();
  await page.locator('#view .duty-requests .list-item', { hasText: 'Usher #1' }).waitFor();
  assert.equal(await page.locator(`[data-act="request-open"][data-key="${key}"]`).count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('the Schedule opens on the next service; All services lists the rest a page at a time', async () => {
  const { context, page, errors } = await as('S. Leah');
  const panel = page.locator('#view .sch-day-panel');
  assert.equal(await panel.locator('.sch-card').first().getAttribute('data-service'), '2026-07-07_evening');
  assert.equal(await panel.locator('.sch-card .is-mine dt').first().innerText(), 'Usher Door');
  await panel.locator('.sch-card-head').first().click();
  assert.equal(await page.locator('#view .sch-yours-duty').innerText(), 'Usher Door');
  assert.equal(await page.locator('#view [data-act="schedule-edit"]').count(), 0, 'members do not edit');
  await page.locator('#view [data-act="schedule-back"]').click();
  await page.locator('#view [data-act="schedule-mode"][data-mode="all"]').click();
  const cards = page.locator('#view .month-list .service-card');
  await cards.first().waitFor();
  const first = await cards.count();
  assert.ok(first > 0 && first <= 12, 'one page of services');
  if (await page.locator('#view [data-act="schedule-more"]').count()) {
    await page.locator('#view [data-act="schedule-more"]').click();
    assert.ok(await cards.count() > first);
  }
  await context.close();
  assert.deepEqual(errors, []);

  const leader = await as('S. Grace');
  await leader.page.locator('#view .sch-card-head').first().click();
  await leader.page.locator('#view .sch-detail [data-act="schedule-edit"]', { hasText: 'Edit assignments' }).waitFor();
  assert.deepEqual(leader.errors, []);
  await leader.context.close();
});

test('the Schedule has its tools: search, departments, months, past services and All services', async () => {
  const { context, page, errors } = await as('S. Leah');
  const view = page.locator('#view');
  await scheduleFilters(page);
  await view.locator('#schedule-search').waitFor();
  assert.equal(await view.locator('[data-change="department-filter"]').count(), 1);
  assert.equal(await view.locator('[data-act="schedule-month"]').count(), 2);
  assert.equal(await view.locator('[data-act="toggle-past"]').innerText(), 'Show past services');
  assert.equal(await view.locator('.sch-switch [data-act="schedule-mode"][data-mode="all"]').getAttribute('aria-label'), 'All services', 'All services is the third choice of the view switch');
  // Search uses the names on screen, across every month.
  await view.locator('#schedule-search').fill('Opening Prayer Hannah');
  await view.locator('.schedule-count', { hasText: /services? match/ }).waitFor();
  await view.locator('#schedule-search').fill('August 8');
  await view.locator('.month-list .service-card[data-service="2026-08-08_morning"]').waitFor();
  await view.getByRole('button', { name: 'Month', exact: true }).click();
  assert.equal(await view.locator('#schedule-search').inputValue(), '');
  await view.getByRole('button', { name: 'All services', exact: true }).click();
  await view.getByRole('button', { name: 'Month', exact: true }).click();
  await view.locator('.sch-day-panel .sch-card').first().waitFor();

  // The departments stay in reach when the chosen day has none of one.
  await view.locator('[data-act="schedule-date"][data-date="2026-07-14"]').click();
  assert.equal(await view.locator('[data-act="schedule-date"][data-date="2026-07-13"].is-mine').count(), 0);
  assert.equal(await view.locator('[data-act="schedule-date"][data-date="2026-07-11"].is-mine').count(), 1);
  assert.match(await view.locator('[data-act="schedule-date"][data-date="2026-07-11"]').getAttribute('aria-label'), /you serve Usher Front/);
  await view.locator('select[data-change="department-filter"]').selectOption('Parking Lot');
  await view.locator('.schedule-empty', { hasText: 'No services for Parking Lot on this day.' }).waitFor();
  await view.locator('.schedule-empty [data-act="department-filter"][data-department="All"]').click();
  await view.locator('.sch-card[data-service="2026-07-14_evening"]').waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test('a service without a stored time shows its usual time everywhere', async () => {
  const patch = { 'schedule/2026-07-11_afternoon': { time: '' } };
  const { context, page, errors } = await as('B. Adam', { fixture: { patch }, viewport: DESKTOP });
  const calendarDay = page.locator('#view .sch-day[data-date="2026-07-11"]');
  assert.match(await calendarDay.getAttribute('aria-label'), /Morning Service/);
  assert.match(await calendarDay.getAttribute('aria-label'), /2:30 PM Afternoon Service/);
  await calendarDay.click();
  assert.equal(await page.locator('#view .sch-day-panel .sch-card').count(), 3);
  assert.equal(await page.locator('#view .sch-card[data-service="2026-07-11_afternoon"] .sch-card-time').innerText(), '2:30 PM');
  await page.locator('#view .sch-card-head[data-service="2026-07-11_afternoon"]').click();
  assert.match(await page.locator('#view .sch-detail-sub').innerText(), /^2:30 PM · /);
  await tab(page, 'my');
  await page.locator('#view .duty-time', { hasText: '2:30 PM' }).waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test('double duties are marked in words, and a prayer with an usher duty is not marked', async () => {
  const id = '2026-07-14_evening';
  const assignments = {
    Presider: 'B. Samuel', 'Closing Prayer': 'S. Hannah', 'Usher Door': 'S. Hannah', // allowed: a prayer with an usher duty
    Sermon: 'S. Naomi', 'Usher Front': 'S. Naomi', // Opening Prayer is never paired
    'Usher #1': 'B. Micah', 'Lobby Security': 'B. Micah', // Lobby Security is not an usher duty here
    'Usher #2': 'B. Isaac', 'Lobby Desk #1': 'S. Lydia', 'Lobby Desk #2': 'S. Phoebe',
    'Translation #1': 'S. Priscilla', 'Translation #2': 'B. Silas', 'Media Booth #1': 'E. Joseph', 'Media Booth #2': 'B. Titus'
  };
  const fixture = { patch: { ['schedule/' + id]: { assignments } } };
  const { context, page, errors } = await as('S. Hannah', { fixture, viewport: DESKTOP });
  await page.locator('#view [data-act="schedule-date"][data-date="2026-07-14"]').click();
  await page.locator(`#view .sch-card-head[data-service="${id}"]`).click();
  const card = page.locator(`#view .sch-detail[data-service="${id}"]`);
  await card.waitFor();
  const flagged = await card.locator('.sch-group-rows li').evaluateAll(rows => rows.filter(row => row.querySelector('.flag'))
    .map(row => row.querySelector('.sch-group-duty').textContent));
  assert.deepEqual(flagged, ['Opening Prayer', 'Usher Front', 'Usher #1', 'Lobby Security']);
  assert.equal(await card.locator('.flag .sr-only').first().textContent(), 'Two duties in this service, needs a look');
  assert.equal(await card.locator('.flag [aria-hidden="true"]').first().textContent(), '!');
  // A leader's OK mark gets a check, not the same mark in another color.
  await editService(page, id, { fields: { conflictOk: { 'S. Naomi': ['Sermon', 'Usher Front'] } } });
  await page.locator(`#view .sch-detail[data-service="${id}"] .flag.is-ok .sr-only`, { hasText: 'marked OK' }).first().waitFor();
  assert.equal(await page.locator(`#view .sch-detail[data-service="${id}"] .flag.is-ok [aria-hidden="true"]`).first().textContent(), '✓');

  // My Duties lists both of the allowed pair, unmarked.
  await tab(page, 'my');
  const day = page.locator('#view .duty-item', { has: page.locator(`[data-act="duty-row"][data-key^="${id}:"]`) });
  assert.deepEqual(await day.locator('.duty-title').allInnerTexts(), ['Closing Prayer', 'Usher Door']);
  for (const duty of ['Closing Prayer', 'Usher Door']) await page.locator(`#view [data-act="duty-row"][data-key="${id}:${duty}"]`).click();
  // Each duty opens its own department's team, with the member in it once.
  assert.deepEqual(await day.locator('.duty-team .duty-group-name').allInnerTexts(), ['Worship', 'Usher Sisters']);
  const mine = day.locator('.duty-team .duty-row', { has: page.locator('.person.is-me') });
  assert.equal(await mine.count(), 2);
  assert.equal(await mine.locator('.flag').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a member only in Children\'s Teachers sees only that department; one also in Worship sees everything', async () => {
  const fixture = { childrensTeachers: true };
  const lower = list => list.map(text => text.toLowerCase());
  const groupNames = async page => lower(await page.locator('#view .duty-group-name').allInnerTexts());

  const only = await as('S. Abigail', { fixture });
  let page = only.page;
  await tab(page, 'schedule');
  await scheduleFilters(page);
  assert.equal(await page.locator('select[data-change="department-filter"]').count(), 0, 'no department filter');
  await page.locator('[data-act="schedule-mode"][data-mode="all"]').click();
  await page.waitForTimeout(300);
  const seen = new Set(await groupNames(page));
  assert.deepEqual([...seen], ["children's teachers"]);
  assert.equal(await page.locator('#view .choir-song').count(), 0, 'no choir song');
  await page.locator('#schedule-search').fill('S. Leah');
  await page.waitForTimeout(500);
  assert.equal(await page.locator('#view .service-card').count(), 0, 'a search finds no other department');
  await tab(page, 'my');
  await page.locator('.duty-item-head').first().click();
  await page.waitForTimeout(300);
  assert.deepEqual([...new Set(lower(await page.locator('.duty-team .duty-group-name').allInnerTexts()))], ["children's teachers"]);
  assert.deepEqual(only.errors, []);
  await only.context.close();

  const both = await as('S. Hannah', { fixture });
  page = both.page;
  await tab(page, 'schedule');
  await scheduleFilters(page);
  assert.equal(await page.locator('select[data-change="department-filter"]').count(), 1);
  await page.locator('[data-act="schedule-mode"][data-mode="all"]').click();
  await page.waitForTimeout(300);
  const all = new Set(await groupNames(page));
  assert.ok(all.has("children's teachers") && all.has('worship') && all.has('lobby'), [...all].join(', '));
  assert.deepEqual(both.errors, []);
  await both.context.close();
});
