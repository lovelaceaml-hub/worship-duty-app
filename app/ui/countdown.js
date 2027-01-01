/* Countdown pills (styles/motion.css .countdown-fill): the selected pill of
   a small set fills left to right, and when it is full the next one is
   selected. Used by Little's waiting items when there are several. Never for
   a service the member is working on: it must not change by itself.

     countdownOn(key)        whether this set still plays by itself
     countdownFill()         the fill, as markup: a span behind the label
     onCountdown(key, next)  what "next" means for this set

   The set's container carries data-countdown="key". The fill holds empty
   for the first third, then fills over the rest of 6s (CSS only). It pauses
   while the set is hovered, focused or touched, and stops for good once the
   member taps or swipes it. Reduce Motion: no fill and no autoplay. Nothing
   here delays a tap: the advance only follows the fill's own animationend. */
import { html } from '../html.js';

const advances = new Map();
const stopped = new Set();

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function countdownOn(key) {
  return !stopped.has(key) && advances.has(key) && !reduced();
}

export function countdownFill() {
  return html`<span class="countdown-fill" aria-hidden="true"></span>`;
}

export function onCountdown(key, next) { advances.set(key, next); }

function stop(set) {
  stopped.add(set.dataset.countdown);
  set.removeAttribute('data-held');
  set.setAttribute('data-stopped', '');
  set.querySelectorAll('.countdown-fill').forEach(fill => fill.remove());
}

if (typeof document !== 'undefined') {
  const setOf = target => target instanceof Element ? target.closest('[data-countdown]') : null;
  // A finger or button down holds it; lifting it (a tap or a swipe) stops it.
  document.addEventListener('pointerdown', event => setOf(event.target)?.setAttribute('data-held', ''), { capture: true, passive: true });
  ['pointerup', 'pointercancel'].forEach(name => document.addEventListener(name, event => {
    const set = setOf(event.target) || document.querySelector('[data-countdown][data-held]');
    if (set) stop(set);
  }, { capture: true, passive: true }));
  // A key press on it is a tap too.
  document.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const set = setOf(event.target);
    if (set) stop(set);
  }, true);
  document.addEventListener('animationend', event => {
    if (event.animationName !== 'countdown-fill') return;
    const set = setOf(event.target);
    const key = set?.dataset.countdown;
    if (!key || !countdownOn(key) || set.matches(':hover, :focus-within, [data-held]')) return;
    advances.get(key)(set);
  }, true);
}
