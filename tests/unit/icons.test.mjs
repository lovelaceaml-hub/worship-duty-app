/* The one icon set (app/ui/icons.js): every icon is an outline on the 24 by
   24 grid, drawn in currentColor at one stroke weight, sized by CSS. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ICONS, icon } from '../../app/ui/icons.js';

test('every icon stays on the 24 grid and carries no size or colour of its own', () => {
  for (const [name, body] of Object.entries(ICONS)) {
    assert.doesNotMatch(body, /<svg|\s(stroke-width|stroke|stroke-linecap|stroke-linejoin)=/, name + ' sets its own stroke');
    assert.doesNotMatch(body, /fill="#|stroke="#/, name + ' sets a colour');
    const numbers = (body.match(/(?:d|cx|cy|x|y)="([^"]*)"/g) || []).join(' ').match(/-?\d*\.?\d+/g) || [];
    // Relative path steps can be negative; absolute points stay inside the grid.
    for (const value of numbers.map(Number)) assert.ok(value >= -24 && value <= 24, name + ' leaves the grid: ' + value);
  }
});

test('icon() draws one 24-viewBox, 1.5 stroke, round, currentColor svg', () => {
  const svg = String(icon('history', { className: 'extra' }));
  assert.match(svg, /^<svg class="ic ic-history extra" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">/);
  assert.doesNotMatch(svg, /\swidth="|\sheight="/);
  assert.equal(String(icon('no-such-icon')), '');
  for (const name of ['history', 'sliders', 'more', 'close']) assert.ok(ICONS[name], name);
});
