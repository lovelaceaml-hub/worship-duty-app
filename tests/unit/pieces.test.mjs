/* Your serving's numbers (lib/serving.js), the markup pieces
   (ui/pieces.js) and the hand-built success marks. Made-up names only. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { servingStats, yearGrid, level } from '../../app/lib/serving.js';
import { weekOf } from '../../app/lib/dates.js';
import { shimmerCard, callout, numberedSteps, railLayout, statsStrip } from '../../app/ui/pieces.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const wall = (date, time = '12:00') => Date.parse(date + 'T' + time + ':00Z');
const service = (date, label, time, assignments) => ({ date, service: label, time, worship: 'Sabbath Day', assignments });

test('servingStats counts only duties served, by week streaks', () => {
  const services = [
    service('2026-06-06', 'Morning', '09:00', { 'Usher Door': 'S. Test' }),
    service('2026-06-13', 'Evening', '20:00', { 'Usher Door': 'S. Test', 'Usher Front': 'S. Other' }),
    service('2026-06-20', 'Morning', '09:00', { 'Usher Front': 'S. Other' }),
    service('2026-06-27', 'Evening', '20:00', { 'Usher Front': 'S. Test' }),
    service('2026-07-04', 'Evening', '20:00', { 'Usher Door': 'S. Test' }),
    service('2026-07-11', 'Morning', '09:00', { 'Usher Door': 'S. Test' })
  ];
  const result = servingStats({ member: 'S. Test', services, today: '2026-07-07', wall: wall('2026-07-07') });
  assert.equal(result.dutyCount, 4);
  assert.equal(result.serviceCount, 4);
  assert.equal(result.longestStreak, 2, 'June 6 and 13, then June 27 and July 4');
  assert.equal(result.currentStreak, 2, 'this week has no duty yet, so it counts from last week');
  assert.deepEqual(result.departments, ['Usher Sisters']);
  assert.equal(result.days['2026-07-04'].count, 1);
  assert.equal(result.days['2026-07-11'], undefined, 'a duty still to come is not counted');
  assert.deepEqual(result.next, { date: '2026-07-11', duty: 'Usher Door', service: 'Morning' });
  const insights = Object.fromEntries(result.insights.map(row => [row.label, row.value]));
  assert.equal(insights['Most served'], 'Usher Door · 75%');
  assert.equal(insights['Favourite time of day'], 'Evening · 75%');
  assert.equal(insights['Next duty'], 'Sat, Jul 11 · Usher Door');
  assert.equal(result.hasHistory, true);
});

test('servingStats marks days asked off and swapped, and is honest with no history', () => {
  const services = [service('2026-07-04', 'Morning', '09:00', { 'Usher Door': 'S. Other' })];
  const requests = [{ name: 'S. Test', date: '2026-07-04', status: 'approved' }, { name: 'S. Else', date: '2026-07-04', status: 'approved' }];
  const swaps = [{ name: 'S. Else', partnerName: 'S. Test', date: '2026-06-27', status: 'approved' }];
  const result = servingStats({ member: 'S. Test', services, requests, swaps, today: '2026-07-07', wall: wall('2026-07-07') });
  assert.equal(result.hasHistory, false);
  assert.equal(result.dutyCount, 0);
  assert.equal(result.currentStreak, 0);
  assert.equal(result.days['2026-07-04'].asked, true);
  assert.equal(result.days['2026-06-27'].swapped, true);
  assert.deepEqual(result.insights.map(row => row.label), ['Changes asked', 'Swaps']);
});

test('yearGrid lays out every day in week columns from Sunday', () => {
  const grid = yearGrid('2026');
  assert.equal(grid.length, 365);
  assert.deepEqual(grid[0], { date: '2026-01-01', col: 0, row: 4 }, 'January 1, 2026 is a Thursday');
  assert.deepEqual(grid[3], { date: '2026-01-04', col: 1, row: 0 });
  assert.equal(weekOf('2026-07-07'), '2026-07-05');
  assert.deepEqual([0, 1, 2, 3, 4, 9].map(level), [0, 1, 2, 3, 4, 4]);
});

test('the pieces escape their text and mark their parts', () => {
  const card = String(shimmerCard({ icon: 'calendar', title: 'Nothing <yet>', action: { label: 'Go', act: 'tab', data: { tab: 'my' } } }));
  assert.match(card, /class="shimmer-card"/);
  assert.match(card, /Nothing &lt;yet&gt;/);
  assert.match(card, /pathLength="1"/);
  assert.match(card, /data-act="tab" data-tab="my"/);
  assert.match(String(callout('Saved', { intent: 'done' })), /data-intent="done"/);
  assert.match(String(callout('x', { intent: 'nope' })), /data-intent="info"/);
  const steps = String(numberedSteps([{ title: 'Pick' }, { title: 'Confirm' }, { title: 'Share' }], 1));
  assert.match(steps, /is-done[\s\S]*num-check[\s\S]*is-current" aria-current="step"[\s\S]*is-upcoming/);
  const rail = String(railLayout([{ id: 'a', label: 'A' }, { id: 'b', label: 'B', depth: 1 }, { id: 'c', label: 'C' }], 'body'));
  assert.equal((rail.match(/class="otp-bend"/g) || []).length, 2);
  assert.match(rail, /data-otp-target="a" aria-current="true"/);
  assert.match(String(statsStrip([{ value: 7, unit: 'wk', label: 'Streak' }])), /data-count="7">7<\/span><span class="stat-unit">wk/);
});

test('the new success marks are small, ink-only shape files the app names with a stamp', async () => {
  const source = await fs.readFile(path.join(repo, 'app/ui/motion.js'), 'utf8');
  for (const name of ['request-sent', 'swap-done', 'duty-confirmed', 'streak']) {
    const text = await fs.readFile(path.join(repo, 'assets/motion', name + '.json'), 'utf8');
    const data = JSON.parse(text);
    assert.ok(text.length < 6144, name + ' is under 6 KB');
    assert.equal(data.w, 96);
    assert.equal(data.fr, 60);
    assert.ok(data.layers.every(layer => layer.ty === 4), name + ' has shape layers only');
    assert.doesNotMatch(text, /"x":"|"masksProperties"|"refId"/, name + ' has no expressions, masks or images');
    const colours = new Set(text.match(/"c":\{"a":0,"k":\[[^\]]*\]/g));
    assert.equal(colours.size, 1, name + ' uses one ink colour');
    assert.ok(source.includes("'assets/motion/" + name + ".json?v=DEV'"), name + ' is named with its stamp');
  }
});
