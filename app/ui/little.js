/* What Little is doing, as html[data-little] (styles/ux-pieces.css):
     idle       floats, blinks now and then
     listening  the member is typing to Little: the head tilts and holds
     thinking   an answer is on its way
     talking    an answer arrived: the mouth moves while it "reads" it out
     cheer      something went well: a hop with three dots
   The assistant header's sheep (an SVG with a face) and the round sheep
   button both follow it. Under Reduce Motion the sheep keeps still; only
   the blink and the talking mouth stay, being tiny. */

const root = () => (typeof document === 'undefined' ? null : document.documentElement);
let timer = 0, base = 'idle';

function show(state) {
  const el = root();
  if (el && el.dataset.little !== state) el.dataset.little = state;
}

/* A lasting state: idle, listening or thinking. A talk or a cheer in
   progress finishes first, then this one shows. */
export function setLittle(state) {
  base = state;
  if (!timer) show(state);
}

function brief(state, ms) {
  clearTimeout(timer);
  show(state);
  timer = setTimeout(() => { timer = 0; show(base); }, ms);
}

/* Talking for about as long as the answer takes to glance over: 200ms
   after the last "word", within 0.6 to 2.6 seconds. */
export function talkFor(text) {
  const words = String(text || '').split(/\s+/).filter(Boolean).length;
  brief('talking', Math.min(2600, Math.max(600, words * 90)) + 200);
}

export function cheer() {
  brief('cheer', 1300);
}

/* Typing to Little: the composer in the assistant sheet. */
if (typeof document !== 'undefined') {
  const composer = target => target && target.closest && target.closest('#schedule-assistant-dialog .assistant-composer-slot') && target.matches('textarea, input[type="text"], input[type="search"], input:not([type])');
  document.addEventListener('focusin', event => { if (composer(event.target) && base === 'idle') setLittle('listening'); });
  document.addEventListener('focusout', event => { if (composer(event.target) && base === 'listening') setLittle('idle'); });
}
