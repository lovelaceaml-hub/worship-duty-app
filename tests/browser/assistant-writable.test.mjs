import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn, tab, section, openAssistant } from './harness.mjs';

test('leader can open Little Assistant; imported assignments stay proposals until explicit Save', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const id = '2026-07-18_morning';
  const { page, errors } = await openPage(browser, server.url, {
    fixture: { patch: { ['schedule/' + id]: { assignments: {} } } }
  });
  await unlock(page);
  await signIn(page, 'S. Grace');

  const assistantButton = page.getByRole('button', { name: 'Little Assistant', exact: true });
  await assistantButton.waitFor({ state: 'visible' });
  await openAssistant(page);
  const dialog = page.getByRole('dialog', { name: 'Little Assistant' });
  // A leader with requests waiting sees Little's notices in place of the greeting.
  await dialog.locator('footer').waitFor();
  assert.equal(await dialog.locator('footer').innerText(), 'Suggestions stay in review until you add them to the schedule.');
  await page.evaluate(async () => {
    const { fb } = await import('/app/firebase.js');
    const callable = fb.callable;
    fb.callable = name => name !== 'plannerAssistant' ? callable(name) : async () => ({ data: {
      kind: 'import',
      rows: [{ serviceId: '2026-07-18_morning', duty: 'Usher Door', memberUid: 'member:S. Leah', memberName: 'S. Leah', sourceDate: '2026-07-18', sourceService: 'Morning Service', sourceDuty: 'Usher Door', sourceName: 'S. Leah' }],
      skipped: 0, reasons: [], skippedDetails: []
    } });
  });

  const add = dialog.getByRole('button', { name: 'Add attachment' });
  await add.click();
  await dialog.locator('#assistant-file').setInputFiles({
    name: 'schedule.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWBkAAAAASUVORK5CYII=', 'base64')
  });
  await dialog.getByRole('button', { name: 'Review in month plan' }).waitFor();

  const writesBeforeStage = await page.evaluate(path => window.__fake.writes.filter(write => write.path === path).length, 'schedule/' + id);
  await dialog.getByRole('button', { name: 'Review in month plan' }).click();
  await dialog.waitFor({ state: 'hidden' });
  await tab(page, 'manage');
  await section(page, 'manage-section', 'services');
  const proposed = page.locator(`#view select[data-service="${id}"][data-duty="Usher Door"]`);
  await proposed.waitFor();
  assert.equal(await proposed.inputValue(), 'member:S. Leah');
  assert.equal(await page.locator('#view [data-act="plan-save"]').count(), 1, 'writable leader sees an explicit Save action');
  assert.equal(await page.evaluate(path => window.__fake.writes.filter(write => write.path === path).length, 'schedule/' + id), writesBeforeStage,
    'staging has not written the schedule document');
  assert.deepEqual((await page.evaluate(id => window.__fake.get(id), 'schedule/' + id)).assignments, {}, 'schedule is unchanged before Save');

  await page.locator('#view [data-act="plan-save"]').click();
  await page.locator('.plan-actions').getByText('1 duty saved from the file.').waitFor();
  await page.waitForTimeout(250);
  const saved = await page.evaluate(path => ({ doc: window.__fake.get(path), writes: window.__fake.writes, paths: window.__fake.paths('schedule/') }), 'schedule/' + id);
  assert.equal(saved.doc?.assignments?.['Usher Door'], 'S. Leah', 'saved schedule contains the reviewed member; writes: ' + JSON.stringify(saved.writes));
  assert.ok(saved.writes.some(write => write.path === 'schedule/2026-07-18_morning'), 'explicit Save writes the reviewed assignment');
  assert.deepEqual(errors, []);
});

test('a member opens Little Assistant in their own view; feedback goes through it, not the account menu', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url);
  await unlock(page);
  await signIn(page, 'S. Leah');
  assert.equal(await page.getByRole('button', { name: 'Little Assistant', exact: true }).count(), 1);
  assert.equal(await page.locator('[data-slot="menu"] [data-act="feedback-open"]').count(), 0);
  assert.deepEqual(errors, []);
});

test('rejected spreadsheet files stay local and replace an old worksheet choice', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url);
  await unlock(page);
  await signIn(page, 'S. Grace');
  await page.evaluate(async () => {
    const { fb } = await import('/app/firebase.js');
    const callable = fb.callable;
    window.__assistantCalls = [];
    fb.callable = name => name !== 'plannerAssistant' ? callable(name) : async payload => {
      if (payload.kind !== 'history') window.__assistantCalls.push(payload.kind);
      return { data: { kind: 'import', rows: [], skipped: 0, reasons: [], skippedDetails: [] } };
    };
  });
  await openAssistant(page);
  const dialog = page.getByRole('dialog', { name: 'Little Assistant' });
  const file = dialog.locator('#assistant-file');
  await file.setInputFiles('tests/fixtures/assistant-multitab.xlsx');
  await dialog.locator('.assistant-xlsx-picker').waitFor();
  await file.setInputFiles({ name: 'broken.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.alloc(40, 0) });
  await dialog.locator('.assistant-error').getByText(/not a valid \.xlsx workbook/).waitFor();
  assert.equal(await dialog.locator('.assistant-xlsx-picker').count(), 0, 'a new file clears the previous workbook choice');
  assert.deepEqual(await page.evaluate(() => window.__assistantCalls), [], 'a rejected workbook never reaches the callable as an image');

  await file.setInputFiles({ name: 'long.csv', mimeType: 'text/csv', buffer: Buffer.from('a'.repeat(60_001)) });
  await dialog.locator('.assistant-error').getByText(/under 60,000 characters/).waitFor();
  assert.deepEqual(await page.evaluate(() => window.__assistantCalls), [], 'a CSV over the decoded character limit never reaches the callable');

  await file.setInputFiles({ name: 'large.csv', mimeType: 'text/csv', buffer: Buffer.from('a'.repeat(180_001)) });
  await dialog.locator('.assistant-error').getByText(/up to 180 KB/).waitFor();
  assert.deepEqual(await page.evaluate(() => window.__assistantCalls), [], 'a CSV over the byte limit never reaches the callable');
  assert.deepEqual(errors, []);
});
