/* Motion for the whole app. styles/motion.css holds the tokens, keyframes
   and recipes; this file adds what CSS cannot do alone:
     enterView(view)        on the app's first screen only, marks it
                            (#view[data-enter]) and numbers its blocks and
                            list rows (--i) for one short, soft stagger
     revealWords(el)        a new reply appears word by word, each word
                            flashing grey to its own colour
     transitionView(update) runs a tab change inside a View Transition (the
                            header and tabs stay; the screens crossfade and
                            the new one rises 6px) where supported
     playLottie(el, name, { loop })
                            plays a Lottie file from assets/motion/ in `el`
     celebrate(name)        a short centred overlay ("sent", "confirmed")
     toastMotion(toast)     a drawn check on a confirmation toast
   It also keeps presses instant on iOS (.is-pressed on pointerdown), gives a
   light tick on switches and segmented controls (Android), and keeps the
   edge fades of rows that scroll sideways (.edge-fade).
   Elements with data-lottie="name" (data-loop to repeat) play by themselves
   when they appear in the screen. The player (vendor/lottie_light.min.js)
   loads only when the first animation plays.
   Reduce Motion: no movement, blur or loops. Screens fade, loops show a
   still frame, and the success check plays once, quickly. Nothing plays
   while the tab is hidden. */

/* Full stamped paths, so the service worker keeps them for offline use. */
const FILES = {
  'success-check': 'assets/motion/success-check.json?v=DEV',
  'songs-confirmed': 'assets/motion/songs-confirmed.json?v=DEV',
  'all-caught-up': 'assets/motion/all-caught-up.json?v=DEV',
  loading: 'assets/motion/loading.json?v=DEV',
  'request-sent': 'assets/motion/request-sent.json?v=DEV',
  'swap-done': 'assets/motion/swap-done.json?v=DEV',
  'duty-confirmed': 'assets/motion/duty-confirmed.json?v=DEV',
  streak: 'assets/motion/streak.json?v=DEV'
};
const PLAYER = 'vendor/lottie_light.min.js?v=DEV';
/* The frame a loop rests on under Reduce Motion. */
const STILL = { 'all-caught-up': 45, loading: 20 };

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

/* ---- screen entrances ---- */

let timer = 0;
let entered = false;

/* The lists whose rows settle in one after another on the first screen. */
const LISTS = '.duty-group, .duty-waiting, .settings-groups, .department-list, .manage-tiles, .plan-days, .song-list, .week-list, .ux-list, .assistant-starters, .help-list, .whats-new-list';

/* Only the very first screen after the app opens gets an entrance: its
   blocks and rows settle in from 40% opacity, all done within 250ms
   (motion.css). Every later screen change (a tab, a pushed page) is the one
   short crossfade of transitionView() or transitions.js, with nothing on
   screen starting invisible; live redraws of the same screen never animate.
   The mark comes off once the entrance is over. */

/* Word reveal with a grey flash (motion.css .wf): each word of `el` pops
   up 6px and settles from a muted grey to its own colour, 30ms apart, the
   whole run kept within 600ms. Nested markup (bold, lists) stays; text in
   `skip` (buttons, results, screen-reader labels) is left alone. A screen
   reader reads each original phrase once from a hidden copy, never word by
   word; the animated words are aria-hidden and not copied with a selection
   of the copy. Off under Reduce Motion. Returns the number of words. */
const REVEAL_SKIP = 'button, a, input, select, textarea, time, details, .sr-only, [aria-hidden="true"]';
const REVEAL_MAX = 240;
export function revealWords(el, { skip = '' } = {}) {
  if (!el || reduced() || el.dataset.revealed !== undefined) return 0;
  const avoid = skip ? REVEAL_SKIP + ', ' + skip : REVEAL_SKIP;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode: node => node.data.trim() && !node.parentElement.closest(avoid) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  const total = nodes.reduce((sum, node) => sum + node.data.trim().split(/\s+/).length, 0);
  if (!total || total > REVEAL_MAX) return 0;
  el.dataset.revealed = '';
  const step = total > 1 ? Math.min(30, 600 / (total - 1)) : 0;
  let at = 0;
  for (const node of nodes) {
    const text = node.data;
    const spoken = document.createElement('span');
    spoken.className = 'sr-only reveal-text';
    spoken.textContent = text;
    const shown = document.createElement('span');
    shown.className = 'reveal-words';
    shown.setAttribute('aria-hidden', 'true');
    // Keep the original spacing, so words still wrap and join as before.
    shown.append(...text.split(/(\s+)/).filter(Boolean).map(part => {
      if (/^\s+$/.test(part)) return document.createTextNode(part);
      const word = document.createElement('span');
      word.className = 'wf';
      word.style.setProperty('--d', Math.round(at++ * step) + 'ms');
      word.textContent = part;
      return word;
    }));
    node.replaceWith(spoken, shown);
  }
  return total;
}

export function enterView(view) {
  if (!view) return;
  clearTimeout(timer);
  view.removeAttribute('data-enter');
  if (entered) return;
  entered = true;
  if (reduced() || hidden()) return;
  const blocks = view.children.length === 1 ? view.firstElementChild.children : view.children;
  Array.from(blocks).forEach((block, i) => block.style.setProperty('--i', String(i)));
  view.querySelectorAll(LISTS).forEach(list => {
    list.setAttribute('data-stagger', '');
    Array.from(list.children).forEach((row, i) => row.style.setProperty('--i', String(i + 2)));
  });
  view.setAttribute('data-enter', '');
  timer = setTimeout(() => view.removeAttribute('data-enter'), 400);
}

/* ---- expand and collapse across redraws ----
   A screen draws a row it just opened or closed as it was, marked
   data-turn, with data-open saying where it goes; after the draw the row
   flips, so its grid rows open or close (motion.css .expand). turn(key)
   notes the row; turning(key) asks whether it is that row. */
let turned = { key: '', at: 0 };
export function turn(key) { turned = { key: String(key || ''), at: Date.now() }; }
export function turning(key) { return !!key && turned.key === key && Date.now() - turned.at < 400; }
function playTurns(root) {
  root.querySelectorAll('.expand[data-turn]').forEach(rows => {
    rows.removeAttribute('data-turn');
    void rows.offsetWidth;
    const open = rows.dataset.open === 'true';
    rows.classList.toggle('is-open', open);
    if (!open) { rows.inert = true; rows.setAttribute('aria-hidden', 'true'); }
  });
}

/* A sheet that has just opened: its chips and rows rise in one after
   another (motion.css), once; later redraws of the sheet stay still. */
export function enterSheet(dialog) {
  if (!dialog) return;
  dialog.querySelectorAll('.reason-chips, .ux-list, .swap-list').forEach(list =>
    Array.from(list.children).forEach((row, i) => row.style.setProperty('--i', String(i))));
  dialog.setAttribute('data-entering', '');
  setTimeout(() => dialog.removeAttribute('data-entering'), 700);
}

/* A screen change from a tab: the header and tab bar stay put while the
   old screen crossfades into the new one in 180ms, the new one rising 6px.
   The old screen stays on show until the new one is painted. The browser first
   takes a picture of the old screen, so `update` runs a frame later; use
   this only where nothing reads the new screen straight after. Without the
   API, under Reduce Motion or in a hidden tab, the update runs at once. */
export function transitionView(update) {
  if (typeof document === 'undefined' || !document.startViewTransition || reduced() || hidden()) { update(); return; }
  const root = document.documentElement;
  root.dataset.transition = 'tab';
  try {
    const transition = document.startViewTransition(update);
    transition.finished.finally(() => { if (root.dataset.transition === 'tab') delete root.dataset.transition; });
    transition.ready.catch(() => {});
  } catch (_error) {
    delete root.dataset.transition;
    update();
  }
}

/* ---- Lottie ---- */

let player = null;
const sources = new Map();
const playing = new Set();

function loadPlayer() {
  if (window.lottie) return Promise.resolve(window.lottie);
  if (!player) player = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = PLAYER;
    script.async = true;
    script.onload = () => window.lottie ? resolve(window.lottie) : reject(new Error('The animation player did not start.'));
    script.onerror = () => { player = null; reject(new Error('The animation player did not load.')); };
    document.head.append(script);
  });
  return player;
}

function loadSource(name) {
  if (!sources.has(name)) {
    sources.set(name, fetch(FILES[name]).then(response => {
      if (!response.ok) throw new Error(name + ' did not load.');
      return response.json();
    }).catch(error => { sources.delete(name); throw error; }));
  }
  return sources.get(name);
}

/* Animations whose element left the page are freed. */
function sweep() {
  playing.forEach(item => {
    if (item.el.isConnected) return;
    item.anim.destroy();
    playing.delete(item);
  });
}

export async function playLottie(el, name, { loop = false } = {}) {
  if (!el || !FILES[name]) return null;
  el.dataset.lottieState = 'loading';
  let lottie, source;
  try { [lottie, source] = await Promise.all([loadPlayer(), loadSource(name)]); }
  catch (_error) { el.dataset.lottieState = 'failed'; return null; }
  if (!el.isConnected) return null;
  sweep();
  const still = loop && reduced();
  el.textContent = '';
  const anim = lottie.loadAnimation({
    container: el, renderer: 'svg', loop: loop && !still, autoplay: false,
    animationData: structuredClone(source), // the player changes the data it is given
    rendererSettings: { preserveAspectRatio: 'xMidYMid meet', progressiveLoad: false }
  });
  playing.add({ el, anim });
  el.dataset.lottie = name;
  el.dataset.lottieState = 'playing';
  anim.addEventListener('complete', () => { el.dataset.lottieState = 'done'; });
  if (still) {
    anim.goToAndStop(STILL[name] || 0, true);
    el.dataset.lottieState = 'still';
  } else if (loop) {
    // Start where a loop drawn earlier would be by now, so a redraw of the
    // screen does not visibly restart it.
    const frames = anim.totalFrames || 1;
    anim.goToAndPlay(Math.floor(performance.now() / 1000 * (source.fr || 60)) % frames, true);
  } else {
    if (reduced()) anim.setSpeed(1.6);
    anim.play();
  }
  if (hidden()) lottie.freeze();
  return anim;
}

/* A short, centred mark over the screen that never takes a tap. */
export function celebrate(name = 'success-check') {
  if (typeof document === 'undefined' || hidden()) return;
  document.querySelector('.motion-celebrate')?.remove();
  const layer = document.createElement('div');
  layer.className = 'motion-celebrate';
  layer.setAttribute('aria-hidden', 'true');
  const mark = document.createElement('div');
  mark.className = 'motion-celebrate-mark lottie';
  layer.append(mark);
  document.body.append(layer);
  const close = () => {
    if (!layer.isConnected || layer.dataset.leaving) return;
    layer.dataset.leaving = '';
    setTimeout(() => layer.remove(), 260);
  };
  playLottie(mark, name).then(anim => {
    if (!anim) return close();
    anim.addEventListener('complete', () => setTimeout(close, 250));
  });
  setTimeout(close, 2200);
}

/* A confirmation toast gets a drawn check; a request sent also gets the
   centred check. Problems and plain notes are left as they are. */
const DONE = /\b(sent|saved|changed|withdrawn|recorded|done|copied|added|accepted|confirmed)\b/i;
export function toastMotion(item) {
  const text = item.textContent || '';
  if (!DONE.test(text) || /\b(not|could not|no longer)\b/i.test(text)) return;
  const mark = document.createElement('span');
  mark.className = 'toast-mark lottie';
  mark.setAttribute('aria-hidden', 'true');
  item.prepend(mark);
  item.classList.add('has-mark');
  playLottie(mark, 'success-check');
  if (/request was sent/i.test(text)) celebrate('success-check');
}

/* ---- slots, sliding thumbs, hidden tabs ---- */

function playSlots(root) {
  root.querySelectorAll('[data-lottie]:not([data-lottie-state])').forEach(el =>
    playLottie(el, el.dataset.lottie, { loop: el.hasAttribute('data-loop') }));
}

/* Every redraw draws the screen anew, so a switch or a segmented control
   would jump to its new place. The one the member pressed slides there from
   where it was. */
let pressed = null;
function remember(event) {
  const control = event.target.closest && event.target.closest('input[role="switch"], .segmented button');
  if (!control || reduced()) { pressed = null; return; }
  const group = control.closest('.segmented');
  const active = group && group.querySelector('[aria-pressed="true"], .is-active');
  pressed = {
    key: keyOf(control.matches('input') ? control : group),
    checked: control.checked,
    from: active ? active.getBoundingClientRect() : null,
    at: Date.now()
  };
}
function keyOf(el) {
  if (!el) return '';
  if (el.id) return '#' + CSS.escape(el.id);
  const first = el.matches('input') ? el : el.querySelector('button');
  if (!first) return '';
  const attrs = Array.from(first.attributes).filter(a => a.name.startsWith('data-') && !/^data-(value|view|section|mode|step)$/.test(a.name) || a.name === 'name')
    .map(a => '[' + a.name + '="' + CSS.escape(a.value) + '"]').join('');
  return (el.matches('input') ? 'input[role="switch"]' : '.segmented button') + attrs;
}
function slide(view) {
  if (!pressed || Date.now() - pressed.at > 1500 || !pressed.key) return;
  const was = pressed;
  pressed = null;
  let el;
  try { el = view.querySelector(was.key); } catch (_error) { return; }
  if (!el) return;
  const ease = 'cubic-bezier(.16, 1, .3, 1)';
  if (el.matches('input')) {
    if (el.checked === was.checked) return;
    const thumb = getComputedStyle(el, '::after');
    const travel = el.clientWidth - parseFloat(thumb.width) - 2 * (parseFloat(thumb.left) || 0);
    const at = checked => checked ? 'translateX(' + travel + 'px)' : 'translateX(0)';
    try { el.animate({ transform: [at(was.checked), at(el.checked)] }, { duration: 300, easing: ease, pseudoElement: '::after' }); } catch (_error) { /* no pseudo-element animation here */ }
    return;
  }
  const group = el.closest('.segmented');
  const active = group && group.querySelector('[aria-pressed="true"], .is-active');
  if (!active || !was.from) return;
  const to = active.getBoundingClientRect();
  const dx = was.from.left - to.left;
  if (Math.abs(dx) < 1) return;
  active.animate(bounce(dx), { duration: 500, easing: 'linear' });
}

/* AI Studio's thumb bounce: there at 32%, then 4px past, 2px back and 1px
   past before it rests. */
function bounce(dx) {
  const way = -Math.sign(dx);
  const at = (x, offset, easing = 'cubic-bezier(.22, 1, .36, 1)') => ({ transform: 'translateX(' + x + 'px)', offset, easing });
  return [at(dx, 0), at(0, .32, 'ease-in-out'), at(4 * way, .62, 'ease-in-out'), at(-2 * way, .82, 'ease-in-out'), at(way, .93, 'ease-in-out'), { transform: 'none', offset: 1 }];
}

/* ---- presses ----
   iOS shows :active late, so a press is marked at once on pointerdown and
   cleared when the finger lifts, leaves or scrolls. */
const PRESSABLE = 'button, .primary, .ghost, .chip, [role="button"], a.button, .settings-row, .svc-card';
let pressedEl = null;
function pressDown(event) {
  if (event.button > 0) return;
  const el = event.target.closest && event.target.closest(PRESSABLE);
  pressUp();
  if (!el || el.disabled) return;
  pressedEl = el;
  el.classList.add('is-pressed');
}
function pressUp() {
  if (!pressedEl) return;
  pressedEl.classList.remove('is-pressed');
  pressedEl = null;
}

/* A light tick on a switch or a segmented control (Android only). */
function tick(event) {
  const el = event.target.closest && event.target.closest('input[role="switch"], .segmented button, .sch-switch button');
  if (el && !reduced()) navigator.vibrate?.(6);
}

/* ---- edge fades on rows that scroll sideways ----
   Any row with class="edge-fade" fades about 24px at an end that has more
   to show (styles/motion.css). Where the browser has scroll-driven
   animations the CSS follows the scroll by itself; everywhere else, and
   under Reduce Motion, this sets data-fade-start / data-fade-end and the
   fade eases in and out. One passive listener serves every row. */
const EDGE_ROWS = '.edge-fade';
function edgeFade(el) {
  if (!el || !el.isConnected) return;
  const room = el.scrollWidth - el.clientWidth;
  // scrollLeft is negative in a right-to-left row
  const at = Math.abs(el.scrollLeft);
  el.toggleAttribute('data-fade-start', room > 2 && at > 2);
  el.toggleAttribute('data-fade-end', room > 2 && at < room - 2);
}
let edgeFrame = 0;
function allEdges() {
  if (edgeFrame) return;
  edgeFrame = requestAnimationFrame(() => {
    edgeFrame = 0;
    document.querySelectorAll(EDGE_ROWS).forEach(edgeFade);
  });
}

if (typeof document !== 'undefined' && typeof MutationObserver === 'function') {
  document.addEventListener('pointerdown', remember, true);
  document.addEventListener('pointerdown', pressDown, { capture: true, passive: true });
  ['pointerup', 'pointercancel', 'dragstart'].forEach(name => document.addEventListener(name, pressUp, { capture: true, passive: true }));
  document.addEventListener('scroll', event => {
    pressUp();
    if (event.target instanceof Element && event.target.matches(EDGE_ROWS)) edgeFade(event.target);
  }, { capture: true, passive: true });
  document.addEventListener('click', tick, true);
  window.addEventListener('resize', allEdges, { passive: true });
  document.addEventListener('keydown', event => { if (event.key === ' ' || event.key === 'Enter') remember(event); }, true);
  const start = () => {
    const view = document.getElementById('view');
    if (!view) return;
    playSlots(view);
    new MutationObserver(() => { playTurns(view); slide(view); playSlots(view); }).observe(view, { childList: true, subtree: true });
  };
  // Rows outside #view too (the subnav copy, the presider page).
  const watchRows = () => { allEdges(); new MutationObserver(allEdges).observe(document.body, { childList: true, subtree: true }); };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
    document.addEventListener('DOMContentLoaded', watchRows, { once: true });
  } else { start(); watchRows(); }
  // A hidden tab runs nothing: CSS animations pause and Lottie freezes.
  const sync = () => {
    document.documentElement.toggleAttribute('data-hidden', hidden());
    if (window.lottie) hidden() ? window.lottie.freeze() : window.lottie.unfreeze();
  };
  document.addEventListener('visibilitychange', sync);
  sync();
}

/* ---- pinned headers ---- */

/* Marks each header in `els` with data-stuck while it sits pinned under the
   app header (position: sticky; top: var(--label-top)), so CSS can give it
   a hairline and a light blur only then. One observer watches the headers
   themselves against a viewport that starts 1px below the pin line: a header
   resting at the pin line is cut by that 1px, a header in its own place is
   whole. Nothing runs on scroll, and taps are never held up. */
let pinWatch = null;
let pinTop = NaN;
let pinned = [];
function pinObserver(top) {
  if (pinWatch && top === pinTop) return pinWatch;
  if (pinWatch) pinWatch.disconnect();
  pinTop = top;
  pinWatch = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const stuck = entry.intersectionRatio < 1 && entry.boundingClientRect.top <= pinTop + 1;
      entry.target.toggleAttribute('data-stuck', stuck);
    }
  }, { rootMargin: `-${top + 1}px 0px 0px 0px`, threshold: [0, 1] });
  return pinWatch;
}
export function watchPinned(els) {
  if (pinWatch) pinWatch.disconnect();
  pinned = [...els].filter(el => el && el.isConnected);
  if (!pinned.length || typeof IntersectionObserver !== 'function') return;
  const top = Math.max(0, parseFloat(getComputedStyle(pinned[0]).top) || 0);
  const watch = pinObserver(top);
  pinned.forEach(el => watch.observe(el));
}
if (typeof window !== 'undefined') {
  window.addEventListener('resize', () => { if (pinned.length) watchPinned(pinned); }, { passive: true });
}
