/* Where the app opens (app/lib/landing.js): the Schedule, unless a link
   names another tab. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { openingTab, TABS } from '../../app/lib/landing.js';

test('the app opens on the Schedule', () => {
  assert.equal(openingTab(), 'schedule');
  assert.equal(openingTab(''), 'schedule');
});

test('a link to a tab opens that tab; an unknown one opens the Schedule', () => {
  assert.equal(openingTab('my'), 'my');
  assert.equal(openingTab('manage'), 'manage');
  assert.equal(openingTab('songs'), 'songs');
  assert.equal(openingTab('nonsense'), 'schedule');
  assert.deepEqual(TABS, ['schedule', 'my', 'songs', 'manage']);
});
