/* Where the app opens (app/lib/landing.js): My Duty for a member with
   duties coming up, else the Schedule, unless a link names a tab. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { openingTab, TABS } from '../../app/lib/landing.js';

test('the app opens on My Duty for a member with duties, else the Schedule', () => {
  assert.equal(openingTab(), 'schedule');
  assert.equal(openingTab(''), 'schedule');
  assert.equal(openingTab('', false), 'schedule');
  assert.equal(openingTab('', true), 'my');
});

test('a link to a tab opens that tab; an unknown one follows the usual rule', () => {
  assert.equal(openingTab('my'), 'my');
  assert.equal(openingTab('schedule', true), 'schedule');
  assert.equal(openingTab('manage'), 'manage');
  assert.equal(openingTab('songs'), 'songs');
  assert.equal(openingTab('nonsense'), 'schedule');
  assert.equal(openingTab('nonsense', true), 'my');
});

test('old links to the Department view open the Schedule', () => {
  assert.equal(openingTab('department', true), 'schedule');
  assert.equal(openingTab('mine'), 'my');
});

test('the tabs, in the tab bar\'s order', () => {
  assert.deepEqual(TABS, ['my', 'schedule', 'songs', 'manage']);
});
