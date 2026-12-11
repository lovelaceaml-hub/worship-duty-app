import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn } from './harness.mjs';

const SHOTS = process.env.ASSISTANT_SHOTS || '';

test('on a phone the assistant fills the space above the tabs, keeps its header after a reply and adds suggested songs', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url);
  await unlock(page);
  await signIn(page, 'B. Adam');
  const serviceId = await page.evaluate(async () => {
    const { data, ui } = await import('/app/store.js');
    const service = data.services.find(item => item.date > new Date().toISOString().slice(0, 10) &&
      item.service === 'Morning' && item.assignments?.Presider === ui.me);
    return service.date + '_morning';
  });
  await page.evaluate(async serviceId => {
    const { fb } = await import('/app/firebase.js');
    const callable = fb.callable;
    window.__payloads = [];
    fb.callable = name => name !== 'plannerAssistant' ? callable(name) : async payload => {
      window.__payloads.push(payload);
      if (payload.kind === 'history') return { data: { kind: 'history', turns: [{ at: Date.now() - 3600000, question: 'Earlier question', answer: 'Earlier answer', kind: 'answer' }] } };
      if (payload.kind === 'note') return { data: { kind: 'note', at: Date.now() } };
      return { data: { kind: 'songs', confirm: true, at: Date.now(), serviceId, date: serviceId.slice(0, 10), service: 'Morning',
        answer: 'Here is a list built around your two songs:\n- **A32 The One and Only Wish in My Heart**, as you asked\n- **312 Mother, I Am a Sinner**, as you asked\n- 311 fits the repentance theme',
        songs: [{ id: 'appx-33', number: 'A33', title: 'The One and Only Wish in My Heart', category: 'Hope', durationSec: 200 },
          { id: '312', number: '312', title: 'Mother, I Am a Sinner', category: 'Repentance', durationSec: 203 },
          { id: '001', number: '001', title: 'Holy and Honorable Day', category: 'Festival', durationSec: 124 }] } };
    };
  }, serviceId);

  await page.getByRole('button', { name: 'Open Duty Assistant', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Duty Assistant' });
  await dialog.getByText('Earlier answer').waitFor();
  const viewport = page.viewportSize();
  const box = await dialog.boundingBox();
  const tabs = await page.locator('nav.tabs').boundingBox();
  assert.ok(Math.abs(box.x - 16) <= 1 && Math.abs(viewport.width - (box.x + box.width) - 16) <= 1, 'side margins match the page');
  assert.ok(box.y >= 50 && box.y <= 90, 'starts below the app header');
  assert.ok(box.y + box.height <= tabs.y && tabs.y - (box.y + box.height) < 20, 'ends just above the tabs');
  if (SHOTS) await page.screenshot({ path: SHOTS + '/assistant-open.png' });

  await dialog.getByRole('textbox', { name: 'Message Duty Assistant' }).fill('Help me pick songs for my Presider duty. I want A32 and Mother I am a sinner');
  await dialog.getByRole('button', { name: 'Send message' }).click();
  const add = dialog.getByRole('button', { name: 'Yes', exact: true });
  await add.waitFor();
  const header = await dialog.locator('.assistant-header').boundingBox();
  assert.ok(header.y >= box.y - 1, 'the header stays in view after a reply');
  assert.equal(await dialog.evaluate(el => el.scrollTop), 0);
  const composer = await dialog.locator('.assistant-composer').boundingBox();
  assert.ok(composer.y + composer.height <= box.y + box.height, 'the composer stays inside the sheet');
  const sent = await page.evaluate(() => window.__payloads.filter(payload => payload.kind === 'question').at(-1));
  assert.equal(sent.history, undefined, 'the server keeps the conversation');
  assert.equal(await dialog.getByText('Earlier answer').count(), 1, 'the last days of conversation load');
  assert.equal(await dialog.locator('.assistant-time').count() >= 2, true, 'turns show their time');
  // The menu opens topics and earlier chats; Escape closes only the topics.
  await dialog.getByRole('button', { name: 'Topics and earlier chats' }).click();
  const topics = dialog.getByRole('region', { name: 'Topics and earlier chats' });
  await topics.getByRole('button', { name: /Earlier question/ }).waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await topics.isVisible(), false);
  assert.equal(await dialog.isVisible(), true);
  if (SHOTS) await page.screenshot({ path: SHOTS + '/assistant-songs.png' });

  await add.click();
  await page.locator('#song-root').waitFor();
  await page.waitForFunction(id => window.__fake.get('setlists/' + id)?.songs?.includes('312'), serviceId);
  const saved = await page.evaluate(id => window.__fake.get('setlists/' + id).songs, serviceId);
  assert.deepEqual(saved, ['001', '015', 'appx-33', '312']);
  if (SHOTS) await page.screenshot({ path: SHOTS + '/presider-after-add.png' });
  assert.deepEqual(errors, []);
});

test('a member who leads nothing can ask in their own view, without imports or planning shortcuts', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url);
  await unlock(page);
  await signIn(page, 'S. Leah');
  await page.evaluate(async () => {
    const { fb } = await import('/app/firebase.js');
    const callable = fb.callable;
    window.__payloads = [];
    fb.callable = name => name !== 'plannerAssistant' ? callable(name) : async payload => {
      window.__payloads.push(payload);
      if (payload.kind !== 'question') return { data: { kind: payload.kind, turns: [] } };
      return { data: { kind: 'answer', at: Date.now(), answer: '1. Open My Duties.\n2. Tap the swap button on the duty.' } };
    };
  });
  await page.getByRole('button', { name: 'Open Duty Assistant', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Duty Assistant' });
  await dialog.locator('.assistant-header').getByText('Your schedule').waitFor();
  assert.equal(await dialog.getByRole('button', { name: 'Add attachment' }).isVisible(), false);
  assert.equal(await dialog.getByRole('button', { name: /Show gaps|Draft empty duties/ }).count(), 0);
  await dialog.getByRole('button', { name: /Request a change/ }).click();
  await dialog.getByText('Tap the swap button on the duty.').waitFor();
  const sent = await page.evaluate(() => window.__payloads.filter(payload => payload.kind === 'question').at(-1));
  assert.equal(sent.department, 'Mine');
  assert.equal(sent.kind, 'question');
  if (SHOTS) await page.screenshot({ path: SHOTS + '/member-view.png' });
  assert.deepEqual(errors, []);
});
