/* The dots pager (styles/ux-month.css): ‹, up to five dots, ›. The active
   dot stretches into a short bar that slides to its place (transform only;
   Reduce Motion turns it off). Used only on the Presider's song Home, to
   page between the member's Presider services.

   dotsPager({ act, index, count, label, countdown }) draws it. `act` is the
   arrows' action, as markup; they add data-step="-1" or "1". With a
   `countdown` key that still plays (ui/countdown.js), the bar fills left to
   right and then moves on to the next. */
import { html } from '../html.js';
import { icon } from './icons.js';
import { countdownOn, countdownFill } from './countdown.js';

const MAX = 5;
const BACK = icon('chevron-left', { className: 'dp-arrow' });
const NEXT = icon('chevron-right', { className: 'dp-arrow' });

/* Where each pager's bar was last, so it slides from there. */
const last = new Map();

export function dotsPager({ act, index, count, label = 'Change', back = 'Previous', next = 'Next', countdown = '' }) {
  if (count < 2) return '';
  const dots = Math.min(count, MAX);
  const at = count <= MAX ? index : Math.round(index * (MAX - 1) / (count - 1));
  const key = String(act);
  const was = last.get(key);
  last.set(key, at);
  const changed = was !== undefined && was !== at;
  const plays = countdown && countdownOn(countdown);
  return html`<div class="dp${changed ? ' is-changing' : ''}" role="group" aria-label="${label}" style="--at:${at};--from:${changed ? was : at}"${plays ? html` data-countdown="${countdown}"` : ''}>
    <button type="button" class="dp-step" ${act} data-step="-1" aria-label="${back}"${index > 0 ? '' : ' disabled'}>${BACK}</button>
    <span class="dp-dots" aria-hidden="true">${Array.from({ length: dots }, (_, i) => html`<i class="${i === at ? 'is-on' : ''}"></i>`)}<b class="dp-bar">${plays ? countdownFill() : ''}</b></span>
    <button type="button" class="dp-step" ${act} data-step="1" aria-label="${next}"${index < count - 1 ? '' : ' disabled'}>${NEXT}</button>
  </div>`;
}
