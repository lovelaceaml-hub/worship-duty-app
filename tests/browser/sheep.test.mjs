import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn } from './harness.mjs';

/* The round Little Assistant button is the notification light: a red sheep
   when a duty needs a replacement, with the reason as its description, while
   its name stays "Little Assistant". */
test('the assistant sheep turns red when a duty needs a replacement', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const id = '2026-07-18_morning';
  const { page, errors } = await openPage(browser, server.url, {
    fixture: { patch: { ['schedule/' + id]: {
      assignments: { 'Usher Door': 'S. Leah' },
      needsReplacement: { 'Usher Door': { memberName: 'S. Leah', at: 1 } }
    } } }
  });
  await unlock(page);
  await signIn(page, 'B. Adam');
  const sheep = page.getByRole('button', { name: 'Little Assistant', exact: true });
  await sheep.waitFor({ state: 'visible' });
  await page.waitForFunction(() => document.querySelector('.assistant-launch')?.dataset.alert === 'x');
  const state = await sheep.evaluate(button => ({
    description: button.getAttribute('aria-description'),
    image: button.querySelector('img').getAttribute('src'),
    ring: getComputedStyle(button).getPropertyValue('--ring').trim()
  }));
  assert.equal(state.description, '1 duty needs a replacement');
  assert.match(state.image, /assets\/sheep\/x\.webp/);
  assert.equal(state.ring, '#e2413b');
  const loaded = await sheep.evaluate(button => new Promise(done => {
    const img = button.querySelector('img');
    if (img.complete) done(img.naturalWidth); else img.onload = () => done(img.naturalWidth);
  }));
  assert.equal(loaded, 192, 'the sheep image is served');
  assert.deepEqual(errors, []);
});

/* With something waiting, a tap opens the chat with every waiting item,
   most important first, as Little's own messages above the welcome, each
   with a button to where it is handled. A request of the member's own that
   a leader approved turns up green and clears on My Duties. */
const waitingFixture = { patch: {
  'schedule/2026-07-18_morning': { assignments: { 'Usher Door': 'S. Leah' }, needsReplacement: { 'Usher Door': { memberName: 'S. Leah', at: 1 } } },
  'requests/2026-07-25_morning_adam': { id: '2026-07-25_morning_adam', svcId: '2026-07-25_morning', name: 'B. Adam', memberId: 'B. Adam',
    requesterUid: 'member:B. Adam', date: '2026-07-25', service: 'Morning', duty: 'Usher Door', department: 'Usher Brothers', note: '', status: 'approved', createdAt: 1 }
} };

test('a coloured sheep opens the chat with what is waiting as Little’s messages, and their buttons work', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url, { fixture: waitingFixture });
  await unlock(page);
  await signIn(page, 'B. Adam');
  const sheep = page.locator('.assistant-launch');
  await page.waitForFunction(() => document.querySelector('.assistant-launch')?.dataset.alert === 'x');
  assert.equal(await sheep.getAttribute('aria-haspopup'), 'dialog');
  await sheep.click();
  const dialog = page.getByRole('dialog', { name: 'Little Assistant' });
  await dialog.waitFor();
  assert.equal(await page.locator('#little-card').count(), 0, 'no separate card');
  const notes = dialog.locator('.assistant-noticed .little-note');
  assert.deepEqual(await notes.evaluateAll(rows => rows.map(row => [row.dataset.alert, row.querySelector('.little-go').textContent,
    !!row.querySelector('.little-avatar'), !!row.querySelector('.little-bubble .little-dot'), getComputedStyle(row.querySelector('.little-dot')).backgroundColor])),
  [['x', 'Review', true, true, 'rgb(226, 65, 59)'], ['warning', 'Review', true, true, 'rgb(224, 162, 16)'], ['check', 'See duties', true, true, 'rgb(63, 170, 74)']]);
  assert.deepEqual(await notes.evaluateAll(rows => rows.map(row => row.style.animationDelay)), ['0ms', '60ms', '120ms'], 'one after another');
  assert.equal(await dialog.locator('.assistant-noticed .little-text').first().innerText(), 'Replacement\n1 duty needs a replacement');
  // Round 7: only Little's messages, no greeting or suggested questions.
  assert.deepEqual(await dialog.locator('.assistant-welcome > *').evaluateAll(all => all.map(el => el.className.split(' ')[0])),
    ['assistant-noticed']);
  await dialog.getByRole('textbox', { name: 'Ask Little Assistant' }).waitFor();

  // An item goes to where it is handled: the approval to My Duty on the Schedule, which marks it seen.
  await dialog.getByRole('button', { name: 'See duties: Your change request was approved' }).click();
  await page.waitForFunction(() => !!document.querySelector('#view .schedule-calendar.is-mine'));
  assert.equal(await dialog.isVisible(), false);
  await sheep.click();
  await dialog.waitFor();
  assert.deepEqual(await notes.evaluateAll(rows => rows.map(row => row.dataset.alert)), ['x', 'warning'], 'green clears once seen');

  // A leader item goes to Manage home and stays until handled; Enter on the sheep opens the chat again.
  await notes.first().locator('.little-go').click();
  await page.waitForFunction(() => document.documentElement.dataset.screen === 'manage');
  assert.equal(await page.locator('.manage-page').getAttribute('data-page'), 'home');
  assert.equal(await sheep.getAttribute('data-alert'), 'none', 'white again once Little has been opened: nothing new');
  await sheep.focus();
  await page.keyboard.press('Enter');
  await dialog.waitFor();
  assert.deepEqual(await notes.evaluateAll(rows => rows.map(row => row.dataset.alert)), ['x', 'warning']);
  assert.deepEqual(errors, []);
});

/* Each of Little's messages has a clear button, and Clear all takes them all;
   a cleared one stays cleared after a reload until it changes. */
test('Little’s messages can be cleared one at a time or all at once', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url, { fixture: waitingFixture });
  await unlock(page);
  await signIn(page, 'B. Adam');
  const sheep = page.locator('.assistant-launch');
  await page.waitForFunction(() => document.querySelector('.assistant-launch')?.dataset.alert === 'x');
  await sheep.click();
  const dialog = page.getByRole('dialog', { name: 'Little Assistant' });
  await dialog.waitFor();
  const notes = dialog.locator('.assistant-noticed .little-note');
  assert.equal(await notes.count(), 3);
  await dialog.getByRole('button', { name: 'Clear: 1 duty needs a replacement' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.assistant-noticed .little-note').length === 2);
  assert.deepEqual(await notes.evaluateAll(rows => rows.map(row => row.dataset.alert)), ['warning', 'check']);
  await dialog.locator('.little-clear-all [data-act="little-clear"]', { hasText: 'Clear all' }).click();
  await dialog.locator('.assistant-noticed').waitFor({ state: 'detached' });
  await page.reload();
  await page.locator('.assistant-launch').waitFor(); // the device stays unlocked and signed in
  await page.locator('.assistant-launch').click();
  await dialog.waitFor();
  assert.equal(await dialog.locator('.assistant-noticed').count(), 0, 'cleared messages stay cleared');
  assert.deepEqual(errors, []);
});

test('the white sheep opens the chat on the usual welcome', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  // No services, so nothing is waiting.
  const { page, errors } = await openPage(browser, server.url, { fixture: { emptySchedule: true } });
  await unlock(page);
  await signIn(page, 'S. Naomi');
  const sheep = page.locator('.assistant-launch');
  await sheep.waitFor();
  assert.equal(await sheep.getAttribute('data-alert'), 'none');
  assert.equal(await sheep.getAttribute('aria-expanded'), null);
  await sheep.click();
  const dialog = page.getByRole('dialog', { name: 'Little Assistant' });
  await dialog.locator('.assistant-hello').waitFor();
  assert.equal(await dialog.locator('.assistant-welcome .assistant-starters, .assistant-activity').count(), 0, 'no suggested questions');
  assert.equal(await page.locator('#little-card').count(), 0);
  assert.equal(await dialog.locator('.assistant-noticed').count(), 0);
  assert.deepEqual(errors, []);
});

/* What is waiting shows after earlier messages, as the newest of Little's
   messages when the chat opens, and stays above anything asked next. */
test('Little’s waiting messages stay above what is asked next', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url, { fixture: waitingFixture });
  await unlock(page);
  await signIn(page, 'B. Adam');
  await page.waitForFunction(() => document.querySelector('.assistant-launch')?.dataset.alert === 'x');
  await page.locator('.assistant-launch').click();
  const dialog = page.getByRole('dialog', { name: 'Little Assistant' });
  await dialog.locator('.assistant-noticed').waitFor();
  // Show gaps (from the topics menu) answers on this device, without asking the server.
  await dialog.locator('.assistant-header [data-act="assistant-topics"].assistant-menu').click();
  await dialog.getByRole('button', { name: 'Show gaps' }).click();
  await dialog.locator('.assistant-message .assistant-answer').first().waitFor();
  assert.deepEqual(await dialog.locator('.assistant-thread > *').evaluateAll(all => all.map(el => el.className)), ['assistant-noticed', 'assistant-message']);
  assert.deepEqual(errors, []);
});

/* ---- Little floats, and can be dragged ---- */

/* The sheep's box, the bar's box, and the view, on the page. */
async function layout(page) {
  return page.evaluate(() => {
    const box = el => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom }; };
    return { sheep: box(document.querySelector('.assistant-launch')), bar: box(document.querySelector('nav.tabs')),
      header: box(document.querySelector('.app > .header')), width: document.documentElement.clientWidth, height: innerHeight };
  });
}

/* A finger on the sheep, moved in steps and lifted (CDP touch events). */
async function dragSheep(page, to) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  const { sheep } = await layout(page);
  const from = { x: sheep.x + sheep.width / 2, y: sheep.y + sheep.height / 2 };
  const touch = (type, point) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [{ x: Math.round(point.x), y: Math.round(point.y), id: 1 }] : [] });
  await touch('touchStart', from);
  for (let step = 1; step <= 8; step++) await touch('touchMove', { x: from.x + (to.x - from.x) * step / 8, y: from.y + (to.y - from.y) * step / 8 });
  const scrolled = await page.evaluate(() => scrollY);
  await touch('touchEnd');
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await cdp.detach();
  return scrolled;
}

test('Little floats above the bar at the bottom right, drags to a side, and stays there', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { context, page, errors } = await openPage(browser, server.url, { fixture: waitingFixture });
  await unlock(page);
  await signIn(page, 'B. Adam');
  await page.waitForFunction(() => document.querySelector('.assistant-launch')?.dataset.alert === 'x');

  // The bar gives the tabs its full width; the sheep is 12px off the right and 12px above the bar.
  const start = await layout(page);
  assert.equal(Math.round(start.width - start.sheep.right), 12, '12px from the right edge');
  assert.equal(Math.round(start.bar.y - start.sheep.bottom), 12, '12px above the bar');
  const tabs = await page.locator('nav.tabs .tab:visible').evaluateAll(all => all.map(tab => tab.getBoundingClientRect()).map(r => [r.left, r.right]));
  assert.ok(Math.abs(tabs[0][0] - (start.width - tabs.at(-1)[1])) <= 1, 'the tabs are centred in the bar');

  // A tap opens the chat.
  const chat = page.locator('#schedule-assistant-dialog');
  await page.locator('.assistant-launch').click();
  await page.locator('#schedule-assistant-dialog[open]').waitFor();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('#schedule-assistant-dialog').open);

  // A finger drags it up and to the left; it follows, the page does not scroll, and it snaps to the left edge.
  const scrolled = await dragSheep(page, { x: 150, y: 420 });
  assert.equal(scrolled, 0, 'the page does not scroll while dragging the sheep');
  await page.waitForTimeout(100);
  const moved = await layout(page);
  assert.equal(Math.round(moved.sheep.x), 12, 'snapped to the left edge');
  assert.ok(Math.abs(moved.sheep.y + moved.sheep.height / 2 - 420) <= 2, 'kept the height it was let go at');
  assert.equal(await chat.evaluate(dialog => dialog.open), false, 'a drag does not open the chat');
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('wds-little-spot')));
  assert.equal(stored.edge, 'left');
  assert.ok(stored.y > 0 && stored.y < 1);

  // It never goes under the header or the bar.
  await dragSheep(page, { x: 300, y: 2 });
  const high = await layout(page);
  assert.ok(high.sheep.y >= high.header.bottom, 'stays below the header');
  assert.equal(Math.round(high.width - high.sheep.right), 12, 'snapped to the right edge');
  await dragSheep(page, { x: 40, y: 845 });
  const low = await layout(page);
  assert.ok(low.sheep.bottom <= low.bar.y, 'stays above the bar');

  // It is remembered after a reload.
  await dragSheep(page, { x: 30, y: 300 });
  const before = (await layout(page)).sheep;
  await page.reload();
  await unlock(page).catch(() => {});
  await page.locator('.assistant-launch.is-floating').waitFor();
  await page.waitForTimeout(300);
  const after = (await layout(page)).sheep;
  assert.deepEqual([Math.round(after.x), Math.round(after.y)], [Math.round(before.x), Math.round(before.y)], 'the spot survives a reload');
  assert.deepEqual(errors, []);
  await context.close();
});

test('a moved Little opens the chat on a tap, and a double tap puts it back; there is no Move Little', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { context, page, errors } = await openPage(browser, server.url, { fixture: waitingFixture });
  await page.evaluate(() => localStorage.setItem('wds-little-spot', JSON.stringify({ edge: 'left', y: 0 })));
  await unlock(page);
  await signIn(page, 'B. Adam');
  await page.waitForFunction(() => document.querySelector('.assistant-launch')?.dataset.alert === 'x');
  const sheep = page.locator('.assistant-launch');
  const at = await layout(page);
  assert.equal(Math.round(at.sheep.x), 12);
  assert.ok(at.sheep.y >= at.header.bottom && at.sheep.y < 140, 'top left, below the header');

  // A tap on a moved sheep opens the chat (after the double-tap wait).
  const chat = page.locator('#schedule-assistant-dialog');
  await sheep.click();
  await page.locator('#schedule-assistant-dialog[open] .assistant-noticed').waitFor();
  assert.equal(await page.getByText('Move Little').count(), 0, 'no Move Little in the chat');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('#schedule-assistant-dialog').open);

  // A double tap on a moved sheep puts it back, without opening the chat.
  await page.evaluate(() => localStorage.setItem('wds-little-spot', JSON.stringify({ edge: 'left', y: 0.4 })));
  await page.setViewportSize({ width: 390, height: 851 });
  await page.waitForTimeout(100);
  assert.equal(Math.round((await layout(page)).sheep.x), 12);
  await sheep.dblclick();
  await page.waitForTimeout(400);
  assert.equal(await chat.evaluate(dialog => dialog.open), false);
  const back = await layout(page);
  assert.equal(Math.round(back.width - back.sheep.right), 12);
  assert.equal(Math.round(back.bar.y - back.sheep.bottom), 12);
  assert.equal(await page.evaluate(() => localStorage.getItem('wds-little-spot')), null);

  // A long press (or the context-menu key) opens the chat too; nowhere offers Move Little.
  await sheep.dispatchEvent('contextmenu');
  await page.locator('#schedule-assistant-dialog[open]').waitFor();
  assert.equal(await page.locator('#little-card, [data-act="little-move"]').count(), 0);
  assert.equal(await page.getByText('Move Little').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('a long press on the white sheep opens the chat on the welcome', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { context, page, errors } = await openPage(browser, server.url, { fixture: { emptySchedule: true } });
  await unlock(page);
  await signIn(page, 'S. Naomi');
  const sheep = page.locator('.assistant-launch');
  await sheep.waitFor();
  const box = await sheep.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await page.getByRole('dialog', { name: 'Little Assistant' }).locator('.assistant-hello').waitFor();
  assert.equal(await page.locator('#little-card').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});
