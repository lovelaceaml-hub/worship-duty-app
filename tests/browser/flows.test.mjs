/* The app's main flows, end to end in a browser, on the fake data (no
   Firebase). Run: node --test tests/browser/flows.test.mjs */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { repo, startServer, launch, openPage, unlock, signIn, tab, openDuty, section, scheduleDepartment, DESKTOP, manageDepartment, openAssistant } from './harness.mjs';

let server, draftServer, browser;
before(async () => { server = await startServer(); draftServer = await startServer('.', { draftOnly: true }); browser = await launch(); });
after(async () => { await browser?.close(); server?.stop(); draftServer?.stop(); });

async function as(member, options = {}, source = server) {
  const opened = await openPage(browser, source.url, options);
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

const requestCard = (page, name) => page.locator('.request', { has: page.locator('.request-head', { hasText: name }) });
/* A message: a confirmation toast, or a banner (problems, reminders). */
const banner = (page, text) => page.locator('#banners .banner, #toasts .toast', { hasText: text }).first().waitFor();
/* Feedback opens from the account menu. */
const fakeDoc = (page, docPath) => page.evaluate(docPath => window.__fake.get(docPath), docPath);
const fakeDocs = (page, prefix) => page.evaluate(prefix => window.__fake.paths(prefix).map(docPath => window.__fake.get(docPath)), prefix);
/* Manage, Services: open a service's details in the month planner. */
async function openPlanned(page, id) {
  await tab(page, 'manage');
  await section(page, 'manage-section', 'services');
  const want = id.slice(0, 7);
  for (let step = 0; step < 12; step++) {
    const shown = await page.locator('#view .plan-toolbar .mc-label').innerText();
    const [name, year] = shown.split(' ');
    const month = year + '-' + String(new Date(name + ' 1, 2000').getMonth() + 1).padStart(2, '0');
    if (month === want) break;
    await page.locator('#view [data-act="plan-month"][data-step="' + (month < want ? 1 : -1) + '"]').click();
  }
  await page.locator(`#view [data-act="plan-open"][data-service="${id}"]`).click();
  const details = page.locator(`#view .plan-detail[data-service="${id}"]`);
  await details.waitFor();
  return details;
}
const calls = (page, name) => page.evaluate(name => window.__fakeCalls.filter(call => call.name === name).map(call => call.payload), name);

/* The member's first upcoming duty in the fake schedule. */
function firstDuty(page, name) {
  return page.evaluate(name => {
    const ids = window.__fake.paths('schedule/').sort();
    for (const docPath of ids) {
      const service = window.__fake.get(docPath);
      const duty = Object.keys(service.assignments).find(key => service.assignments[key] === name);
      if (service.date > '2026-07-07' && duty) return { id: docPath.split('/')[1], date: service.date, duty };
    }
    return null;
  }, name);
}

test('the passcode and the PIN keep the app closed; a reset PIN is changed first', async () => {
  const { context, page, errors } = await openPage(browser, server.url);
  assert.equal(await page.locator('#site-passcode').getAttribute('enterkeyhint'), 'go');
  await page.locator('#site-passcode').fill('1111');
  await page.locator('form[data-act="site-unlock"] button').click();
  await page.locator('.gate .form-error').waitFor();
  await unlock(page);
  await page.locator('#sign-in-member').selectOption('B. Silas');
  assert.equal(await page.locator('#sign-in-pin').getAttribute('enterkeyhint'), 'go');
  await page.locator('#sign-in-pin').fill('9999');
  await page.locator('form[data-act="sign-in"] button').click();
  await page.locator('.form-error', { hasText: 'That name and PIN do not match.' }).waitFor();
  assert.equal(await page.locator('nav.tabs').isHidden(), true);

  await signIn(page, 'B. Silas');
  assert.equal(await page.locator('#new-pin').getAttribute('enterkeyhint'), 'next');
  assert.equal(await page.locator('#new-pin-again').getAttribute('enterkeyhint'), 'done');
  await page.locator('#new-pin').fill('5678');
  await page.locator('#new-pin-again').fill('5679');
  await page.locator('form[data-act="change-pin"] button').click();
  await page.locator('.form-error', { hasText: 'The two PINs do not match.' }).waitFor();
  await page.locator('#new-pin').fill('5678');
  await page.locator('#new-pin-again').fill('5678');
  await page.locator('form[data-act="change-pin"] button').click();
  await page.locator('nav.tabs').waitFor();
  assert.equal((await calls(page, 'changeMemberPin')).length, 1);
  assert.deepEqual(errors, []);
  await context.close();
});

test('the Schedule opens on the next service, keeps it as Now for 20 minutes, then moves on', async () => {
  // Tuesday 2026-07-07 has an 8:00 PM service; the next one is Saturday morning.
  // A service stays on as "Now" for 20 minutes after it starts.
  for (const [time, expected] of [['19:59', '2026-07-07_evening'], ['20:00', '2026-07-07_evening'], ['20:19', '2026-07-07_evening'], ['20:20', '2026-07-11_morning']]) {
    const { context, page, errors } = await as('B. Adam', { now: '2026-07-07T' + time + ':00-07:00' });
    assert.equal(await page.locator('#view .sch-card[data-next]').getAttribute('data-service'), expected, 'at ' + time);
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test('a member asks for a change; their leader declines it and the member stays on', async () => {
  const { context, page, errors } = await as('S. Naomi');
  await tab(page, 'my');
  await openDuty(page);
  await page.locator('[data-act="request-open"]').first().click();
  await page.locator('#request-note').fill('Out of town.');
  await page.locator('form[data-act="request-send"] button[type="submit"]').click();
  await banner(page, 'Your request was sent to your leader.');
  // The card says she stays on; a compact row above the cards says it waits.
  await page.locator('#view .duty-item .duty-note', { hasText: 'You stay on this duty until your leader answers.' }).first().waitFor();
  await page.locator('#view .duty-waiting .duty-asked-row .duty-chip.is-waiting', { hasText: 'Waiting' }).waitFor();
  const request = (await fakeDocs(page, 'requests/')).find(item => item.name === 'S. Naomi');
  assert.deepEqual([request.department, request.note, request.status], ['Usher Sisters', 'Out of town.', 'pending']);

  await signOut(page);
  await signIn(page, 'S. Grace');
  await tab(page, 'manage');
  await section(page, 'manage-section', 'requests');
  const card = requestCard(page, 'S. Naomi');
  await card.waitFor();
  await card.locator('[data-act="request-decline"]').click();
  await banner(page, 'Request declined.');
  // No question first: the toast offers Undo, and the answer goes when it does.
  await page.waitForFunction(id => window.__fake.get('requests/' + id).status === 'declined', request.id);
  assert.equal((await fakeDoc(page, 'schedule/' + request.svcId)).assignments[request.duty], 'S. Naomi');
  assert.deepEqual(errors, []);
  await context.close();
});

test('a leader approves a request and gives the duty to someone else in one step', async () => {
  const { context, page, errors } = await as('S. Grace');
  await tab(page, 'manage');
  await section(page, 'manage-section', 'requests');
  const card = requestCard(page, 'S. Leah');
  const choice = card.locator('select[name="uid"] optgroup[label="Suggested"] option').first();
  await choice.waitFor({ state: 'attached' });
  const uid = await choice.getAttribute('value');
  const name = await choice.textContent();
  assert.equal(await card.locator('button[type="submit"]').isDisabled(), true, 'nothing chosen yet');
  await card.locator('select[name="uid"]').selectOption(uid);
  await card.getByRole('button', { name: 'Approve and give to ' + name }).click();
  await banner(page, 'Approved. ' + name + ' has ');

  const request = (await fakeDocs(page, 'requests/')).find(item => item.name === 'S. Leah');
  assert.equal(request.status, 'approved');
  assert.equal((await fakeDoc(page, 'schedule/' + request.svcId)).assignments[request.duty], uid.replace('member:', ''));
  const [payload] = await calls(page, 'resolveDutyAttention');
  const allowed = ['departmentId', 'serviceId', 'duty', 'requestId', 'decision', 'replacementMemberUid', 'acknowledgeConflict', 'expectedRevision', 'expectedMemberName'];
  assert.deepEqual(Object.keys(payload).filter(key => !allowed.includes(key)), []);
  assert.deepEqual([payload.decision, payload.replacementMemberUid, payload.departmentId], ['approved', uid, 'Usher Sisters']);
  await card.waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
  await context.close();
});

test('an administrator fills a duty, and overrides with a reason for someone who cannot take it', async () => {
  const fixture = { patch: { 'departments/Usher Brothers/members/member:B. Levi': { schedulable: false } } };
  const { context, page, errors } = await as('B. Adam', { viewport: DESKTOP, fixture });
  const id = '2026-07-07_evening';
  const card = await openPlanned(page, id);
  const service = await fakeDoc(page, 'schedule/' + id);

  const usherBack = card.locator('select[data-change="assign"][data-duty="Usher Back"]');
  await usherBack.locator('option:nth-child(2)').waitFor({ state: 'attached' });
  const free = await usherBack.evaluate((select, taken) => [...select.options].map(option => option.value)
    .find(value => value && !taken.includes(value.replace('member:', ''))), Object.values(service.assignments));
  await usherBack.selectOption(free);
  await page.waitForFunction(([docPath, name]) => window.__fake.get(docPath).assignments['Usher Back'] === name, ['schedule/' + id, free.replace('member:', '')]);

  const lobbySecurity = card.locator('select[data-change="assign"][data-duty="Lobby Security"]');
  assert.equal(await lobbySecurity.locator('option[value="member:B. Levi"]').count(), 0, 'B. Levi cannot be scheduled, so he is not offered');
  const override = card.locator('form[data-act="assign-override"][data-duty="Lobby Security"]');
  await override.locator('xpath=ancestor::details').locator('summary').click();
  await override.locator('select[name="uid"]').selectOption('member:B. Levi');
  await override.locator('input[name="reason"]').fill('Filling in this week');
  await override.locator('button[type="submit"]').click();
  await banner(page, 'Override recorded');
  const [payload] = await calls(page, 'overrideDepartmentAssignment');
  assert.deepEqual([payload.memberName, payload.override, payload.overrideReason, payload.duty], ['B. Levi', true, 'Filling in this week', 'Lobby Security']);
  assert.equal((await fakeDoc(page, 'schedule/' + id)).assignments['Lobby Security'], 'B. Levi');
  assert.deepEqual(errors, []);
  await context.close();
});

test('a leader marks a double duty OK; only that person\'s mark is written', async () => {
  // B. Adam is Presider and on Media Booth #1 on Saturday; an older mark for someone else stays as it is.
  const id = '2026-07-11_morning';
  const fixture = { patch: { ['schedule/' + id]: { conflictOk: { 'S. Leah': ['Usher Door', 'Usher Front'] } } } };
  const { context, page, errors } = await as('E. Joseph', { viewport: DESKTOP, fixture });
  const card = await openPlanned(page, id);
  await card.locator('[data-act="double-duty"][data-name="B. Adam"][data-ok="true"]').click();
  await card.locator('.card-note', { hasText: 'marked OK' }).waitFor();
  const written = await page.evaluate(docPath => window.__fake.writes.filter(item => item.path === docPath).pop().value, 'schedule/' + id);
  assert.deepEqual(written.conflictOk, { 'S. Leah': ['Usher Door', 'Usher Front'], 'B. Adam': ['Presider', 'Media Booth #1'] });
  assert.deepEqual(errors, []);
  await context.close();
});

test('a leader marks two duties always OK for anyone; Checks lists the pair with a way back', async () => {
  const id = '2026-07-11_morning';
  const { context, page, errors } = await as('E. Joseph', { viewport: DESKTOP });
  const card = await openPlanned(page, id);
  page.once('dialog', dialog => dialog.accept());
  await card.locator('[data-act="ok-pair"][data-ok="true"]').click();
  await banner(page, 'are OK together for anyone now.');
  assert.deepEqual((await fakeDoc(page, 'app/settings')).okPairs, ['Media Booth #1 + Presider']);
  // No longer a double duty: the warning goes once the screen redraws.
  await card.locator('.card-note.is-warning', { hasText: 'B. Adam' }).waitFor({ state: 'detached' });
  await section(page, 'manage-section', 'planning');
  const pairs = page.locator('#view .card', { hasText: 'Always OK together' });
  await pairs.locator('[data-act="ok-pair"][data-ok="false"]').click();
  await banner(page, 'are a double duty again.');
  assert.deepEqual((await fakeDoc(page, 'app/settings')).okPairs, []);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a member marks a day off; the duty that day is flagged and their leader fills it', async () => {
  const { context, page, errors } = await as('S. Naomi');
  const duty = await firstDuty(page, 'S. Naomi');
  await openAccount(page, 'availability');
  await page.locator('[data-act="expand"][data-key="availability-part"]').click();
  const form = page.locator('form[data-act="availability-add"]');
  await form.locator('input[name="date"]').fill(duty.date);
  await form.locator('button[type="submit"]').click();
  await page.locator('[data-act="availability-save"]:not([disabled])').click();
  await banner(page, 'Saved. Your leader was told you cannot make ');
  const [saved] = await calls(page, 'saveMemberAvailability');
  assert.deepEqual(saved.departments.map(item => [item.departmentId, item.availability.exceptions[duty.date]]), [['Usher Sisters', { '*': 'unavailable' }]]);
  assert.ok((await fakeDoc(page, 'schedule/' + duty.id)).needsReplacement[duty.duty]);

  await signOut(page);
  await signIn(page, 'S. Grace');
  const card = await openPlanned(page, duty.id);
  const replace = card.locator('form[data-act="replace-duty"]');
  const suggested = replace.locator('optgroup[label="Suggested"] option').first();
  await suggested.waitFor({ state: 'attached' });
  const uid = await suggested.getAttribute('value');
  await replace.locator('select').selectOption(uid);
  await replace.locator('button[type="submit"]').click();
  await banner(page, 'Replacement saved.');
  const after = await fakeDoc(page, 'schedule/' + duty.id);
  assert.equal(after.assignments[duty.duty], uid.replace('member:', ''));
  assert.equal(after.needsReplacement[duty.duty], undefined);
  assert.deepEqual(errors, []);
  await context.close();
});

test('an unrostered Children’s Teachers leader can add herself and take a Small Sanctuary duty', async () => {
  const department = "Children's Teachers";
  const memberName = 'S. Joanna';
  const memberUid = 'member:' + memberName;
  const { context, page, errors } = await as(memberName, {
    viewport: DESKTOP,
    fixture: {
      childrensTeachers: true,
      patch: { 'app/leaderConfig': { departmentLeaders: { [department]: [memberName] } } },
      accounts: {
        [memberName]: { pin: '1234', claims: { memberName, memberId: memberName, roles: ['departmentLeader'], departments: [department], roleVersion: 1 } }
      }
    }
  });
  await tab(page, 'manage');
  await section(page, 'manage-section', 'services');
  const addSelf = page.getByRole('button', { name: 'Add myself to the roster' });
  await addSelf.click();
  await addSelf.waitFor({ state: 'hidden' });

  const duty = 'Small Sanctuary #1';
  const service = '2026-07-11_morning';
  const picker = page.locator(`.plan-grid select[data-duty="${duty}"][data-service="${service}"]`);
  await picker.selectOption(memberUid);
  await page.waitForFunction(({ service, duty, memberName }) =>
    window.__fake.get('schedule/' + service).assignments[duty] === memberName, { service, duty, memberName });
  assert.equal((await calls(page, 'createDepartmentProfile')).length, 1);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a leader makes and cancels an invite link; a member opens one and joins', async () => {
  const leader = await as('E. Joseph', { viewport: DESKTOP });
  await tab(leader.page, 'manage');
  await manageDepartment(leader.page, 'Media', 'departments');
  await leader.page.locator('[data-act="invite-create"]').click();
  const link = await leader.page.locator('.invite input').inputValue();
  assert.match(link, /\/#join=[A-Za-z0-9_-]{43}$/);
  leader.page.once('dialog', dialog => dialog.accept());
  await leader.page.locator('[data-act="invite-cancel"]').click();
  await banner(leader.page, 'That invite link no longer works.');
  await leader.page.locator('.invite').waitFor({ state: 'detached' });
  assert.deepEqual(leader.errors, []);
  await leader.context.close();

  const token = 'A'.repeat(43);
  const invites = { [token]: { departmentId: 'Media', status: 'active', expiresAt: Date.parse('2026-07-14T00:00:00Z') } };
  const { context, page, errors } = await openPage(browser, server.url, { hash: '#join=' + token, fixture: { invites } });
  await page.locator('#site-passcode').waitFor();
  assert.equal(new URL(page.url()).hash, '', 'the token is taken out of the address bar');
  await unlock(page);
  await page.locator('.gate', { hasText: 'Sign in to join the department from your invite link.' }).waitFor();
  await signIn(page, 'S. Joanna');
  await banner(page, 'You joined Media.');
  assert.deepEqual(await calls(page, 'acceptDepartmentInvitation'), [{ token }]);
  await openAccount(page, 'availability');
  await page.locator('.availability', { hasText: 'Applies to Media.' }).waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test('a member sends feedback through Little Assistant after confirming, and an administrator reads it', async () => {
  const { context, page, errors } = await as('S. Naomi');
  await page.evaluate(async () => {
    const { fb } = await import('/app/firebase.js');
    const callable = fb.callable;
    fb.callable = name => name !== 'plannerAssistant' ? callable(name) : async payload => ({ data: payload.kind === 'question'
      ? { kind: 'confirm', at: Date.now(), answer: 'I will send this suggestion to the app administrators: The schedule is easy to read.\n\nDo you want to confirm this action?',
        action: { type: 'feedback', feedbackKind: 'suggestion', text: 'The schedule is easy to read.' } }
      : { kind: payload.kind, turns: [] } });
  });
  await openAssistant(page);
  const dialog = page.getByRole('dialog', { name: 'Little Assistant' });
  await dialog.getByRole('textbox', { name: 'Ask Little Assistant' }).fill('Suggestion: the schedule is easy to read');
  await dialog.getByRole('button', { name: 'Send message' }).click();
  await dialog.getByRole('button', { name: 'Yes', exact: true }).click();
  await dialog.getByText(/Sent to the app administrators/).waitFor();
  assert.equal(await dialog.getByRole('button', { name: 'Yes', exact: true }).count(), 0);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  const sent = (await fakeDocs(page, 'feedback/')).find(item => item.message === 'The schedule is easy to read.');
  assert.deepEqual([sent.name, sent.kind, sent.status], ['S. Naomi', 'suggestion', 'new']);

  await signOut(page);
  await signIn(page, 'B. Adam');
  await tab(page, 'manage');
  await section(page, 'manage-section', 'feedback');
  await page.locator('#view', { hasText: 'The schedule is easy to read.' }).waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test('fake song catalog keeps the deterministic local seed without requesting a live Sheet', async () => {
  const { context, page, errors } = await as('B. Adam');
  await tab(page, 'my');
  await openDuty(page, { duty: 'Presider' });
  await page.locator('[data-act="open-songs"][aria-label="Plan your songs"]').first().click();
  await page.locator('#song-root .guide').waitFor();
  const result = await page.evaluate(async () => {
    const { loadSeed, loadPublished } = await import('/app/presider/catalog.js');
    const { planner } = await import('/app/presider/state.js');
    let fetches = 0;
    const original = window.fetch;
    window.fetch = () => { fetches++; throw new Error('Unexpected remote catalog fetch'); };
    try {
      loadSeed();
      const before = JSON.stringify(planner.songs);
      const replaced = await loadPublished();
      return { fake: window.WD_FAKE, replaced, fetches, unchanged: before === JSON.stringify(planner.songs), count: planner.songs.length, first: planner.songs[0].title };
    } finally { window.fetch = original; }
  });
  assert.equal(result.fake, true);
  assert.equal(result.replaced, false);
  assert.equal(result.fetches, 0);
  assert.equal(result.unchanged, true);
  assert.ok(result.count >= 400);
  assert.equal(result.first, 'Holy and Honorable Day');
  assert.deepEqual(errors, []);
  await context.close();
});

test('the song planner shows how often songs were sung, adds a song and confirms the list', async () => {
  const { context, page, errors } = await as('B. Adam');
  await tab(page, 'songs');
  // Home is the one place songs are picked: there is no Library page.
  assert.equal(await page.locator('#song-root [data-act="song-section"][data-section="library"]').count(), 0);
  await section(page, 'song-section', 'services');
  const options = page.locator('.svc-options').filter({ has: page.locator('[data-act="song-edit"]') }).first();
  await options.locator('summary').click();
  await options.getByRole('button', { name: 'Edit songs' }).click();
  const guide = page.locator('#song-root .guide');
  await guide.waitFor();
  await guide.locator('.guide-prep-total', { hasText: '2 songs' }).waitFor();
  const first = guide.locator('.guide-hit', { has: page.locator('[data-act="song-add"][data-id="001"]') });
  await first.locator('.age-dot', { hasText: '3' }).waitFor();
  // A chosen song shows in bold gold, with no tag and no glow, and every song shows its length.
  assert.ok(await first.evaluate(row => row.classList.contains('is-picked')), 'a chosen song is marked');
  const picked = await first.locator('.guide-result').evaluate(button => {
    const title = getComputedStyle(button.querySelector('.title'));
    return { weight: Number(title.fontWeight), color: title.color, shadow: getComputedStyle(button).boxShadow, plain: getComputedStyle(button.closest('.guide-results').querySelector('.guide-hit:not(.is-picked) .title') || button).color };
  });
  assert.ok(picked.weight >= 700, 'a chosen song is bold');
  assert.notEqual(picked.color, picked.plain, 'a chosen song is gold');
  assert.equal(picked.shadow, 'none', 'a chosen song does not glow');
  assert.equal(await guide.locator('.guide-tag').count(), 0);
  assert.match(await first.locator('.time').innerText(), /^\d+:\d\d$/);
  assert.match(await guide.locator('.guide-prep-total').innerText(), /^2 songs · \d+:\d\d$/);

  await guide.locator('[data-act="song-add"][data-id="002"]').click();
  await guide.locator('.guide-prep-total', { hasText: '3 songs' }).waitFor();
  // The preparation songs are dragged by their grip to a new place; there are no arrows.
  assert.equal(await guide.locator('.guide-prep [data-act="song-move"]').count(), 0);
  const songAt = index => page.waitForFunction(at => { const list = window.__fake.paths('setlists/').map(docPath => window.__fake.get(docPath))[0]; return list.songs[at] === '002'; }, index);
  const grips = guide.locator('.guide-prep .guide-grip');
  const from = await grips.last().boundingBox(), to = await grips.nth(1).boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, to.y + 4, { steps: 8 });
  await page.mouse.up();
  await songAt(1);
  // Dragged down past the end, a song lands last.
  const second = await grips.nth(1).boundingBox(), last = await grips.last().boundingBox();
  await page.mouse.move(second.x + second.width / 2, second.y + second.height / 2);
  await page.mouse.down();
  await page.mouse.move(second.x + second.width / 2, last.y + last.height + 40, { steps: 8 });
  await page.mouse.up();
  await songAt(2);
  // The arrow keys on a grip move that song one place, and it keeps focus.
  await grips.last().focus();
  const rapid = await page.evaluate(() => ['ArrowUp', 'ArrowDown'].map(key => {
    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    return document.activeElement.dataset.index;
  }));
  assert.deepEqual(rapid, ['1', '2'], 'focus follows the same song even before the next frame');
  await page.keyboard.press('ArrowUp');
  await songAt(1);
  await page.keyboard.press('ArrowDown');
  await songAt(2);
  await page.keyboard.press('ArrowUp');
  await songAt(1);

  // The filter before the search keeps to one category until Show all.
  await guide.locator('.guide-filter').click();
  const chip = guide.locator('.guide-filter-choices .chip').nth(2);
  const category = await chip.innerText();
  await chip.click();
  await guide.locator('.guide-filter.is-on').waitFor();
  await guide.locator('.guide-filter-on', { hasText: category + ' songs only' }).waitFor();
  await guide.locator('.guide-filter-on [data-act="song-category"]', { hasText: 'Show all' }).click();
  await guide.locator('.guide-filter-on').waitFor({ state: 'detached' });

  // Glory and Choir songs are chosen from the same list; the Glory song is not counted.
  await guide.locator('[data-act="song-slot"][data-slot="glory"]').click();
  await guide.locator('[data-act="song-slot"][data-slot="glory"]', { hasText: 'Choosing' }).waitFor();
  await guide.locator('[data-act="song-add"][data-id="003"]').click();
  await guide.locator('.guide-slot.is-glory .guide-slot-song .num', { hasText: '003' }).waitFor();
  await guide.locator('.guide-prep-total', { hasText: '3 songs' }).waitFor();
  // The label is short, the song sits on its line, and the X (not a Change
  // button) takes it off and starts choosing again (Anthony, 2026-12-19).
  assert.equal(await guide.locator('.guide-slot.is-glory .guide-label').innerText(), 'Glory');
  assert.equal(await guide.locator('.guide-slot.is-glory [data-act="song-slot"]').count(), 0, 'no Change button');
  await guide.locator('.guide-slot.is-glory [data-act="song-slot-clear"]').click();
  await guide.locator('[data-act="song-slot"][data-slot="glory"]', { hasText: 'Choosing' }).waitFor();
  await guide.locator('[data-act="song-add"][data-id="003"]').click();
  await guide.locator('.guide-slot.is-glory .guide-slot-song .num', { hasText: '003' }).waitFor();
  // The service already has a choir song: its X clears it and starts choosing.
  await guide.locator('[data-act="song-slot-clear"][data-slot="choir"]').click();
  await guide.locator('[data-act="song-slot"][data-slot="choir"]', { hasText: 'Choosing' }).waitFor();
  await guide.locator('[data-act="song-add"][data-id="004"]').click();
  await guide.locator('.guide-slot.is-choir .guide-slot-song .num', { hasText: '004' }).waitFor();

  // The Thanks song is not chosen, so Confirm may ask first.
  page.once('dialog', dialog => dialog.accept());
  await guide.locator('[data-act="song-step"][data-step="confirm"]').click();
  await guide.locator('[data-act="song-confirm"]').click();
  await guide.locator('.guide-confirmed', { hasText: 'Songs confirmed' }).waitFor();
  const setlist = (await fakeDocs(page, 'setlists/'))[0];
  assert.deepEqual(setlist.songs, ['001', '002', '015', '003']);
  assert.equal(setlist.glorySong, '003');
  assert.ok(setlist.confirmedAt >= setlist.updatedAt);
  const service = (await fakeDocs(page, 'schedule/')).find(item => item.date === setlist.date && item.service === 'Morning');
  assert.match(service.choirSong, /^004 /);

  // Confirmed songs show on the card, under the people who pray.
  await section(page, 'song-section', 'services');
  const card = page.locator('#song-root .svc-card', { has: page.locator('[data-act="song-toggle-songs"]') }).first();
  await card.locator('.svc-role', { hasText: 'Opening Prayer' }).waitFor();
  await card.locator('.order-head', { hasText: 'Preparation Songs' }).waitFor();
  await card.locator('.order-head', { hasText: 'Glory Song' }).waitFor();
  assert.equal(await card.locator('.order-head', { hasText: 'Thanks Song' }).count(), 0, 'no Thanks song was chosen');
  await card.locator('[data-act="song-toggle-songs"][aria-expanded="true"]').click();
  await card.locator('.order').waitFor({ state: 'detached' });

  await tab(page, 'my');
  await openDuty(page, { duty: 'Presider' });
  await page.locator('[data-act="open-songs"][aria-label="See your songs"]').first().waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test('Presider Home guides Pick, Confirm and Share for the next service, then copies the Signal message', async () => {
  const { context, page, errors } = await as('B. Adam');
  await tab(page, 'my');
  await openDuty(page, { duty: 'Presider' });
  await page.locator('[data-act="open-songs"][aria-label="Plan your songs"]').first().click();
  const planner = page.locator('#song-root');
  const guide = planner.locator('.guide');
  await guide.waitFor();
  const id = await planner.locator('.guide-runsheet').getAttribute('data-id');
  assert.match(await planner.locator('.planner-title').innerText(), /^Sat morning$/);
  assert.equal(await guide.getAttribute('data-step'), 'pick');
  assert.equal(await guide.locator('.guide-steps').count(), 0, 'no Pick, Confirm and Share boxes');
  // Its own services are listed below, the one being planned marked.
  await planner.locator('.guide-row.is-current[data-id="' + id + '"]').waitFor();
  assert.equal(await planner.locator('.svc-card').count(), 0, 'Home lists no other services');

  // Pick: the preparation songs already on the list, then the Glory and Thanks songs from the search.
  assert.deepEqual(await guide.locator('.guide-prep .num').allInnerTexts(), ['001', '015']);
  await guide.locator('[data-act="song-slot"][data-slot="glory"]', { hasText: 'Pick' }).click();
  await guide.locator('[data-act="song-slot"][data-slot="glory"]', { hasText: 'Choosing' }).waitFor();
  await guide.locator('.guide-search').fill('003');
  await guide.locator('.guide-result[data-id="003"]').click();
  await guide.locator('.guide-slot.is-glory .guide-slot-song .num', { hasText: '003' }).waitFor();
  await guide.locator('[data-act="song-slot"][data-slot="thanks"]').click();
  await guide.locator('.guide-search').fill('holy and hon');
  await guide.locator('.guide-hit.is-picked', { has: page.locator('.guide-result[data-id="001"]') }).waitFor();
  assert.match(await guide.locator('.guide-prep-total').innerText(), /^2 songs · \d+:\d\d$/);
  await guide.locator('.guide-search').fill('004');
  await guide.locator('.guide-result[data-id="004"]').click();
  // With no slot chosen, a song goes to the preparation songs.
  await guide.locator('.guide-search').fill('002');
  await guide.locator('.guide-result[data-id="002"]').click();
  await guide.locator('.guide-prep .num', { hasText: '002' }).waitFor();
  await guide.locator('.guide-prep [data-act="song-remove"]').last().click();
  await page.waitForFunction(id => !window.__fake.get('setlists/' + id).songs.includes('002'), id);

  // Confirm: the review, then Confirm songs.
  await guide.locator('[data-act="song-step"][data-step="confirm"]', { hasText: 'Review songs' }).click();
  assert.equal(await guide.getAttribute('data-step'), 'confirm');
  await guide.locator('.guide-review .order-head', { hasText: 'Thanks Song' }).waitFor();
  await guide.locator('[data-act="song-step"][data-step="pick"]', { hasText: 'Back' }).click();
  await guide.locator('.guide-search').waitFor();
  await guide.locator('[data-act="song-step"][data-step="confirm"]').click();
  await guide.locator('[data-act="song-confirm"]', { hasText: 'Confirm songs' }).click();

  // Share: the message preview is the Signal text, and the button turns green.
  await guide.locator('.guide-confirmed', { hasText: 'Songs confirmed' }).waitFor();
  assert.equal(await guide.getAttribute('data-step'), 'share');
  const setlist = await fakeDoc(page, 'setlists/' + id);
  assert.deepEqual(setlist.songs, ['001', '015', '003', '004']);
  assert.equal(setlist.glorySong, '003');
  assert.equal(setlist.thanksSong, '004');
  assert.ok(setlist.confirmedAt >= setlist.updatedAt);
  const preview = await guide.locator('.guide-preview').innerText();
  assert.match(preview, /^Sabbath Day Morning - \w{3}, \w{3} \d+\nPresider: B\. Adam\n/);
  assert.match(preview, /Glory Song\n\n\* 003 [^\n]+\n\n\nThanks Song\n\n\* 004 /);
  await page.evaluate(() => { navigator.clipboard.writeText = async text => { window.__copied = text; }; });
  await guide.locator('[data-act="song-copy"]', { hasText: 'Copy for Signal' }).click();
  await guide.locator('.guide-copy.is-copied', { hasText: '✓ Copied' }).waitFor();
  assert.equal(await page.evaluate(() => window.__copied), preview);
  await guide.locator('.guide-copy', { hasText: 'Copy for Signal' }).waitFor({ timeout: 4000 });

  // Edit songs goes back to Pick; a confirmed list opens on Share next time.
  await guide.locator('[data-act="song-step"][data-step="pick"]', { hasText: 'Edit songs' }).click();
  await guide.locator('.guide-search').waitFor();
  await section(page, 'song-section', 'services');
  await section(page, 'song-section', 'home');
  await guide.locator('.guide-confirmed').waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test('Prism is the only look: its calendar Schedule, with no appearance choice', async () => {
  for (const query of ['', 'design=classic']) {
    const { context, page, errors } = await as('B. Adam', { viewport: DESKTOP, query });
    assert.equal(await page.evaluate(() => document.documentElement.dataset.appearance), 'prism', query);
    assert.equal(await page.locator('link[rel="stylesheet"][href^="styles/prism.css"]').count(), 1, query);
    await page.locator('#view .schedule-calendar').waitFor();
    assert.equal(await page.locator('[data-act="appearance-open"], .appearance-dialog').count(), 0, query);
    assert.deepEqual(errors, [], query);
    await context.close();
  }
});

test('the Schedule\'s own controls work', async () => {
  const { context, page, errors } = await as('B. Adam', { viewport: DESKTOP });
  const view = page.locator('#view');
  await view.locator('[data-act="schedule-day"][data-date="2026-07-18"]').click();
  await view.locator('[data-act="schedule-day"][data-date="2026-07-18"][aria-pressed="true"]').waitFor();
  await view.locator('[data-act="schedule-time"][data-service="2026-07-18_evening"]').click();
  await view.locator('.sch-card-head[data-service="2026-07-18_evening"]').click();
  await view.locator('.sch-detail[data-service="2026-07-18_evening"]').waitFor();
  await view.locator('[data-act="schedule-back"]').click();
  await view.locator('.sch-card-head[data-service="2026-07-18_evening"]').waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.dataset.service), '2026-07-18_evening', 'focus returns to the card');
  await view.locator('[data-act="schedule-step"][data-step="1"]').click();
  await view.locator('.sch-period .mc-label', { hasText: 'August' }).waitFor();
  await view.locator('[data-act="schedule-step"][data-step="-1"]').click();
  await view.locator('.sch-period .mc-label', { hasText: 'July 2026' }).waitFor();
  await scheduleDepartment(page, 'Media');
  await view.locator('.sch-rows dt', { hasText: 'Media Booth #1' }).first().waitFor();
  assert.equal(await view.locator('.sch-rows dt', { hasText: 'Presider' }).count(), 0, 'Media only');
  await page.locator('.header [data-act="schedule-filters"]').click();
  await page.locator('#schedule-departments').waitFor();
  assert.equal(await page.locator('[data-act="schedule-mode"]').count(), 0);
  await page.keyboard.press('Escape');
  await page.locator('nav.tabs [data-tab="my"]').click();
  await view.locator('.duty-item .duty-title').first().waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test('a leader adds people who serve in the department but are not on its list', async () => {
  const { context, page, errors } = await as('B. Adam', { viewport: DESKTOP });
  await tab(page, 'manage');
  await manageDepartment(page, 'Translation', 'departments');
  const missing = page.locator('#view .missing-members');
  await missing.locator('.list-row', { hasText: 'B. Silas' }).waitFor();
  await missing.locator('[data-act="department-add-name"][data-name="B. Silas"]').click();
  await missing.waitFor({ state: 'detached' });
  const added = await page.evaluate(() => window.__fake.get('departments/Translation/members/member:B. Silas'));
  assert.equal(added.memberName, 'B. Silas');
  assert.equal(added.schedulable, true);
  assert.deepEqual(added.eligibleDuties.sort(), ['Translation #1', 'Translation #2']);
  assert.deepEqual(errors, []);
  await context.close();
});

test('every screen opens without errors for each kind of member', async () => {
  for (const member of ['B. Adam', 'E. Joseph', 'S. Grace', 'M. Ruth', 'S. Naomi', 'S. Joanna']) {
    const { context, page, errors } = await as(member, { viewport: DESKTOP });
    const tabs = await page.locator('nav.tabs [data-tab]:visible').evaluateAll(buttons => buttons.map(button => button.dataset.tab));
    for (const name of tabs) {
      await tab(page, name);
      const sections = await page.locator('#view [data-act="manage-section"], #song-root [data-act="song-section"]').evaluateAll(buttons => buttons.map(button => [button.dataset.act, button.dataset.section]));
      for (const [action, value] of sections) await section(page, action, value);
    }
    for (const view of ['availability', 'settings']) await openAccount(page, view);
    assert.deepEqual(errors, [], member);
    assert.deepEqual(tabs.slice(0, 2), ['my', 'schedule'], member + ' sees My Duty, then the Schedule');
    assert.equal(tabs.includes('manage'), ['B. Adam', 'E. Joseph', 'S. Grace'].includes(member), member + ' and Manage');
    await context.close();
  }
});

test('offline, the app shows the schedule this device saw last', async () => {
  const { context, page } = await as('S. Naomi');
  await tab(page, 'my');
  const duties = await page.locator('#view .duty-title').allInnerTexts();
  await context.route('**/tests/fake/firebase-app.js', route => route.abort());
  await page.reload();
  await page.locator('[data-slot="sync"]', { hasText: 'Offline' }).waitFor();
  await page.locator('#view .sch-card').first().waitFor();
  await tab(page, 'my');
  assert.deepEqual(await page.locator('#view .duty-title').allInnerTexts(), duties);
  await context.close();
});

test('a build works with its stamped files; the maintenance build shows only the schedule', async () => {
  const out = await fs.mkdtemp(path.join(os.tmpdir(), 'wds-build-'));
  try {
    for (const maintenance of [false, true]) {
      const folder = path.join(out, maintenance ? 'maintenance' : 'normal');
      const built = spawnSync(process.execPath, ['scripts/build.mjs', '--out', folder], {
        cwd: repo, encoding: 'utf8', env: Object.assign({}, process.env, { RELEASE_STAMP: 'test1', WDS_MAINTENANCE: maintenance ? '1' : '0' })
      });
      assert.equal(built.status, 0, built.stderr);
      const copy = await startServer(folder);
      const { context, page, errors } = await openPage(browser, copy.url);
      try {
        const unstamped = [];
        page.on('request', request => {
          const url = new URL(request.url());
          if (url.origin === copy.url && /\.(js|css)$/.test(url.pathname) && !url.pathname.startsWith('/tests/fake/') && url.search !== '?v=test1') unstamped.push(url.pathname);
        });
        await page.reload();
        if (maintenance) {
          await page.locator('.maintenance', { hasText: 'The app is being updated' }).waitFor();
          // A device that has not entered the site passcode sees no names.
          assert.equal(await page.locator('.maintenance-service').count(), 0);
          assert.equal(await page.locator('#site-passcode').count(), 0);
          // One that has (the fixture's passcode, as its saved hash) does.
          await page.evaluate(() => localStorage.setItem('wds-site-unlock', 'a1fb4e703a9ef1fa4936801721ff285a97ac85330856674412e054892afe6972'));
          await page.reload();
          await page.locator('.maintenance-service').first().waitFor();
          assert.equal(await page.locator('#site-passcode').count(), 0);
          assert.equal(await page.locator('nav.tabs').isHidden(), true);
        } else {
          await unlock(page);
          await signIn(page, 'B. Adam');
          await tab(page, 'songs');
          await page.locator('#song-root .planner-sections').waitFor({ state: 'attached' });
          await tab(page, 'schedule');
          await page.locator('#view .schedule-calendar').waitFor();
        }
        assert.deepEqual(unstamped, []);
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
        copy.stop();
      }
    }
  } finally {
    await fs.rm(out, { recursive: true, force: true });
  }
});

test('a leader plans the month in a table; a changed duty saves at once', async () => {
  const { context, page, errors } = await as('S. Grace', { viewport: DESKTOP });
  await tab(page, 'manage');
  await section(page, 'manage-section', 'services');
  const grid = page.locator('#view .plan-grid');
  await grid.waitFor();
  // A row a duty at each service, with the prayers of each service read-only.
  const unique = list => [...new Set(list)];
  assert.deepEqual(unique(await grid.locator('tbody tr.plan-row th[scope="row"]').allInnerTexts()), ['Usher Door', 'Usher Front', 'Usher Back']);
  assert.deepEqual(unique(await grid.locator('tbody tr.plan-context th[scope="row"]').allInnerTexts()).sort(), ['Closing Prayer', 'Thanks Prayer']);
  assert.equal(await grid.locator('.plan-head.is-past').count(), 0, 'only the services still to come');
  assert.match(await grid.locator('.plan-head').first().innerText(), /^Tue Jul 7 · Evening/);

  const id = '2026-07-11_morning';
  const cell = grid.locator(`select[data-service="${id}"][data-duty="Usher Back"]`);
  await cell.locator('option:nth-child(2)').waitFor({ state: 'attached' });
  const uid = await cell.locator('option:nth-child(2)').getAttribute('value');
  await cell.selectOption(uid);
  await page.waitForFunction(([docPath, name]) => window.__fake.get(docPath).assignments['Usher Back'] === name, ['schedule/' + id, uid.replace('member:', '')]);
  const [payload] = await calls(page, 'saveDepartmentAssignments');
  assert.deepEqual(payload, { departmentId: 'Usher Sisters', changes: [{ serviceId: id, duty: 'Usher Back', memberUid: uid, expectedMemberName: '' }] });

  // A month that is over shows what happened, and nothing can be changed there.
  await page.locator('#view [data-act="plan-month"][data-step="-1"]').click();
  await page.locator('#view .plan-toolbar .mc-label', { hasText: 'June 2026' }).waitFor();
  assert.ok(await grid.locator('.plan-head.is-past').count() > 0);
  assert.equal(await grid.locator('select').count(), 0);
  assert.equal(await page.locator('#view [data-act="plan-fill"]').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Fill proposes members for the usual empty duties; the leader saves them together', async () => {
  const empty = { assignments: {} };
  const fixture = { patch: { 'schedule/2026-07-18_morning': empty, 'schedule/2026-07-25_morning': empty } };
  const { context, page, errors } = await as('S. Grace', { viewport: DESKTOP, fixture });
  await tab(page, 'manage');
  await section(page, 'manage-section', 'services');
  await page.locator('#view .plan-grid').waitFor();
  await page.locator('#view [data-act="plan-fill"]').click();
  const proposed = page.locator('#view .plan-cell.is-proposed');
  await proposed.first().waitFor();
  const cells = await proposed.locator('select').evaluateAll(selects => selects.map(select => [select.dataset.service, select.dataset.duty, select.value]));
  // Usher Door and Usher Front, the duties these services usually have; not Usher Back.
  assert.deepEqual(cells.map(([id, duty]) => id + ' ' + duty).sort(), ['2026-07-18_morning Usher Door', '2026-07-18_morning Usher Front', '2026-07-25_morning Usher Door', '2026-07-25_morning Usher Front']);
  for (const id of ['2026-07-18_morning', '2026-07-25_morning']) {
    const names = cells.filter(([service]) => service === id).map(([, , value]) => value);
    assert.equal(new Set(names).size, names.length, 'no one twice in one service');
  }
  await page.locator('#view .plan-actions', { hasText: 'Fill proposed 4 duties for' }).waitFor();

  await page.locator('#view [data-act="plan-save"]').click();
  await banner(page, 'Saved 4 duties.');
  const saved = await fakeDoc(page, 'schedule/2026-07-18_morning');
  assert.ok(saved.assignments['Usher Door'] && saved.assignments['Usher Front'] && saved.planBatch);
  await page.locator('#view .plan-cell.is-proposed').first().waitFor({ state: 'detached' });
  assert.equal((await calls(page, 'saveDepartmentAssignments')).length, 1, 'one call for the whole fill');

  await page.locator('#view [data-act="plan-fill"]').click();
  await banner(page, 'The usual duties this month are all filled.');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Fill gives an usher duty to the sister praying there first, and outlines the duties no one is free for', async () => {
  const away = { availability: { recurring: {}, exceptions: { '2026-07-25': { '*': 'unavailable' } } } };
  const fixture = { patch: Object.assign({
    'schedule/2026-07-18_morning': { assignments: { 'Closing Prayer': 'S. Leah' } },
    'schedule/2026-07-25_morning': { assignments: {} }
  }, Object.fromEntries(['S. Leah', 'S. Naomi', 'S. Esther', 'S. Grace'].map(name => ['departments/Usher Sisters/members/member:' + name, away]))) };
  const { context, page, errors } = await as('S. Grace', { viewport: DESKTOP, fixture });
  await tab(page, 'manage');
  await section(page, 'manage-section', 'services');
  await page.locator('#view .plan-grid').waitFor();
  // Leah prays at that service: she is the first choice for an usher duty there, and the list says why.
  const door = page.locator('#view select[data-service="2026-07-18_morning"][data-duty="Usher Door"]');
  assert.match(await door.locator('option').nth(1).textContent(), /^S\. Leah \(Closing Prayer\b/);
  await page.locator('#view [data-act="plan-fill"]').click();
  await page.locator('#view .plan-cell.is-proposed').first().waitFor();
  assert.equal(await door.inputValue(), 'member:S. Leah');
  const front = await page.locator('#view select[data-service="2026-07-18_morning"][data-duty="Usher Front"]').inputValue();
  assert.ok(front && front !== 'member:S. Leah', 'one usher duty with her prayer');
  // Everyone is away on the 25th: those duties stay empty, outlined, with the reason.
  const outlined = page.locator('#view .plan-cell.is-unfilled');
  assert.equal(await outlined.count(), 2);
  assert.equal(await outlined.first().locator('.plan-note').innerText(), 'No one free then');
  await page.locator('#view .plan-actions', { hasText: 'Fill proposed 2 duties for' }).waitFor();
  await page.locator('#view .plan-actions', { hasText: '1 usher also prays there. 2 duties have no one free.' }).waitFor();
  await page.locator('#view [data-act="plan-save"]').click();
  await banner(page, 'Saved 2 duties.');
  const saved = await fakeDoc(page, 'schedule/2026-07-18_morning');
  assert.equal(saved.assignments['Closing Prayer'], 'S. Leah');
  assert.equal(saved.assignments['Usher Door'], 'S. Leah');
  assert.equal(await page.locator('#view .plan-cell.is-unfilled').count(), 0, 'the outlines go once the fill is saved');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Opening Prayer goes to its default: Fill proposes them, a Worship leader changes them, a new service starts with them', async () => {
  const fixture = { patch: { 'schedule/2026-07-18_morning': { assignments: {} } } };
  const { context, page, errors } = await as('E. Joseph', { viewport: DESKTOP, fixture });
  await tab(page, 'manage');
  await manageDepartment(page, 'Worship');
  await page.locator('#view .plan-grid').waitFor();
  const sermon = page.locator('#view select[data-service="2026-07-18_morning"][data-duty="Sermon"]');
  assert.ok((await sermon.locator('option').allTextContents()).some(text => /^B\. Samuel \(default\b/.test(text)), 'the default is marked in the list');
  await page.locator('#view [data-act="plan-fill"]').click();
  await page.locator('#view .plan-cell.is-proposed').first().waitFor();
  assert.equal(await sermon.inputValue(), 'member:B. Samuel');
  const given = await page.locator('#view select[data-service="2026-07-18_morning"]').evaluateAll(selects => selects.map(select => select.value));
  assert.equal(given.filter(value => value === 'member:B. Samuel').length, 1, 'the default gets no other duty');
  await page.locator('#view [data-act="plan-discard"]').click();

  await section(page, 'manage-section', 'departments');
  const choice = page.locator('#view select[data-change="duty-default"][data-duty="Sermon"]');
  assert.equal(await choice.inputValue(), 'B. Samuel');
  await choice.selectOption('B. Caleb');
  await banner(page, 'B. Caleb is the default for Opening Prayer.');
  assert.deepEqual(await calls(page, 'setDutyDefault'), [{ duty: 'Sermon', memberName: 'B. Caleb' }]);
  assert.deepEqual((await fakeDoc(page, 'app/settings')).dutyDefaults, { Sermon: 'B. Caleb' });
  assert.deepEqual(errors, []);
  await context.close();

  // An administrator adds a service: it starts with the default on Opening Prayer.
  const admin = await as('B. Adam', { viewport: DESKTOP });
  await tab(admin.page, 'manage');
  await section(admin.page, 'manage-section', 'home');
  await admin.page.locator('#view [data-act="manage-new-service"]').click();
  const form = admin.page.locator('#view form[data-act="service-add"]');
  await form.locator('input[name="date"]').fill('2026-07-16');
  await form.locator('select[name="service"]').selectOption('Evening');
  await form.locator('select[name="worship"]').selectOption('Pentecost');
  await form.locator('button[type="submit"]').click();
  await admin.page.waitForFunction(() => window.__fake.get('schedule/2026-07-16_evening'));
  assert.deepEqual((await fakeDoc(admin.page, 'schedule/2026-07-16_evening')).assignments, { Sermon: 'B. Samuel' });
  assert.deepEqual(admin.errors, []);
  await admin.context.close();
});

test('on a phone the month is one list, and a service opens in place', async () => {
  const { context, page, errors } = await as('S. Grace');
  await tab(page, 'manage');
  await section(page, 'manage-section', 'services');
  await page.locator('#view .plan-days .plan-day').first().waitFor();
  assert.equal(await page.locator('#view .plan-grid').count(), 0);
  const id = '2026-07-14_evening';
  await page.locator(`#view .plan-day [data-act="plan-open"][data-service="${id}"]`).click();
  await page.locator(`#view .plan-day .plan-detail[data-service="${id}"]`).waitFor();
  await page.locator('#view .plan-detail [data-act="plan-close"]').click();
  await page.locator('#view .plan-detail').waitFor({ state: 'detached' });
  await page.locator('#view [data-act="plan-month"][data-step="1"]').click();
  await page.locator('#view .plan-toolbar .mc-label', { hasText: 'August 2026' }).waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test('an administrator links the Sheet, checks it, and adds a year of services', async () => {
  const { context, page, errors } = await as('B. Adam', { viewport: DESKTOP });
  await tab(page, 'manage');
  await section(page, 'manage-section', 'features');
  const toggle = page.locator('#view input[data-feature="sheetWrite"], #view [data-change="feature"][data-id="sheetWrite"]');
  if (await toggle.count()) assert.equal(await toggle.first().isChecked(), false, 'writing to the Sheet starts off');
  await section(page, 'manage-section', 'data');
  const link = page.locator('#view [data-change="sheet-edit-link"]');
  await link.fill('https://docs.google.com/spreadsheets/d/ABCDEFGHIJKLMNOPQRSTUVWXYZ0123/edit#gid=0');
  await link.press('Tab');
  await banner(page, 'Sheet link saved. Check the Sheet next.');
  assert.equal((await fakeDoc(page, 'app/settings')).sheetId, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123');
  await page.locator('#view [data-act="sheet-check"]').click();
  await page.locator('#view .sheet-check', { hasText: 'Read 40 services from 2026 Entry.' }).waitFor();
  await page.locator('#view .sheet-check li', { hasText: 'Usher Door' }).waitFor();

  page.once('dialog', dialog => dialog.accept());
  await page.locator('#view form[data-act="year-add"] button[type="submit"]').click();
  await banner(page, 'Added 225 services.');
  assert.equal((await fakeDoc(page, 'schedule/2027-01-02_morning')).worship, 'Sabbath Day');

  await section(page, 'manage-section', 'services');
  const reminder = page.locator('#view .card-note', { hasText: 'Add that year\'s feast services.' });
  await reminder.waitFor();
  await reminder.locator('[data-act="feast-done"]').click();
  await reminder.waitFor({ state: 'detached' });
  assert.equal((await fakeDoc(page, 'app/settings')).feastNotice, null);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a department leader imports the Sheet and checks it, and sees nothing else in Data', async () => {
  const { context, page, errors } = await as('S. Grace', { viewport: DESKTOP });
  await page.evaluate(() => window.__fake.set('app/settings', Object.assign({}, window.__fake.get('app/settings'), { sheetId: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123' })));
  await tab(page, 'manage');
  await section(page, 'manage-section', 'data');
  for (const hidden of ['form[data-act="member-rename"]', '[data-change="sheet-edit-link"]', '[data-change="sheet-url"]', 'form[data-act="year-add"]', '[data-act="backup-download"]']) {
    assert.equal(await page.locator('#view ' + hidden).count(), 0, hidden + ' is for administrators');
  }
  await page.locator('#view [data-act="sheet-import"]').click();
  await banner(page, 'The schedule already matches the Sheet.');
  await page.locator('#view .hint', { hasText: 'Last import: ' }).waitFor();
  await page.locator('#view [data-act="sheet-check"]').click();
  await page.locator('#view .sheet-check', { hasText: 'Read 40 services from 2026 Entry.' }).waitFor();
  assert.equal((await calls(page, 'syncSheetNow')).length, 1);
  // Manage home's Data row says when the Sheet was last imported.
  await section(page, 'manage-section', 'home');
  await page.locator('#view .manage-tool[data-section="data"]', { hasText: 'Google Sheet: Last import: ' }).waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test('Edit assignments from a service\'s page returns to the same page and focus', async () => {
  const { context, page, errors } = await as('B. Adam', { viewport: DESKTOP });
  await page.locator('#view [data-act="schedule-day"][data-date="2026-07-18"]').click();
  await page.locator('#view .sch-card-head[data-service="2026-07-18_morning"]').click();
  const edit = page.locator('#view .sch-detail [data-act="schedule-edit"][data-service="2026-07-18_morning"]');
  await edit.click();
  await page.locator('#view .plan-detail[data-service="2026-07-18_morning"]').waitFor();
  assert.equal(await page.locator('#view .plan-toolbar .mc-label').innerText(), 'July 2026');
  await page.locator('#view [data-act="plan-back-schedule"]').click();
  await edit.waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.dataset?.service), '2026-07-18_morning');
  assert.deepEqual(errors, []);
  await context.close();
});

test('after an assignment changes, Back to Schedule still lands on the service', async () => {
  const { context, page, errors } = await as('B. Adam', { viewport: DESKTOP });
  const id = '2026-07-18_morning';
  const chosen = await page.evaluate(id => {
    const service = window.__fake.get('schedule/' + id);
    const entries = Object.entries(service.assignments);
    const counts = new Map();
    entries.forEach(([, name]) => counts.set(name, (counts.get(name) || 0) + 1));
    const [duty, name] = entries.find(([, member]) => counts.get(member) === 1);
    return { duty, name };
  }, id);
  await page.locator('#view [data-act="schedule-day"][data-date="2026-07-18"]').click();
  await page.locator(`#view .sch-card-head[data-service="${id}"]`).click();
  await page.locator(`#view .sch-detail [data-act="schedule-edit"][data-service="${id}"]`).click();
  await page.locator(`#view .plan-detail[data-service="${id}"]`).waitFor();
  const field = page.locator(`#view .plan-detail select[data-service="${id}"][data-duty="${chosen.duty}"]`);
  await field.waitFor();
  const current = await field.inputValue();
  const replacement = await field.locator('option').evaluateAll((options, current) => options.find(option => option.value && option.value !== current && option.value !== '__keep' && !option.disabled)?.value, current);
  assert.ok(replacement);
  await field.selectOption(replacement);
  await page.waitForFunction(([id, duty, oldName]) => window.__fake.get('schedule/' + id).assignments[duty] !== oldName, [id, chosen.duty, chosen.name]);
  await page.locator('#view [data-act="plan-back-schedule"]').click();
  await page.locator(`#view .sch-detail[data-service="${id}"]`).waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.dataset?.service), id);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a scoped leader edits a service without reselecting department and returns to Schedule', async () => {
  const { context, page, errors } = await as('S. Grace', { viewport: DESKTOP });
  await page.locator('#view [data-act="schedule-day"][data-date="2026-07-18"]').click();
  await page.locator('#view .sch-card-head[data-service="2026-07-18_morning"]').click();
  const edit = page.locator('#view .sch-detail [data-act="schedule-edit"][data-service="2026-07-18_morning"]');
  await edit.waitFor();
  await edit.click();
  await page.locator('#view .plan-detail[data-service="2026-07-18_morning"]').waitFor();
  assert.equal(await page.locator('#view .manage-page-title').innerText(), 'Usher Sisters');
  await page.locator('#view [data-act="plan-back-schedule"]').click();
  await page.locator('#view .sch-detail [data-act="schedule-edit"][data-service="2026-07-18_morning"]').waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.dataset?.service), '2026-07-18_morning');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Schedule does not offer a review action for a department the leader does not manage', async () => {
  const { context, page, errors } = await as('E. Joseph');
  await scheduleDepartment(page, 'Usher Sisters');
  await page.locator('#view [data-act="schedule-day"][data-date="2026-07-18"]').click();
  await page.locator('#view .sch-card-head[data-service="2026-07-18_morning"]').click();
  await page.locator('#view .sch-detail[data-service="2026-07-18_morning"]').waitFor();
  assert.equal(await page.locator('#view [data-act="schedule-edit"]').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a phone can review a service held, from its day in the calendar, and return to it', async () => {
  const { context, page, errors } = await as('S. Grace', { now: '2026-07-11T10:00:00-07:00' });
  await page.locator('#view .sch-cell.is-held[data-date="2026-07-07"]').click();
  await page.locator('#view .sch-card.is-held .sch-card-head[data-service="2026-07-07_evening"]').click();
  const review = page.locator('#view .sch-detail [data-act="schedule-edit"][data-service="2026-07-07_evening"]');
  assert.equal(await review.innerText(), 'Review assignments');
  await review.click();
  await page.locator('#view .plan-detail[data-service="2026-07-07_evening"]').waitFor();
  await page.locator('#view [data-act="plan-back-schedule"]').click();
  await review.waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.dataset?.service), '2026-07-07_evening');
  assert.deepEqual(errors, []);
  await context.close();
});

test('draft-only Schedule keeps reviews read-only and hides edits outside pending fill scope', async () => {
  const fixture = { patch: {
    'schedule/2026-07-18_morning': { assignments: {} },
    'schedule/2026-07-25_morning': { assignments: {} }
  } };
  const { context, page, errors } = await as('S. Grace', { viewport: DESKTOP, fixture }, draftServer);
  await page.locator('#view [data-act="schedule-day"][data-date="2026-07-11"]').click();
  await page.locator('#view .sch-card-head[data-service="2026-07-11_morning"]').click();
  const review = page.locator('#view .sch-detail [data-act="schedule-edit"][data-service="2026-07-11_morning"]');
  await review.waitFor();
  assert.equal(await review.innerText(), 'Review assignments');
  await review.click();
  await page.locator('#view .plan-detail[data-service="2026-07-11_morning"]').waitFor();
  assert.equal(await page.locator('#view .plan-detail [data-change="plan-assign"]').count(), 0, 'non-proposed duties stay read-only');
  await page.locator('#view [data-act="plan-back-schedule"]').click();
  await review.waitFor();
  await page.locator('#view [data-act="schedule-back"]').click();
  await tab(page, 'manage');
  await section(page, 'manage-section', 'services');
  await page.locator('#view [data-act="plan-fill"]').click();
  await page.locator('#view .plan-cell.is-proposed').first().waitFor();
  const future = await page.evaluate(() => window.__fake.paths('schedule/').map(path => window.__fake.get(path)).filter(service => service.date.startsWith('2026-08-')).sort((a, b) => a.date.localeCompare(b.date))[0]?.date);
  assert.ok(future, 'fixture has a service in a different month');
  await tab(page, 'schedule');
  await page.locator('#view [data-act="schedule-step"][data-step="1"]').click();
  await page.locator(`#view [data-act="schedule-day"][data-date="${future}"]`).click();
  await page.locator(`#view .sch-card[data-date="${future}"] .sch-card-head`).first().click();
  await page.locator('#view .sch-detail').waitFor();
  assert.equal(await page.locator('#view [data-act="schedule-edit"]').count(), 0);
  assert.equal((await calls(page, 'saveDepartmentAssignments')).length, 0);
  await tab(page, 'manage');
  await page.locator('#view .plan-actions', { hasText: 'Fill proposed' }).waitFor();
  assert.equal((await calls(page, 'saveDepartmentAssignments')).length, 0);
  assert.deepEqual(errors, []);
  await context.close();
});
