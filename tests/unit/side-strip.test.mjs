import test from 'node:test';
import assert from 'node:assert/strict';
import { stripWidth } from '../../app/ui/side-strip.js';
import { keptColumn } from '../../app/ui/full-width.js';

const at = (width, height, right = 0, left = 0) => stripWidth({ width, height, left, right });

test('only an upright, closed Duo with a right inset gets the side strip', () => {
  assert.equal(at(466, 678, 84), 84);
  assert.equal(at(466, 678, 69), 69, 'it follows the phone\'s own number');
  assert.equal(at(466, 678), 0, 'no inset, normal bars');
  assert.equal(at(382, 600, 84), 0, 'a page the browser already narrowed');
  assert.equal(at(466, 610, 84), 0, 'too short for the whole column');
  assert.equal(at(678, 466, 84), 0, 'closed, sideways');
  assert.equal(at(669, 951), 0, 'open, upright');
  assert.equal(at(669, 951, 84), 0);
  assert.equal(at(951, 669, 84), 0, 'open, sideways');
  assert.equal(at(844, 390, 59, 59), 0, 'another iPhone, sideways');
  assert.equal(at(390, 844), 0);
  assert.equal(at(480, 1040), 0);
});

const kept = (screenWidth, width, height, right = 0) => keptColumn({ screenWidth, width, height, right });

test('the column the phone keeps back is found on an upright, closed Duo only', () => {
  assert.equal(kept(466, 382, 678), 84, 'a Home Screen app, iOS 27.2');
  assert.equal(kept(466, 466, 678), 0, 'the page already has the whole screen');
  assert.equal(kept(466, 466, 678, 84), 0, 'iOS 27.1 reports the column itself');
  assert.equal(kept(466, 382, 580), 0, 'a page in Safari, above its address bar');
  assert.equal(kept(466, 669, 869), 0, 'open, upright: the screen still says 466');
  assert.equal(kept(466, 867, 669), 0, 'open, sideways');
  assert.equal(kept(466, 594, 466), 0, 'closed, sideways');
  assert.equal(kept(402, 402, 812), 0, 'another iPhone');
  assert.equal(kept(820, 400, 1100), 0, 'an iPad beside another app');
});
