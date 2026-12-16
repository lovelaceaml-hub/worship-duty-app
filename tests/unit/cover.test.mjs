/* Asks to cover a duty: the app and the server name an ask the same way,
   agree on how many "Ask the next best" asks, and the leader's row says
   where an ask stands. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { askIdFor, askLine, waitsFor, NEXT_BEST } from '../../app/lib/cover.js';

const require = createRequire(import.meta.url);
const server = require('../../functions/cover.js');

test('the app and the server name an ask the same way', () => {
  for (const duty of ['Usher Door', 'Usher #1', 'Prayer of Thanks', 'Small Sanctuary #2', 'Media Booth #1']) {
    assert.equal(askIdFor('2026-10-10_morning', duty), server.askIdFor('2026-10-10_morning', duty));
  }
  assert.equal(askIdFor('2026-10-10_morning', 'Usher #1'), '2026-10-10_morning__Usher-1');
  assert.equal(NEXT_BEST, server.MAX_QUEUE);
});

test('where an ask stands, in a few words', () => {
  const ask = { askedName: 'S. Naomi', status: 'asking', queue: [], tried: [] };
  assert.equal(askLine(ask), 'Asked S. Naomi, waiting');
  assert.equal(askLine(Object.assign({}, ask, { queue: [{ name: 'S. Esther' }] })), 'Asked S. Naomi, waiting · 1 more after');
  assert.equal(askLine(Object.assign({}, ask, { status: 'accepted', tried: [{ name: 'S. Naomi', outcome: 'accepted' }] })), 'S. Naomi accepted');
  assert.equal(askLine(Object.assign({}, ask, { status: 'declined', tried: [{ name: 'S. Naomi', outcome: 'declined' }] })), 'S. Naomi declined');
  assert.equal(askLine(Object.assign({}, ask, { status: 'declined', askedName: 'S. Esther', tried: [{ name: 'S. Naomi' }, { name: 'S. Esther' }] })),
    'S. Esther declined, no one else to ask');
  assert.equal(askLine(Object.assign({}, ask, { status: 'expired', tried: [{ name: 'S. Naomi', outcome: 'timeout' }] })), 'S. Naomi did not answer');
  assert.equal(askLine(Object.assign({}, ask, { status: 'canceled' })), '');
  assert.equal(askLine(null), '');
  assert.equal(askLine(ask, name => name.replace('S. ', 'Sister ')), 'Asked Sister Naomi, waiting');
});

test('an ask waits only for the member asked, until its time ends', () => {
  const ask = { status: 'asking', askedUid: 'member:S. Naomi', expiresAt: 2000 };
  assert.ok(waitsFor(ask, 'member:S. Naomi', 1000));
  assert.ok(!waitsFor(ask, 'member:S. Esther', 1000));
  assert.ok(!waitsFor(ask, 'member:S. Naomi', 2000));
  assert.ok(!waitsFor(Object.assign({}, ask, { status: 'accepted' }), 'member:S. Naomi', 1000));
  assert.ok(!waitsFor(ask, '', 1000));
});
