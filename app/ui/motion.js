/* Motion for the whole app. styles/motion.css holds the tokens, keyframes
   and entrances; this file adds what CSS cannot do alone:
     enterView(view)        marks a freshly shown screen (#view[data-enter])
                            so its blocks rise in, a beat apart
     transitionView(update) runs a screen change inside a View Transition
                            (a cross-fade with an 8px rise) where supported
     playLottie(el, name, { loop })
                            plays a Lottie file from assets/motion/ in `el`
     celebrate(name)        a short centred overlay ("sent", "confirmed")
     toastMotion(toast)     a drawn check on a confirmation toast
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

/* The mark comes off once the longest entrance (.5s plus stagger) is over,
   so live redraws of the same screen never replay it. */
export function enterView(view) {
  if (!view) return;
  clearTimeout(timer);
  view.removeAttribute('data-enter');
  void view.offsetWidth; // restart the animation on back-to-back changes
  view.setAttribute('data-enter', '');
  timer = setTimeout(() => view.removeAttribute('data-enter'), 1000);
}

/* A screen change from a tab or a swipe: the old screen cross-fades into the
   new one as it rises 8px. The browser first takes a picture of the old
   screen, so `update` runs a frame later; use this only where nothing reads
   the new screen straight after. Without the API, under Reduce Motion or in
   a hidden tab, the update runs at once. */
export function transitionView(update) {
  if (typeof document === 'undefined' || !document.startViewTransition || reduced() || hidden()) { update(); return; }
  const root = document.documentElement;
  root.dataset.transition = '';
  try {
    const transition = document.startViewTransition(update);
    transition.finished.finally(() => delete root.dataset.transition);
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
  active.animate({ transform: ['translateX(' + dx + 'px)', 'none'] }, { duration: 300, easing: ease });
}

if (typeof document !== 'undefined' && typeof MutationObserver === 'function') {
  document.addEventListener('pointerdown', remember, true);
  document.addEventListener('keydown', event => { if (event.key === ' ' || event.key === 'Enter') remember(event); }, true);
  const start = () => {
    const view = document.getElementById('view');
    if (!view) return;
    playSlots(view);
    new MutationObserver(() => { slide(view); playSlots(view); }).observe(view, { childList: true, subtree: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
  // A hidden tab runs nothing: CSS animations pause and Lottie freezes.
  const sync = () => {
    document.documentElement.toggleAttribute('data-hidden', hidden());
    if (window.lottie) hidden() ? window.lottie.freeze() : window.lottie.unfreeze();
  };
  document.addEventListener('visibilitychange', sync);
  sync();
}
