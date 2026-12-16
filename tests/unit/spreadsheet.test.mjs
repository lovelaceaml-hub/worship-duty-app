import test from 'node:test';
import assert from 'node:assert/strict';
import { googleSheetFromUrl, googleSheetIdFromUrl } from '../../app/services/spreadsheet.js';

const id = '1AbCdEfGhIjKlMnOpQrStUvWxYz_0123456789';

test('Google Sheets links retain a numeric worksheet gid while rejecting unsafe URLs', () => {
  assert.deepEqual(googleSheetFromUrl(`https://docs.google.com/spreadsheets/d/${id}/edit?gid=12345#gid=12345`), {
    sheetId: id, gid: '12345'
  });
  assert.deepEqual(googleSheetFromUrl(`https://docs.google.com/spreadsheets/d/${id}/edit`), {
    sheetId: id, gid: null
  });
  assert.deepEqual(googleSheetFromUrl('https://docs.google.com/spreadsheets/d/' + id + '/edit#gid=678'), { sheetId: id, gid: '678' });
  assert.equal(googleSheetIdFromUrl(`https://docs.google.com/spreadsheets/d/${id}/edit`), id);
  for (const url of [
    `http://docs.google.com/spreadsheets/d/${id}/edit`,
    `https://docs.google.com.evil.example/spreadsheets/d/${id}/edit`,
    `https://docs.google.com/spreadsheets/d/${id}/edit?gid=https://evil.example`,
    `https://user@docs.google.com/spreadsheets/d/${id}/edit`,
    `https://docs.google.com/document/d/${id}/edit`
  ]) {
    assert.equal(googleSheetFromUrl(url), null, url);
  }
});
