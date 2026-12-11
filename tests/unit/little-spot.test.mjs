import test from 'node:test';
import assert from 'node:assert/strict';
import { spotPoint, snapSpot, nextCorner, cornerName, cardPlace } from '../../app/ui/little-spot.js';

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

test('“Move Little” goes round the corners and back to the default', () => {
  const seen = [];
  let spot = null;
  for (let i = 0; i < 4; i++) { spot = nextCorner(spot); seen.push(cornerName(spot)); }
  assert.deepEqual(seen, ['bottom left', 'top left', 'top right', 'bottom right']);
  assert.equal(spot, null);
});

test('Little’s card opens beside the sheep and stays on screen', () => {
  const view = { width: 390, top: 8, bottom: 788, margin: 12 };
  const card = { width: 366, height: 300 };
  // Default corner: above the sheep, lined up on the right.
  const low = cardPlace({ x: 320, y: 714, size: 58 }, card, view);
  assert.deepEqual([low.above, low.side, low.left, low.top], [true, 'right', 12, 406]);
  // Top left: below the sheep, on the left, fully on screen.
  const high = cardPlace({ x: 12, y: 60, size: 58 }, card, view);
  assert.deepEqual([high.above, high.side, high.left, high.top], [false, 'left', 12, 126]);
  // A narrow card on a wide screen keeps to the sheep's side.
  const wide = cardPlace({ x: 1200, y: 400, size: 66 }, { width: 360, height: 200 }, { width: 1280, top: 8, bottom: 892, margin: 12 });
  assert.deepEqual([wide.left, wide.side], [906, 'right']);
  // Too tall for either side: the bigger side, capped to fit.
  const tall = cardPlace({ x: 320, y: 400, size: 58 }, { width: 366, height: 900 }, view);
  assert.equal(tall.top >= view.top && tall.top + tall.maxHeight <= view.bottom, true);
});
