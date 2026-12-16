import test from 'node:test';
import assert from 'node:assert/strict';
import { matchSongImportItems } from '../../app/presider/song-import-match.js';

const songs = [
  { id: '001', number: '001', title: 'A Song for Hope' },
  { id: 'appx-33', number: 'Appx. 33', title: 'I Reminisce About Your Love' },
  { id: '002', number: '002', title: 'A Song for Hope' }
];
const row = (songNumber, songTitle) => ({ date: '2026-12-05', service: 'Morning', songNumber, songTitle });

test('matches catalog number and title, including appendix shorthand', () => {
  assert.deepEqual(matchSongImportItems([row('App 33', 'I Reminisce About Your Love')], songs).map(item => [item.status, item.songNumber, item.songTitle]),
    [['matched', 'Appx. 33', 'I Reminisce About Your Love']]);
});

test('finds an exact title when the source has no number', () => {
  const [result] = matchSongImportItems([row('', 'I Reminisce About Your Love')], songs);
  assert.equal(result.status, 'matched');
  assert.equal(result.songNumber, 'Appx. 33');
});

test('keeps duplicate exact titles unresolved as ambiguous', () => {
  const [result] = matchSongImportItems([row('', 'A Song for Hope')], songs);
  assert.equal(result.status, 'ambiguous');
  assert.match(result.reason, /More than one/);
});

test('reports a known number with a mismatched title for human review', () => {
  const [result] = matchSongImportItems([row('001', 'A Song for Nope')], songs);
  assert.equal(result.status, 'mismatch');
  assert.equal(result.songTitle, 'A Song for Hope');
});

test('does not silently accept a title when its supplied number conflicts', () => {
  const [result] = matchSongImportItems([row('099', 'I Reminisce About Your Love')], songs);
  assert.equal(result.status, 'mismatch');
  assert.equal(result.songNumber, 'Appx. 33');
});

test('leaves unknown songs unresolved and preserves date/service context', () => {
  const [result] = matchSongImportItems([row('999', 'Unknown Song')], songs);
  assert.equal(result.status, 'unresolved');
  assert.equal(result.date, '2026-12-05');
  assert.equal(result.service, 'Morning');
});

test('preserves Unicode letters and flags non-Latin OCR titles instead of trusting the number alone', () => {
  const catalog = [{ id: '010', number: '010', title: 'Café de la Paix' }];
  const [same] = matchSongImportItems([row('010', 'Cafe\u0301 de la Paix')], catalog);
  assert.equal(same.status, 'matched');
  const [different] = matchSongImportItems([row('010', '和平之歌')], catalog);
  assert.equal(different.status, 'mismatch');
  assert.equal(different.songTitle, 'Café de la Paix');
});
