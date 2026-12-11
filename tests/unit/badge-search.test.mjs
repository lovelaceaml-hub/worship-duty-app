/* The app icon's number (services/badge.js) and the days the search reads
   (lib/day-query.js). */
import test from 'node:test';
import assert from 'node:assert/strict';
import { badgeCount, syncBadge } from '../../app/services/badge.js';
import { parseDay } from '../../app/lib/day-query.js';

test('the badge counts the alerts, or 1 or 0 for the current alert', () => {
  assert.equal(badgeCount({ kind: 'x', text: '1 duty needs a replacement' }), 1);
  assert.equal(badgeCount({ kind: 'warning', text: '2 change requests waiting' }), 1);
  assert.equal(badgeCount({ kind: 'none', text: '' }), 0);
  assert.equal(badgeCount(null), 0);
  assert.equal(badgeCount(undefined), 0);
  assert.equal(badgeCount([{ kind: 'x' }, { kind: 'bell' }, { kind: 'none' }]), 2);
  assert.equal(badgeCount([]), 0);
});

test('the badge is set only when the number changes, and cleared on sign-out', () => {
  const calls = [];
  const nav = { setAppBadge: n => { calls.push(['set', n]); return Promise.resolve(); }, clearAppBadge: () => { calls.push(['clear']); return Promise.resolve(); } };
  syncBadge({ kind: 'x' }, nav);
  syncBadge({ kind: 'warning' }, nav);   // still 1: nothing to do
  syncBadge(undefined, nav);             // opening or offline: left as is
  syncBadge({ kind: 'none' }, nav);
  syncBadge({ kind: 'bell' }, nav);
  syncBadge(null, nav);                  // signed out
  assert.deepEqual(calls, [['set', 1], ['clear'], ['set', 1], ['clear']]);
  assert.doesNotThrow(() => syncBadge({ kind: 'x' }, {})); // no Badging API
});

test('search reads weekdays, dates and service labels', () => {
  const today = '2026-12-11'; // a Friday
  assert.deepEqual(parseDay('sat', today), { dates: ['2026-12-12'], label: '', words: 'sat' });
  assert.deepEqual(parseDay('tuesday', today).dates, ['2026-12-15']);
  assert.deepEqual(parseDay('fri', today).dates, ['2026-12-11']);
  assert.deepEqual(parseDay('next fri', today).dates, ['2026-12-18']);
  assert.deepEqual(parseDay('today', today).dates, ['2026-12-11']);
  assert.deepEqual(parseDay('tomorrow', today).dates, ['2026-12-12']);
  assert.deepEqual(parseDay('dec 12', today).dates, ['2026-12-12']);
  assert.deepEqual(parseDay('12 december', today).dates, ['2026-12-12']);
  assert.deepEqual(parseDay('1/3', today).dates, ['2027-01-03']);       // two months past: next year
  assert.deepEqual(parseDay('nov 30', today).dates, ['2026-11-30']);    // recent: this year
  assert.deepEqual(parseDay('2026-12-19', today).dates, ['2026-12-19']);
  assert.deepEqual(parseDay('sat evening', today), { dates: ['2026-12-12'], label: 'Evening', words: 'sat' });
  assert.equal(parseDay('feb 30', today), null);
  assert.equal(parseDay('usher', today), null);
  assert.equal(parseDay('evening', today), null);
  assert.equal(parseDay('sa', today), null);
});
