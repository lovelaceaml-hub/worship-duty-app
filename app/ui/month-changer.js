/* The one month changer (styles/ux-month.css), used on every screen that
   pages by month: the Schedule (where it pages weeks too), My Duties,
   Availability and Manage's month plan.

   It shows the month's name and a small pager: ‹, five dots, ›. The middle
   dot is this month (or this week); the dots either side are the months
   around it, so the active dot says where you are at a glance. The active
   dot stretches into a short bar that slides to its place, and the name
   slides in from the side it came from (transform only; Reduce Motion
   turns both off). A swipe left or right on it presses › or ‹.

   monthChanger({ act, label, offset, ... }) draws it. `act` is the arrows'
   action, as markup (html`data-act="plan-month"`); they add data-step="-1"
   or "1", so each screen handles the change in its own action. `offset` is how far the shown month (or week)
   is from this one. */
import { html } from '../html.js';
import { icon } from './icons.js';

const DOTS = 5;
const MIDDLE = (DOTS - 1) / 2;
const SWIPE = 36;            // px a swipe must travel to change the month

const BACK = icon('chevron-left', { className: 'mc-arrow' });
const NEXT = icon('chevron-right', { className: 'mc-arrow' });

/* What each changer showed last, so the bar and the name slide from there. */
const last = new Map();

export function monthChanger({ act, label, sub = '', offset = 0, unit = 'month', canBack = true, canForward = true, id = '', level = 2, className = '' }) {
  const at = Math.max(0, Math.min(DOTS - 1, offset + MIDDLE));
  const key = String(act) + unit;
  const was = last.get(key);
  last.set(key, { offset, at });
  const changed = !!was && was.offset !== offset;
  const from = changed ? was.at : at;
  // At an edge dot the bar cannot move, so it nudges toward the change.
  const dir = changed ? Math.sign(offset - was.offset) : 0;
  const words = unit === 'week' ? ['Previous week', 'Next week', 'Change week'] : ['Previous month', 'Next month', 'Change month'];
  const heading = level === 3
    ? html`<h3 class="mc-label"${id ? html` id="${id}"` : ''}>${label}</h3>`
    : html`<h2 class="mc-label"${id ? html` id="${id}"` : ''}>${label}</h2>`;
  return html`<div class="mc${changed ? ' is-changing' : ''}${className ? ' ' + className : ''}" data-mc data-no-swipe style="--at:${at};--from:${from};--dir:${dir};--nudge:${from === at ? dir : 0}">
    <div class="mc-text">${heading}${sub ? html`<p class="mc-sub">${sub}</p>` : ''}</div>
    <div class="mc-pager" role="group" aria-label="${words[2]}">
      <button type="button" class="mc-step" ${act} data-step="-1" aria-label="${words[0]}"${canBack ? '' : ' disabled'}>${BACK}</button>
      <span class="mc-dots" aria-hidden="true">${Array.from({ length: DOTS }, (_, i) => html`<i class="${i === at ? 'is-on' : ''}"></i>`)}<b class="mc-bar"></b></span>
      <button type="button" class="mc-step" ${act} data-step="1" aria-label="${words[1]}"${canForward ? '' : ' disabled'}>${NEXT}</button>
    </div>
  </div>`;
}

/* ---- swipe ----
   A horizontal swipe on a changer presses its arrow: left for the next
   month, right for the one before. Taps still reach the arrows. */
let swipe = null;
let swiped = false;   // the click that ends a swipe is not a tap

if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', event => {
    const box = event.target.closest && event.target.closest('[data-mc]');
    swiped = false;
    swipe = box && event.button <= 0 ? { box, x: event.clientX, y: event.clientY, id: event.pointerId } : null;
  }, { passive: true });
  document.addEventListener('pointerup', event => {
    if (!swipe || event.pointerId !== swipe.id) return;
    const { box, x, y } = swipe;
    swipe = null;
    const dx = event.clientX - x, dy = event.clientY - y;
    if (Math.abs(dx) < SWIPE || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const button = box.querySelector('.mc-step[data-step="' + (dx < 0 ? 1 : -1) + '"]');
    if (!button || button.disabled) return;
    swiped = true;
    button.click();
  }, { passive: true });
  document.addEventListener('pointercancel', () => { swipe = null; });
  document.addEventListener('click', event => {
    if (!event.isTrusted || !swiped) return;
    swiped = false;
    if (event.target.closest && event.target.closest('[data-mc]')) {
      event.stopPropagation();
      event.preventDefault();
    }
  }, true);
}
