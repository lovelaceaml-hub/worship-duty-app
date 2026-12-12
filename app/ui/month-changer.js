/* The one month changer (styles/ux-month.css), used on every screen that
   pages by month: My Duty and the Schedule (where it pages weeks too),
   Availability and Manage's month plan.

   It shows the month's name ("July 2026") and two plain round arrows,
   ‹ and ›. The name slides in from the side it came from (transform only;
   Reduce Motion turns it off). Only the arrows page; a swipe does not.

   monthChanger({ act, label, ... }) draws it. `act` is the arrows' action,
   as markup (html`data-act="plan-month"`); they add data-step="-1" or "1",
   so each screen handles the change in its own action. `offset` is how far
   the shown month (or week) is from this one, so the name knows which side
   to come from. */
import { html } from '../html.js';
import { icon } from './icons.js';

const BACK = icon('chevron-left', { className: 'mc-arrow' });
const NEXT = icon('chevron-right', { className: 'mc-arrow' });

/* What each changer showed last, so the name slides from that side. */
const last = new Map();

export function monthChanger({ act, label, sub = '', offset = 0, unit = 'month', canBack = true, canForward = true, id = '', level = 2, className = '' }) {
  const key = String(act) + unit;
  const was = last.get(key);
  last.set(key, offset);
  const changed = was !== undefined && was !== offset;
  const dir = changed ? Math.sign(offset - was) : 0;
  const words = unit === 'week' ? ['Previous week', 'Next week', 'Change week'] : ['Previous month', 'Next month', 'Change month'];
  const heading = level === 3
    ? html`<h3 class="mc-label"${id ? html` id="${id}"` : ''}>${label}</h3>`
    : html`<h2 class="mc-label"${id ? html` id="${id}"` : ''}>${label}</h2>`;
  return html`<div class="mc${changed ? ' is-changing' : ''}${className ? ' ' + className : ''}" data-mc style="--dir:${dir}">
    <div class="mc-text">${heading}${sub ? html`<p class="mc-sub">${sub}</p>` : ''}</div>
    <div class="mc-arrows" role="group" aria-label="${words[2]}">
      <button type="button" class="mc-step" ${act} data-step="-1" aria-label="${words[0]}"${canBack ? '' : ' disabled'}>${BACK}</button>
      <button type="button" class="mc-step" ${act} data-step="1" aria-label="${words[1]}"${canForward ? '' : ' disabled'}>${NEXT}</button>
    </div>
  </div>`;
}
