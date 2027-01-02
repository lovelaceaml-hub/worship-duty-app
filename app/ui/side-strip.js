/* The side strip: on a closed iPhone Duo, opened from the Home Screen, the
   clock and battery stand in a column down the right edge. The phone reports
   that column as its right safe area (iOS 27.1), or keeps it back from the
   page until ui/full-width.js asks for it (iOS 27.2 on). The app then puts its menu,
   Tasks, tabs and Little in the column and the page beside it, as Apple's
   own apps do (styles/side-strip.css). Everywhere else, and when the phone
   gives no column, the normal bars stay. */

import { fullWidthColumn, pageSize } from './full-width.js';

/* The column's width in px for this window, or 0 for the normal bars. Only an
   upright window of the closed Duo's size with an inset on the right alone
   has one: a phone held sideways has wide insets too, and so may an open Duo. */
export function stripWidth({ width, height, left, right }) {
  // Under 650 the controls would not fit under each other.
  const closed = width >= 430 && width <= 500 && height >= 650 && height > width;
  return closed && right >= 56 && right <= 120 && left < 20 ? Math.round(right) : 0;
}

let current = 0;
export const sideStrip = () => current;

export function watchSideStrip() {
  const root = document.documentElement;
  const probe = document.createElement('div');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;'
    + 'width:env(safe-area-inset-right,0px);height:env(safe-area-inset-left,0px)';
  document.body.appendChild(probe);
  function update() {
    // The keyboard shrinks only the visible part, never these.
    const { width, height } = pageSize();
    const next = stripWidth({ width, height, left: probe.offsetHeight, right: fullWidthColumn() || probe.offsetWidth });
    if (next === current) return;
    current = next;
    root.toggleAttribute('data-strip', next > 0);
    if (next) root.style.setProperty('--strip-w', next + 'px'); else root.style.removeProperty('--strip-w');
    // Tasks comes first in the column, for the eye and for the keyboard.
    const tasks = document.querySelector('.header-tools [data-slot="header-tasks"]');
    if (tasks) { if (next) tasks.parentElement.prepend(tasks); else tasks.parentElement.append(tasks); }
    window.dispatchEvent(new Event('side-strip'));
  }
  // Folding, opening and turning change the window or only the inset.
  window.addEventListener('resize', update);
  window.addEventListener('full-width', update);
  new ResizeObserver(update).observe(probe);
  update();
}
