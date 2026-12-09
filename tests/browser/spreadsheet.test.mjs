import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { startServer, launch, openPage } from './harness.mjs';

test('Excel upload parser selects the visible tab, expands merged dates and honors the 1904 date system', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url);
  const fixture = await readFile(path.resolve('tests/fixtures/assistant-import.xlsx'));
  const encoded = fixture.toString('base64');
  const result = await page.evaluate(async value => {
    const { parseXlsx } = await import('/app/services/spreadsheet.js');
    const bytes = Uint8Array.from(atob(value), character => character.charCodeAt(0));
    return parseXlsx(bytes.buffer);
  }, encoded);
  assert.equal(result.sheetName, 'December duties');
  assert.deepEqual(result.sheetNames, ['December duties']);
  assert.equal(result.source, [
    'Schedule import\t\t\t\t',
    'Date\tService\tUsher #1\tLobby Security\tStart Time',
    '2026-12-05\tEvening Service\tMira Sample\tTaylor Sample\t0.5',
    '2026-12-05\tMorning Service\tJordan Example\tCasey Example\t'
  ].join('\n'));
  assert.deepEqual(errors, []);
});

test('Excel parser asks for an explicit visible worksheet when a workbook has multiple tabs', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page } = await openPage(browser, server.url);
  const fixture = await readFile(path.resolve('tests/fixtures/assistant-multitab.xlsx'));
  const encoded = fixture.toString('base64');
  const message = await page.evaluate(async value => {
    const { parseXlsx } = await import('/app/services/spreadsheet.js');
    const bytes = Uint8Array.from(atob(value), character => character.charCodeAt(0));
    const choices = await parseXlsx(bytes.buffer);
    const selected = await parseXlsx(bytes.buffer, 'Songs');
    let invalid = '';
    try { await parseXlsx(bytes.buffer, 'Missing'); } catch (error) { invalid = error.message; }
    return { choices, selected, invalid };
  }, encoded);
  assert.deepEqual(message.choices.sheetNames, ['Duties', 'Songs']);
  assert.equal(message.choices.source, undefined);
  assert.equal(message.selected.sheetName, 'Songs');
  assert.match(message.selected.source, /Example/);
  assert.match(message.invalid, /Choose one of the visible worksheet tabs/);
});
