import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn, openAssistant } from './harness.mjs';

/* Attaching a photo or file in Little on a phone (Anthony, 2026-12-26: it
   "doesn't do anything when I select photos or attach a file"). Every choice
   must either reach the assistant or say why not. Made-up files only. */
const DUO = { width: 466, height: 678 };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWBkAAAAASUVORK5CYII=', 'base64');

async function open(t, { slowHistory = false } = {}) {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url, { viewport: DUO });
  await unlock(page);
  await signIn(page, 'S. Grace');
  await page.evaluate(async slow => {
    const { fb } = await import('/app/firebase.js');
    const callable = fb.callable;
    window.__sent = [];
    fb.callable = name => name !== 'plannerAssistant' ? callable(name) : async payload => {
      if (payload.kind === 'history') {
        if (slow) await new Promise(resolve => { window.__history = resolve; });
        return { data: { kind: 'history', turns: [] } };
      }
      window.__sent.push({ kind: payload.kind, note: payload.note, mimeType: payload.source.mimeType, size: payload.source.data?.length });
      return { data: { kind: 'import', rows: [], skipped: 0, reasons: [], skippedDetails: [], documentType: 'unknown', documentNote: 'Made-up reply.', items: [] } };
    };
  }, slowHistory);
  await openAssistant(page);
  const dialog = page.getByRole('dialog', { name: 'Little Assistant' });
  const pick = async option => {
    await dialog.getByRole('button', { name: 'Add attachment' }).click();
    const chooser = page.waitForEvent('filechooser');
    await dialog.locator('.assistant-option', { hasText: option }).click();
    return chooser;
  };
  return { page, dialog, errors, pick, sent: () => page.evaluate(() => window.__sent) };
}

test('a photo still arrives when the chat redraws while the photo picker is open', async t => {
  const { page, dialog, errors, pick, sent } = await open(t, { slowHistory: true });
  await dialog.getByRole('textbox', { name: 'Ask Little Assistant' }).fill('Read this');
  const chooser = await pick('Photos');
  await page.evaluate(() => window.__history());
  await page.waitForTimeout(200);
  await chooser.setFiles({ name: 'schedule.png', mimeType: 'image/png', buffer: PNG });
  await dialog.getByText('Made-up reply.').waitFor();
  assert.equal((await sent()).length, 1);
  assert.equal(await dialog.getByRole('textbox', { name: 'Ask Little Assistant' }).inputValue(), '');
  await dialog.getByText('Read this · schedule.png').locator('visible=true').first().waitFor();
  assert.equal((await sent())[0].note, 'Read this', 'the typed words go with the photo');
  assert.deepEqual(errors, []);
});

test('a photo over 4 MB is made smaller on the phone and sent', async t => {
  const { page, dialog, errors, pick, sent } = await open(t);
  const photo = Buffer.from(await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 3000, height: 2000 });
    canvas.getContext('2d').fillRect(0, 0, 900, 900);
    return canvas.toDataURL('image/jpeg').split(',')[1];
  }), 'base64');
  const chooser = await pick('Photos');
  // Padding after the picture keeps it readable and makes the file 5 MB.
  await chooser.setFiles({ name: 'IMG_0001.jpg', mimeType: 'image/jpeg', buffer: Buffer.concat([photo, Buffer.alloc(5 * 1024 * 1024)]) });
  await dialog.getByText('Made-up reply.').waitFor();
  const [call] = await sent();
  assert.equal(call.mimeType, 'image/jpeg');
  assert.ok(call.size < 4 * 1024 * 1024);
  assert.deepEqual(errors, []);
});

test('a file Little cannot use says so in the chat and is not sent', async t => {
  const { dialog, errors, pick, sent } = await open(t);
  assert.equal(await dialog.locator('#assistant-file').getAttribute('accept'), null, 'the phone greys nothing out');
  await (await pick('Files')).setFiles({ name: 'notes.docx', mimeType: '', buffer: Buffer.from('PK') });
  const error = dialog.locator('.assistant-error');
  await error.getByText(/can’t read that kind of file/).waitFor();
  assert.ok(await error.isVisible());
  await (await pick('Files')).setFiles({ name: 'IMG_0002.HEIC', mimeType: '', buffer: Buffer.alloc(900, 1) });
  await error.getByText(/could not open that photo/).waitFor();
  assert.deepEqual(await sent(), []);
  assert.deepEqual(errors, []);
});

/* Safari moves focus to the sheet when Camera, Photos or Files is pressed, and
   alone runs an onfocusout property, so this calls it as Safari would. */
test('the attachment menu stays open for the tap when Safari moves focus to the sheet', async t => {
  const { page, dialog, errors } = await open(t);
  const menu = dialog.locator('.assistant-attachments');
  await dialog.getByRole('button', { name: 'Add attachment' }).click();
  await dialog.evaluate(sheet => {
    const event = new FocusEvent('focusout', { bubbles: true, relatedTarget: sheet });
    if (typeof sheet.onfocusout === 'function') sheet.onfocusout(event);
    document.activeElement.dispatchEvent(event);
  });
  assert.equal(await menu.isVisible(), true, 'the tap can still reach Photos');
  const chooser = page.waitForEvent('filechooser');
  await dialog.locator('.assistant-option', { hasText: 'Photos' }).click();
  await chooser;
  await dialog.getByRole('textbox', { name: 'Ask Little Assistant' }).click();
  assert.equal(await menu.isVisible(), false, 'a tap elsewhere still closes the menu');
  assert.deepEqual(errors, []);
});

test('leaving the camera or file picker without a choice keeps Little open', async t => {
  const { dialog, errors } = await open(t);
  await dialog.getByRole('textbox', { name: 'Ask Little Assistant' }).fill('Still here');
  for (const id of ['assistant-camera', 'assistant-photos', 'assistant-file']) {
    await dialog.locator('#' + id).evaluate(input => input.dispatchEvent(new Event('cancel', { bubbles: true })));
    assert.equal(await dialog.isVisible(), true, id);
  }
  assert.equal(await dialog.getByRole('textbox', { name: 'Ask Little Assistant' }).inputValue(), 'Still here');
  await dialog.evaluate(sheet => sheet.dispatchEvent(new Event('cancel', { cancelable: true })));
  assert.equal(await dialog.isVisible(), false, 'the sheet’s own cancel still closes it');
  assert.deepEqual(errors, []);
});
