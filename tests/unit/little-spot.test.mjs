import test from 'node:test';
import assert from 'node:assert/strict';
import { spotPoint, snapSpot } from '../../app/ui/little-spot.js';

/* A 390x850 phone: the sheep's top left corner may go from (12, 60) to (320, 714). */
const box = { minX: 12, maxX: 320, minY: 60, maxY: 714 };

test('Little’s default spot is the bottom right corner of the free area', () => {
  assert.deepEqual(spotPoint(null, box), { x: 320, y: 714 });
  assert.deepEqual(spotPoint({ edge: 'left', y: 0 }, box), { x: 12, y: 60 });
  assert.deepEqual(spotPoint({ edge: 'right', y: 0.5 }, box), { x: 320, y: 387 });
});

test('a let-go sheep snaps to the nearer side and keeps its height as a fraction', () => {
  assert.deepEqual(snapSpot(100, 387, box), { edge: 'left', y: 0.5 });
  assert.deepEqual(snapSpot(200, 60, box), { edge: 'right', y: 0 });
  assert.deepEqual(snapSpot(200, 9999, box), { edge: 'right', y: 1 });
  // The same fraction lands at the same relative height on a shorter screen.
  const turned = { minX: 12, maxX: 770, minY: 60, maxY: 300 };
  assert.deepEqual(spotPoint(snapSpot(100, 387, box), turned), { x: 12, y: 180 });
});
