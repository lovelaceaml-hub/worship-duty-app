/* Your serving (from the side menu, under the member's name): the year in
   numbers, a heatmap of the days served, and a few insights, all read from
   the live schedule and the member's own requests and swaps
   (lib/serving.js). Before a first duty is served the page says so plainly,
   with nothing made up. The current streak growing plays a small star, once
   a week. */
import { html, raw } from '../html.js';
import { data, ui, nameOf, readJSON, writeJSON } from '../store.js';
import { pacificNow, shortDate, monthShort } from '../lib/dates.js';
import { initials } from '../lib/names.js';
import { servingStats, yearGrid, level, weekOf } from '../lib/serving.js';
import { statsStrip, shimmerCard, railLayout } from '../ui/pieces.js';
import { sheepArt } from '../ui/sheep-art.js';
import { moment } from '../ui/moments.js';
import { memberLine } from '../ui/header.js';
import { memberPastel } from '../ui/pastel.js';

const PITCH = 12;

function stats() {
  const now = pacificNow();
  return servingStats({ member: ui.me, services: data.services, requests: data.requests, swaps: data.swaps, today: now.today, wall: now.wall });
}

function head() {
  const name = nameOf(ui.me);
  return html`<div class="serving-who">
    <span class="serving-initials" data-pastel="${memberPastel(ui.me)}" aria-hidden="true">${initials(name)}</span>
    <p class="serving-name">${name}</p>
    <p class="serving-line">${memberLine()}</p>
  </div>`;
}

/* One inline SVG of dots: columns are weeks, rows Sunday to Saturday. */
function heatmap(result) {
  const today = pacificNow().today;
  const cells = yearGrid(result.year);
  const columns = cells[cells.length - 1].col + 1;
  const width = columns * PITCH, height = 7 * PITCH;
  const dots = cells.map(({ date, col, row }) => {
    const day = result.days[date];
    const kind = !day ? '' : day.count ? ' l' + level(day.count) : day.swapped ? ' is-swapped' : day.asked ? ' is-asked' : '';
    const swapped = day && day.count && day.swapped ? ' is-swapped' : '';
    const future = date > today ? ' is-future' : '';
    const tip = day ? shortDate(date) + ': ' + (day.duties.length ? day.duties.join('; ') : day.swapped ? 'swapped' : 'asked off') : '';
    return `<circle class="hm-cell${kind}${swapped}${future}" cx="${col * PITCH + PITCH / 2}" cy="${row * PITCH + PITCH / 2}" r="4.5" style="--d:${col * 8 + row * 6}ms"${tip ? ` data-tip="${tip.replace(/"/g, '&quot;')}"` : ''}/>`;
  }).join('');
  const months = cells.filter(cell => cell.date.endsWith('-01')).map(cell =>
    html`<span style="left:${(cell.col / columns * 100).toFixed(2)}%">${monthShort(cell.date)}</span>`);
  const served = Object.values(result.days).filter(day => day.count).length;
  return html`<section class="serving-section">
    <h3 class="serving-heading" id="serving-year" tabindex="-1">Serving in ${result.year}</h3>
    <div class="heatmap" data-sweep="${result.year}:${served}">
      <div class="hm-scroll scroll-x edge-fade" role="group" aria-label="Days of ${result.year}" tabindex="0">
      <svg class="hm-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${served} days served in ${result.year}" focusable="false">
        <defs><linearGradient id="hm-half" x1="0" x2="1" y1="0" y2="0"><stop offset=".5" stop-color="currentColor"/><stop offset=".5" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
        ${raw(dots)}
      </svg>
      <div class="hm-months" aria-hidden="true">${months}</div>
      </div>
      <p class="hm-tip" role="status" hidden></p>
    </div>
    <ul class="hm-key" aria-label="Key">
      <li><span class="hm-swatch l1"></span>1 duty</li><li><span class="hm-swatch l3"></span>More</li>
      <li><span class="hm-swatch is-asked"></span>Asked off</li><li><span class="hm-swatch is-swapped"></span>Swapped</li>
    </ul>
  </section>`;
}

function insights(result) {
  if (!result.insights.length) return '';
  return html`<section class="serving-section">
    <h3 class="serving-heading" id="serving-insight" tabindex="-1">A little insight</h3>
    <dl class="insights">${result.insights.map((row, i) => html`<div class="insight" style="--i:${i}"><dt>${row.label}</dt><dd>${row.value}</dd></div>`)}</dl>
  </section>`;
}

function empty(result) {
  const next = result.next;
  return shimmerCard({
    art: sheepArt('resting', { size: 56 }),
    title: 'Your serving shows here',
    body: next
      ? 'After your first duty you will see your weeks, streaks and a little insight. Your first: ' + shortDate(next.date) + ' · ' + next.duty + '.'
      : 'After your first duty you will see your weeks, streaks and a little insight. Nothing is counted yet.',
    action: { label: 'See My Duty', act: 'tab', data: { tab: 'my' } },
    className: 'serving-empty'
  });
}

export function render() {
  const result = stats();
  if (!result.hasHistory) return html`<div class="serving">${head()}${empty(result)}</div>`;
  // "On this page" (a slim bar on a phone) reads the same sections.
  const sections = [{ id: 'serving-numbers', label: 'In numbers' }, { id: 'serving-year', label: 'Serving in ' + result.year }]
    .concat(result.insights.length ? [{ id: 'serving-insight', label: 'A little insight' }] : []);
  return html`<div class="serving">
    ${head()}
    ${railLayout(sections, html`
      <h3 class="serving-heading serving-numbers-title" id="serving-numbers" tabindex="-1">In numbers</h3>
      ${statsStrip([
        { value: result.dutyCount, label: 'Duties this year' },
        { value: result.serviceCount, label: 'Services' },
        { value: result.longestStreak, unit: 'wk', label: 'Longest streak' },
        { value: result.currentStreak, unit: 'wk', label: 'Current streak' },
        { value: result.departments.length, label: result.departments.length === 1 ? 'Department' : 'Departments' }
      ], { label: 'Your serving in numbers' })}
      ${heatmap(result)}
      ${insights(result)}`)}
  </div>`;
}

/* The star plays when the current streak is longer than the last one this
   device saw, at most once a week. The first visit only remembers it. */
export function mounted() {
  // The weeks around today are in view; earlier ones are a scroll away.
  const scroller = document.querySelector('#view .hm-scroll');
  if (scroller && scroller.scrollLeft === 0 && scroller.scrollWidth > scroller.clientWidth) {
    const cells = yearGrid(pacificNow().today.slice(0, 4));
    const col = (cells.find(cell => cell.date === pacificNow().today) || cells[cells.length - 1]).col;
    const columns = cells[cells.length - 1].col + 1;
    scroller.scrollLeft = Math.max(0, (col + 5) / columns * scroller.scrollWidth - scroller.clientWidth);
  }
  const result = stats();
  const all = readJSON('wds-streak-seen', {});
  const before = all[ui.me];
  const week = weekOf(pacificNow().today);
  all[ui.me] = { week, streak: result.currentStreak };
  if (before && result.currentStreak > before.streak && before.week !== week) moment('streak');
  if (!before || before.week !== week || before.streak !== result.currentStreak) writeJSON('wds-streak-seen', all);
}

/* A tap on a day shows what was served there. */
if (typeof document !== 'undefined') {
  document.addEventListener('click', event => {
    const map = event.target.closest && event.target.closest('#view .heatmap');
    document.querySelectorAll('#view .hm-tip:not([hidden])').forEach(tip => { if (!map) tip.hidden = true; });
    if (!map) return;
    const tip = map.querySelector('.hm-tip');
    const cell = event.target.closest('.hm-cell[data-tip]');
    if (!cell) { tip.hidden = true; return; }
    const box = cell.getBoundingClientRect(), frame = map.getBoundingClientRect();
    tip.textContent = cell.dataset.tip;
    tip.hidden = false;
    const x = Math.max(8, Math.min(frame.width - tip.offsetWidth - 8, box.left - frame.left + box.width / 2 - tip.offsetWidth / 2));
    tip.style.left = x + 'px';
    tip.style.top = (box.top - frame.top - tip.offsetHeight - 6) + 'px';
  });
}
