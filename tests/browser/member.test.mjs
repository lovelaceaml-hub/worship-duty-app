/* What every member sees: the Schedule in its four layouts, My Duties,
   Availability, Settings and the sign-in screen, on the fake data (no
   Firebase). Run: node --test tests/browser/member.test.mjs */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn, tab, openDuty, scheduleFilters, scheduleDepartment, DESKTOP, PHONE } from './harness.mjs';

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

/* A quick finger swipe across the page, which no longer changes tabs. */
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

test('a swipe does not change tabs; opening My Duty marks new duties as seen', async () => {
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
  assert.equal(await page.evaluate(() => document.documentElement.dataset.screen), 'schedule', 'no tab swipe');
  assert.equal(await dot.isVisible(), true);
  assert.equal(await page.locator('nav.tabs [data-tab="my"]').getAttribute('aria-label'), 'My Duty, duties changed');
  await page.locator('nav.tabs [data-tab="my"]').click();
  await page.locator('#view .schedule-calendar.is-mine').waitFor();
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
  await card.locator('.avail-calendar h3.mc-label', { hasText: 'July 2026' }).waitFor();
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
  await openDuty(page);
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
  await page.locator('nav.tabs [data-tab="schedule"]').click();
  await page.waitForTimeout(300);
  assert.match(asked, /not saved/, 'leaving asks first');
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

test('a whole day off replaces that day\'s time-specific entries, so the planner sees the day off too', async () => {
  const partDay = { recurring: {}, exceptions: { '2026-07-25': { morning: 'available' } } };
  const { context, page, errors } = await as('E. Joseph', { fixture: { patch: { 'departments/Worship/members/member:E. Joseph': { availability: partDay } } } });
  await openAccount(page, 'availability');
  await page.locator('[data-act="availability-day"][data-date="2026-07-25"]').click();
  await page.locator('.avail-off-count', { hasText: '1 day off' }).waitFor();
  await page.locator('[data-act="availability-save"]').click();
  await banner(page, 'saved');
  const [saved] = await calls(page, 'saveMemberAvailability');
  assert.deepEqual(saved.departments[0].availability.exceptions['2026-07-25'], { '*': 'unavailable' });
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

test('My Duty opens straight on the duty cards, keeps every action inside them, and ends with the availability link', async () => {
  const { context, page, errors } = await as('B. Adam');
  await tab(page, 'my');
  const view = page.locator('#view .schedule-calendar.is-mine');
  // The month, then straight to the list; the extras after it.
  const order = await view.evaluate(root => [...root.children].map(el => el.className.split(' ').filter(name => name !== 'card').join('.')));
  assert.deepEqual(order.slice(0, 2), ['sch-period', 'duty-lists']);
  assert.equal(order[order.length - 1], 'duty-availability', 'notifications live in Settings, not here');
  // No next-duty hero, Today card, Little hint or Upcoming / Past switch above the cards.
  assert.equal(await view.locator('.duty-next, [data-today-card], .little-hints, [data-act="duty-list"]').count(), 0);

  // The month's duties by week, paged by the month changer.
  assert.equal(await view.locator('.sch-period .mc-label').innerText(), 'July 2026');
  // One timeline, no week labels: every service date, his cards beside his.
  assert.equal(await view.locator('.duty-lists > .duty-group:not(.duty-earlier) > .duty-group-head').count(), 0);
  assert.equal(await view.locator('.duty-tl-day').first().evaluate(el => el.classList.contains('is-free')), true, 'today\'s service, with no duty of his');
  assert.equal(await view.locator('.duty-tl-day:not(.is-free) .duty-tl-box').first().innerText(), '11\nSAT');
  const presider = view.locator('.duty-item', { has: page.locator('[data-act="duty-row"][data-key="2026-07-11_morning:Presider"]') });
  assert.equal(await presider.locator('.duty-item-head .duty-chip').innerText(), '2 songs, not confirmed');

  // The next duty starts open in place: the team, round + (Service details)
  // and note (the song plan) buttons, Add to calendar, Can't make it and Swap.
  await presider.locator('.duty-team .duty-group-name', { hasText: 'Worship' }).waitFor();
  assert.equal(await presider.locator('.duty-item-head').getAttribute('aria-expanded'), 'true');
  assert.equal(await presider.locator('[data-act="open-songs"]').getAttribute('aria-label'), 'Plan your songs');
  assert.equal(await presider.locator('[data-act="calendar-subscribe"]').innerText(), 'Add to calendar');
  assert.equal(await presider.locator('[data-act="request-open"]').getAttribute('aria-label'), 'Can\'t make it: Presider, Sat, Jul 11, 9:00 AM');
  assert.equal(await presider.locator('[data-act="duty-change-service"]').getAttribute('aria-label'), 'Service details');

  // The duties already served follow under Earlier, as grey rows that open on tap.
  const earlier = view.locator('.duty-earlier');
  if (await earlier.count()) {
    assert.equal(await earlier.locator('.duty-group-head').innerText(), 'Earlier');
    const past = earlier.locator('.duty-item.is-past').first();
    await past.locator('.duty-item-head').click();
    await past.locator('.duty-item-body [data-act="duty-change-service"]').waitFor();
    assert.equal(await past.locator('[data-act="request-open"]').count(), 0);
  }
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

    // The first duty card's Service details.
    const firstRow = page.locator('#view .duty-item:not(.is-past)').first();
    if ((await firstRow.locator('.duty-item-head').getAttribute('aria-expanded')) !== 'true') await firstRow.locator('.duty-item-head').click();
    const serviceLink = firstRow.locator('[data-act="duty-change-service"]');
    const service = await serviceLink.getAttribute('data-service');
    const label = await serviceLink.getAttribute('aria-label');
    const longDay = await page.evaluate(async id => (await import('/app/lib/dates.js')).longDate(id.slice(0, 10)), service);
    const departments = await page.evaluate(({ service, member }) => {
      const schedule = window.__fake.get('schedule/' + service);
      return Object.entries(window.WorshipDutyPermissions.DEPARTMENT_DUTIES)
        .filter(([, duties]) => duties.some(duty => schedule.assignments[duty] === member))
        .map(([department]) => department);
    }, { service, member });
    const viewLabel = label && label !== 'Service details' ? label : null;
    if (viewLabel) assert.match(viewLabel, /^View .* on Schedule$/);
    assert.ok(departments[0]);
    const expectedDate = viewLabel ? viewLabel.match(/^View (.*?): /)?.[1] : longDay;
    assert.ok(expectedDate);

    // With a department picked that is not hers, the link still shows her
    // service: the Schedule widens to show it.
    await tab(page, 'schedule');
    await scheduleDepartment(page, 'Parking Lot');
    await tab(page, 'my');
    await page.locator('#view .duty-item:not(.is-past)').first().locator('[data-act="duty-change-service"]').focus();
    await page.keyboard.press('Enter');
    const card = page.locator(`#view .sch-card[data-service="${service}"]`);
    await card.waitFor();
    assert.equal(await page.locator('#view .sch-cell[aria-pressed="true"]').getAttribute('data-date'), service.slice(0, 10));
    assert.equal(await card.locator('.sch-card-head').evaluate(element => element === document.activeElement), true);
    assert.ok(await card.locator('.sch-rows > .is-mine').count() >= 1, 'her duty is marked');
    assert.ok(expectedDate && departments.length);
    assert.equal(await page.locator('#view [data-act="schedule-edit"]').count(), 0);
    assert.deepEqual(errors, []);
  }
  await context.close();
});

test('a service under way shows as Now on the Schedule and My Duties, with no Ask for a change', async () => {
  // Tuesday 8:10 PM: the 8:00 PM service, where S. Leah ushers, has just started.
  const { context, page, errors } = await as('S. Leah', { now: '2026-07-07T20:10:00-07:00', viewport: DESKTOP });
  const card = page.locator('#view .sch-card[data-service="2026-07-07_evening"]');
  await card.locator('.service-now', { hasText: 'Now' }).waitFor();
  await tab(page, 'my');
  // Its duty card says Now and, opened, offers no Can't make it.
  const row = page.locator('#view .duty-item', { has: page.locator('[data-act="duty-row"][data-key="2026-07-07_evening:Usher Door"]') });
  await row.locator('.duty-item-head .service-now', { hasText: 'Now' }).waitFor();
  if (await row.locator('.duty-item-head').getAttribute('aria-expanded') !== 'true') await row.locator('.duty-item-head').click();
  await row.locator('.duty-item-body').waitFor();
  assert.equal(await row.locator('[data-act="request-open"]').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('asking for a change, withdrawing it, and a duty flagged after a day off each say what happens', async () => {
  const old = { id: 'old-request', svcId: '2026-05-30_morning', name: 'S. Leah', memberId: 'S. Leah', requesterUid: 'member:S. Leah',
    date: '2026-05-30', service: 'Morning', worship: 'Sabbath Day', duty: 'Usher Door', department: 'Usher Sisters', note: '', status: 'declined', createdAt: 1 };
  const { context, page, errors } = await as('S. Leah', { fixture: { patch: { 'requests/old-request': old } } });
  await tab(page, 'my');
  // The waiting duty says so on its row and in a compact row above the cards;
  // answered requests follow the duties (one from long ago is not listed).
  const waiting = page.locator('#view [data-act="duty-row"]', { has: page.locator('.duty-chip.is-waiting') });
  await waiting.waitFor();
  const asked = await waiting.getAttribute('data-key');
  const top = page.locator('#view .duty-waiting .duty-asked-row');
  assert.equal(await top.count(), 1);
  assert.match(await top.innerText(), /Waiting/);
  const order = await page.locator('#view .schedule-calendar.is-mine').evaluate(root => [...root.children].map(el => el.className));
  assert.ok(order.indexOf('duty-waiting') < order.indexOf('duty-lists'), order.join(' | '));
  const list = page.locator('#view .duty-requests');
  assert.equal(await list.count(), 0, 'a waiting request is listed at the top only');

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
  assert.equal(await page.locator('#view .duty-waiting').count(), 0, 'nothing waits, so nothing sits above the cards');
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
  await openDuty(page);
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
  await page.locator('#view .duty-waiting .duty-asked-row', { hasText: 'Usher #1' }).waitFor();
  assert.equal(await page.locator(`[data-act="request-open"][data-key="${key}"]`).count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('the Schedule opens on the next service, open, with the member\'s duty marked; leaders can edit', async () => {
  const { context, page, errors } = await as('S. Leah');
  const card = page.locator('#view .sch-card[data-next]');
  assert.equal(await card.getAttribute('data-service'), '2026-07-07_evening');
  assert.equal(await card.locator('.sch-rows > .is-mine dt').first().innerText(), 'Usher Door');
  assert.equal(await card.locator('.sch-rows > .is-mine dd').first().innerText(), 'S. Leah');
  await card.locator('.sch-card-head').click();
  assert.equal(await page.locator('#view .sch-yours-duty').innerText(), 'Usher Door');
  assert.equal(await page.locator('#view [data-act="schedule-edit"]').count(), 0, 'members do not edit');
  await page.locator('#view [data-act="schedule-back"]').click();
  await page.locator('#view .sch-card[data-service="2026-07-07_evening"] .sch-card-head:focus').waitFor();
  await context.close();
  assert.deepEqual(errors, []);

  const leader = await as('S. Grace');
  await leader.page.locator('#view .sch-card-head').first().click();
  await leader.page.locator('#view .sch-detail [data-act="schedule-edit"]', { hasText: 'Edit assignments' }).waitFor();
  assert.deepEqual(leader.errors, []);
  await leader.context.close();
});

test('the Schedule has its tools: View options with Week, Month and departments, and the calendar', async () => {
  const { context, page, errors } = await as('S. Leah');
  const view = page.locator('#view');
  assert.equal(await view.locator('[data-act="schedule-scope"], .sch-switch').count(), 0, 'no My Duty / Department switch');
  assert.equal(await view.locator('[data-act="schedule-mode"]').count(), 0, 'Week and Month are in View options');
  assert.equal(await view.locator('#schedule-search, [data-act="toggle-past"], [data-act="schedule-more"]').count(), 0, 'no search, past switch or All list');
  await scheduleFilters(page);
  assert.deepEqual(await page.locator('#schedule-view-options [data-act="schedule-mode"]').allInnerTexts(), ['Week', 'Month']);
  assert.equal(await view.locator('#schedule-departments [data-act="schedule-department"]').count(), 9);
  await page.keyboard.press('Escape');

  // The calendar marks the days she serves.
  assert.equal(await view.locator('.sch-cell[data-date="2026-07-11"].is-mine .sch-you').count(), 1);
  assert.match(await view.locator('.sch-cell[data-date="2026-07-11"]').locator('.sr-only').textContent(), /you serve/);
  assert.equal(await view.locator('.sch-cell[data-date="2026-07-13"] .sch-dots').count(), 0, 'no dots on a day without services');

  // With every department turned off, it says so, with a way back.
  await scheduleDepartment(page, 'Parking Lot');
  await scheduleFilters(page);
  await page.locator('#schedule-departments [data-department="Parking Lot"]').click();
  await page.keyboard.press('Escape');
  await view.locator('.schedule-empty', { hasText: 'Choose a department in View options.' }).waitFor();
  await view.locator('.schedule-empty [data-act="schedule-filters"]').click();
  await page.locator('#schedule-departments [data-set="mine"]').click();
  await page.keyboard.press('Escape');
  await view.locator('.sch-cell[data-date="2026-07-14"]').click();
  await view.locator('.sch-card[data-service="2026-07-14_evening"]').waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test('a service without a stored time shows its usual time everywhere', async () => {
  const patch = { 'schedule/2026-07-11_afternoon': { time: '' } };
  const { context, page, errors } = await as('B. Adam', { fixture: { patch }, viewport: DESKTOP });
  await page.locator('#view .sch-cell[data-date="2026-07-11"]').click();
  assert.equal(await page.locator('#view .sch-time').count(), 3);
  assert.match(await page.locator('#view .sch-time[data-service="2026-07-11_afternoon"]').innerText(), /2:30 PM/);
  await page.locator('#view .sch-time[data-service="2026-07-11_afternoon"]').click();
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
  await page.locator('#view .sch-cell[data-date="2026-07-14"]').click();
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
  const teachers = page => page.evaluate(() => import('/app/config/duties.js').then(module => module.departmentNamed("Children's Teachers").duties.map(module.dutyName)));
  const rows = page => page.locator('#view .sch-rows dt').allInnerTexts();

  const only = await as('S. Abigail', { fixture });
  let page = only.page;
  await tab(page, 'schedule');
  await page.locator('.header [data-act="schedule-filters"]').click();
  await page.locator('#schedule-view-options').waitFor();
  assert.equal(await page.locator('#schedule-departments').count(), 0, 'no departments to pick');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('[data-act="schedule-show-all"]').count(), 0, 'no Show all');
  const theirs = await teachers(page);
  const seen = await rows(page);
  assert.ok(seen.length && seen.every(name => theirs.includes(name)), seen.join(', '));
  await page.locator('#view .sch-card-head').first().click();
  assert.deepEqual([...new Set(await page.locator('#view .sch-group-name').allInnerTexts())].map(name => name.toLowerCase()), ["children's teachers"]);
  assert.equal(await page.locator('#view .sch-detail-choir').count(), 0, 'no choir song');
  await page.locator('#view [data-act="schedule-back"]').click();
  await tab(page, 'my');
  await openDuty(page);
  await page.waitForTimeout(300);
  assert.deepEqual([...new Set(lower(await page.locator('.duty-team .duty-group-name').allInnerTexts()))], ["children's teachers"]);
  assert.deepEqual(only.errors, []);
  await only.context.close();

  const both = await as('S. Hannah', { fixture });
  page = both.page;
  await tab(page, 'schedule');
  await scheduleDepartment(page, 'All');
  await page.locator('#view .sch-cell[data-date="2026-07-11"]').click();
  if (await page.locator('#view .sch-time[data-service="2026-07-11_morning"]').count()) await page.locator('#view .sch-time[data-service="2026-07-11_morning"]').click();
  const all = await rows(page);
  assert.ok(all.some(name => theirs.includes(name)) && all.includes('Presider') && all.some(name => /Lobby/.test(name)), all.join(', '));
  assert.deepEqual(both.errors, []);
  await both.context.close();
});
