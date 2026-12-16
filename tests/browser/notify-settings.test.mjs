/* Settings, Notifications: a switch for each kind of alert that applies to
   the member, saved as their own choices (notifyPrefs/{memberId}), and the
   Day before / Morning of reminder time. Fake Firebase, made-up members.
   Run: node --test tests/browser/notify-settings.test.mjs */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn } from './harness.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser?.close(); server?.stop(); });

async function settingsAs(member) {
  const opened = await openPage(browser, server.url);
  await unlock(opened.page);
  await signIn(opened.page, member);
  await opened.page.locator('.header [data-act="open-side-menu"]').click();
  await opened.page.locator('[data-slot="menu"] [data-view="settings"]').click();
  await opened.page.locator('.notify-prefs[data-loaded="true"]').waitFor();
  return opened;
}

const kinds = page => page.locator('.notify-prefs input[data-change="notify-type"]').evaluateAll(inputs => inputs.map(input => input.dataset.type));
const saved = (page, id) => page.evaluate(path => window.__fake.get(path), 'notifyPrefs/' + id);

test('a member turns a kind on and picks Morning of; both are saved as their own and read back after signing in again', async () => {
  const { context, page, errors } = await settingsAs('S. Naomi');
  assert.deepEqual(await kinds(page), ['newDuty', 'reminder', 'dutyChanges', 'requests'], 'no song reminders for a member who does not preside');
  assert.equal(await saved(page, 'S. Naomi'), undefined, 'nothing is saved until the member chooses');
  const changes = page.locator('.notify-prefs input[data-type="dutyChanges"]');
  assert.equal(await changes.isChecked(), false, 'off by default');
  await changes.click();
  await page.waitForFunction(() => window.__fake.get('notifyPrefs/S. Naomi')?.dutyChanges === true);
  const record = await saved(page, 'S. Naomi');
  assert.equal(record.name, 'S. Naomi');
  assert.equal(record.newDuty, true);
  assert.equal(record.reminderTime, 'dayBefore');

  // The switch: 51 x 31, a green track when on.
  // Found and measured in one step: a redraw after the save replaces the
  // row, so a handle resolved earlier could be detached by now.
  const look = await page.evaluate(() => {
    const input = document.querySelector('.notify-prefs input[data-type="dutyChanges"]');
    const style = getComputedStyle(input);
    const knob = getComputedStyle(input, '::after');
    return { width: style.width, height: style.height, track: style.backgroundColor, knob: knob.width };
  });
  assert.deepEqual(look, { width: '51px', height: '31px', track: 'rgb(63, 170, 74)', knob: '27px' });

  await page.locator('.notify-segmented [data-value="morningOf"]').click();
  await page.waitForFunction(() => window.__fake.get('notifyPrefs/S. Naomi')?.reminderTime === 'morningOf');
  await page.locator('.notify-segmented[data-choice="1"] [data-value="morningOf"][aria-checked="true"]').waitFor();

  // Saved in Firestore, not on the device: after signing out and in again
  // the choices are read back from there.
  await page.locator('.header [data-act="open-side-menu"]').click();
  await page.locator('[data-slot="menu"] [data-act="sign-out"]').click();
  await signIn(page, 'S. Naomi');
  await page.locator('.header [data-act="open-side-menu"]').click();
  await page.locator('[data-slot="menu"] [data-view="settings"]').click();
  await page.locator('.notify-prefs[data-loaded="true"]').waitFor();
  assert.equal(await page.locator('.notify-prefs input[data-type="dutyChanges"]').isChecked(), true);
  await page.locator('.notify-segmented [data-value="morningOf"][aria-checked="true"]').waitFor();
  assert.deepEqual(errors, []);
  await context.close();
});

test('turning reminders off saves it and hides the reminder time', async () => {
  const { context, page, errors } = await settingsAs('S. Naomi');
  await page.locator('.notify-time-row').waitFor();
  await page.locator('.notify-prefs input[data-type="reminder"]').click();
  await page.waitForFunction(() => window.__fake.get('notifyPrefs/S. Naomi')?.reminder === false);
  await page.locator('.notify-time-row').waitFor({ state: 'detached' });
  assert.deepEqual(errors, []);
  await context.close();
});

test('a Presider sees song reminders; a leader sees requests in their departments', async () => {
  let { context, page } = await settingsAs('B. Caleb');
  assert.ok((await kinds(page)).includes('songs'));
  await context.close();
  ({ context, page } = await settingsAs('S. Grace'));
  await page.locator('.notify-type', { hasText: 'New requests in your departments, and answers to yours' }).waitFor();
  await context.close();
});
