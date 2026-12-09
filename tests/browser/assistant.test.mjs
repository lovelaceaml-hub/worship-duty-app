import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn } from './harness.mjs';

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
    fb.callable = name => name !== 'plannerAssistant' ? callable(name) : async payload => {
      if (payload.kind === 'question') return { data: { kind: 'answer', answer: 'Your next service\n- **Saturday morning**' } };
      return { data: { kind: 'import', rows: [{ serviceId: '2026-07-18_morning', duty: 'Usher Door', memberName: 'S. Leah' }], skipped: 0 } };
    };
  });
  await page.getByRole('button', { name: 'Open Duty Assistant', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Duty Assistant' });
  await dialog.getByText('S. Grace', { exact: true }).waitFor();
  assert.equal(await dialog.getByRole('textbox', { name: 'Message Duty Assistant' }).evaluate(el => el === document.activeElement), true);
  await dialog.getByRole('button', { name: 'When am I serving?' }).click();
  await dialog.locator('li strong', { hasText: 'Saturday morning' }).waitFor();
  await dialog.getByRole('textbox', { name: 'Message Duty Assistant' }).fill('Saved question');
  await page.setViewportSize({ width: 1200, height: 800 });
  await dialog.getByRole('button', { name: 'Close assistant' }).click();
  await page.getByRole('button', { name: 'Open Duty Assistant' }).click();
  await dialog.locator('li strong', { hasText: 'Saturday morning' }).waitFor();
  const add = dialog.getByRole('button', { name: 'Add attachment' });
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
  assert.equal(await dialog.getByRole('textbox', { name: 'Message Duty Assistant' }).inputValue(), 'Saved question');
  await dialog.getByRole('button', { name: 'Review in month plan' }).click();
  await page.locator('.plan-actions').getByText('Draft only.', { exact: false }).waitFor();
  assert.equal(await page.locator('[data-act="plan-save"]').count(), 0);
  await page.getByRole('button', { name: 'Open Duty Assistant' }).click();
  await dialog.getByRole('button', { name: 'Review current draft' }).click();
  assert.equal(await dialog.isVisible(), false);
  await page.locator('.plan-actions').getByText('Draft only.', { exact: false }).waitFor();
  assert.deepEqual(await page.evaluate(id => window.__fake.get(id), id), before);
  assert.deepEqual(errors, []);
});
