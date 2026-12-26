import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { startServer, launch, openPage, unlock, signIn, openAssistant, littleTopic } from './harness.mjs';

test('draft preview identifies the signed-in leader, formats answers and stages an import without a schedule write', async t => {
  const server = await startServer('.', { draftOnly: true });
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url, {
    fixture: { patch: { 'schedule/2026-07-18_morning': { assignments: {} } } }
  });
  await unlock(page);
  await signIn(page, 'S. Grace');
  const id = 'schedule/2026-07-18_morning';
  const before = await page.evaluate(id => window.__fake.get(id), id);
  await page.evaluate(async () => {
    const { fb } = await import('/app/firebase.js');
    const callable = fb.callable;
    window.__assistantCalls = [];
    fb.callable = name => name !== 'plannerAssistant' ? callable(name) : async payload => {
      window.__assistantCalls.push({ kind: payload.kind, source: payload.source, sheetId: payload.sheetId, gid: payload.gid });
      if (payload.kind === 'history') return { data: { kind: 'history', turns: [] } };
      if (payload.kind === 'question') return { data: { kind: 'answer', answer: 'Your next service\n- **Saturday morning**' } };
      if (payload.kind === 'sheetUrl') return { data: { kind: 'import', rows: [], skipped: 0, reasons: [], skippedDetails: [] } };
      if (payload.kind === 'table') return { data: { kind: 'import', rows: [], skipped: 0, reasons: [], skippedDetails: [] } };
      return { data: { kind: 'import', rows: [{ serviceId: '2026-07-18_morning', duty: 'Usher Door', memberName: 'S. Leah', sourceDate: '2026-07-18', sourceService: 'Morning Service', sourceDuty: 'Usher Door', sourceName: 'S. Leah' }], skipped: 1, reasons: [['member-unmatched', 1]], skippedDetails: [{ sourceDate: '2026-07-18', sourceService: 'Morning Service', sourceDuty: 'Usher Door', sourceName: 'S. Mistry', status: 'needs-review', reason: 'member-unmatched' }] } };
    };
  });
  await openAssistant(page);
  const dialog = page.getByRole('dialog', { name: 'Little Assistant' });
  await dialog.getByRole('heading', { name: 'Hi, S. Grace. I’m Little. What can I help with?' }).waitFor();
  assert.equal(await dialog.locator('footer').innerText(), 'Draft preview · Changes last until reload');
  assert.equal(await dialog.getByRole('textbox', { name: 'Ask Little Assistant' }).evaluate(el => el === document.activeElement), true);
  await littleTopic(page, 'When am I serving?');
  await dialog.locator('li strong', { hasText: 'Saturday morning' }).waitFor();
  await dialog.getByRole('textbox', { name: 'Ask Little Assistant' }).fill('Saved question');
  const transcript = await dialog.getByRole('log', { name: 'Conversation' }).elementHandle();
  const firstMessage = await dialog.locator('.assistant-message').first().elementHandle();
  const status = await dialog.getByRole('status').elementHandle();
  const add = dialog.getByRole('button', { name: 'Add attachment' });
  await add.click();
  await dialog.locator('#assistant-file').setInputFiles(path.resolve('tests/fixtures/assistant-multitab.xlsx'));
  const workbookPicker = dialog.locator('.assistant-xlsx-picker');
  await workbookPicker.waitFor();
  const tableCallsBeforeSelection = await page.evaluate(() => window.__assistantCalls.filter(call => call.kind === 'table').length);
  assert.equal(tableCallsBeforeSelection, 0);
  await workbookPicker.getByLabel('Choose worksheet').selectOption('Songs');
  await workbookPicker.getByRole('button', { name: 'Import worksheet' }).click();
  await dialog.locator('.assistant-message:last-child .assistant-question').getByText(/assistant-multitab\.xlsx · Songs/).waitFor();
  const tableCallsAfterSelection = await page.evaluate(() => window.__assistantCalls.filter(call => call.kind === 'table').length);
  assert.equal(tableCallsAfterSelection, 1);
  for (const element of [transcript, firstMessage, status]) {
    assert.equal(await element.evaluate(node => node.isConnected && !!node.closest('dialog[open]')), true);
  }
  // The attachments are Camera, Photos and Files only: no linked Google
  // Sheet and no pasted rows.
  await add.click();
  assert.deepEqual((await dialog.locator('.assistant-attachments .assistant-option').allInnerTexts()).map(text => text.trim()), ['Camera', 'Photos', 'Files']);
  assert.equal(await dialog.getByText('Use linked Google Sheet').count(), 0);
  assert.equal(await dialog.getByText('Paste rows or a Sheets link').count(), 0);
  assert.equal(await dialog.locator('[data-act="assistant-sheet"], [data-act="assistant-table"], textarea[name="table"]').count(), 0);
  await add.click();
  // A Google Sheets link typed in the chat still reads that schedule.
  const sheetLink = 'https://docs.google.com/spreadsheets/d/1aBcdefghijklmnopqrstuvWxYZ_123/edit?gid=987#gid=987';
  await dialog.getByRole('textbox', { name: 'Ask Little Assistant' }).fill(sheetLink);
  await dialog.getByRole('textbox', { name: 'Ask Little Assistant' }).press('Enter');
  await dialog.locator('.assistant-message:last-child .assistant-question').getByText(/Google Sheets link/).waitFor();
  const sheetCall = await page.evaluate(() => window.__assistantCalls.findLast(call => call.kind === 'sheetUrl'));
  assert.deepEqual({ sheetId: sheetCall.sheetId, gid: sheetCall.gid }, { sheetId: '1aBcdefghijklmnopqrstuvWxYZ_123', gid: '987' });
  await dialog.getByRole('textbox', { name: 'Ask Little Assistant' }).fill('Saved question');
  await page.setViewportSize({ width: 1200, height: 800 });
  await dialog.getByRole('button', { name: 'Close assistant' }).click();
  await openAssistant(page);
  await dialog.locator('li strong', { hasText: 'Saturday morning' }).waitFor();
  await add.click();
  assert.equal(await add.getAttribute('aria-expanded'), 'true');
  await dialog.locator('#assistant-photos').focus();
  await page.keyboard.press('Escape');
  assert.equal(await add.getAttribute('aria-expanded'), 'false');
  assert.equal(await add.evaluate(el => el === document.activeElement), true);
  await add.click();
  await dialog.locator('#assistant-file').setInputFiles({
    name: 'schedule.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWBkAAAAASUVORK5CYII=', 'base64')
  });
  await dialog.getByRole('button', { name: 'Review in month plan' }).waitFor();
  await dialog.locator('p.assistant-skips').filter({ hasText: /1 source row not added/ }).waitFor();
  assert.equal(await dialog.getByRole('button', { name: /Correct .* unclear matches/ }).count(), 0, 'no correction box without pasted rows');
  assert.equal(await dialog.getByRole('textbox', { name: 'Ask Little Assistant' }).inputValue(), '', 'the typed words went with the photo');
  await dialog.getByText('Saved question · schedule.png').locator('visible=true').first().waitFor();
  await dialog.getByRole('button', { name: 'Review in month plan' }).click();
  await page.locator('.plan-actions').getByText('Draft only.', { exact: false }).waitFor();
  assert.equal(await page.locator('[data-act="plan-save"]').count(), 0);
  await openAssistant(page);
  await littleTopic(page, 'Review current draft');
  assert.equal(await dialog.isVisible(), false);
  await page.locator('.plan-actions').getByText('Draft only.', { exact: false }).waitFor();
  assert.deepEqual(await page.evaluate(id => window.__fake.get(id), id), before);
  assert.deepEqual(errors, []);
});
