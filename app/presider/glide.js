/* The slider over the Pick list (Anthony, 2026-12-12): it slides through the
   songs one at a time and the list glides along with the thumb, instead of
   jumping by 100 songs. The 100s and Appendix stay as marks under it.
   - Dragging, a tap on the track or an arrow key sets where the list should
     be; the list eases there a frame at a time, so a short move follows the
     thumb closely and a long one glides and settles.
   - Scrolling the list itself moves the thumb to match.
   - Under Reduce Motion the list goes there at once.
   Nothing redraws; a redraw puts the list and the slider back at the top. */

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const LIST = '#song-root .guide-results';
const GAP = 6;        // the row sits this far below the top of the box
const EASE = 0.24;    // share of the way covered each 60th of a second

/* Where each row starts inside the list, measured once per drawn list. */
const tops = new WeakMap();
function rowTops(list) {
  const rows = list.querySelectorAll(':scope > .guide-hit');
  const known = tops.get(list);
  if (known && known.length === rows.length) return known;
  const base = list.getBoundingClientRect().top - list.scrollTop;
  const found = Array.from(rows, row => row.getBoundingClientRect().top - base);
  tops.set(list, found);
  return found;
}

function maxScroll(list) { return Math.max(0, list.scrollHeight - list.clientHeight); }
function sliderFor(list) { return list.parentElement?.querySelector('.guide-jump input[type=range]') || null; }
function listFor(slider) { return slider.closest('.guide-panel, #song-root')?.querySelector('.guide-results') || null; }

function describe(slider, list, index) {
  const number = list.querySelectorAll(':scope > .guide-hit')[index]?.querySelector('.num')?.textContent.trim();
  if (number) slider.setAttribute('aria-valuetext', 'From ' + number);
}

/* The glide under way: the list, where it is going, where it is now. */
let glide = null;
let quietUntil = 0;   // the list's own scroll events are ours until then

function stop() {
  if (glide && glide.frame) cancelAnimationFrame(glide.frame);
  glide = null;
}

function step(time) {
  const g = glide;
  if (!g || !g.list.isConnected) { glide = null; return; }
  const dt = g.last ? Math.min(64, time - g.last) : 16.7;
  g.last = time;
  const goal = Math.min(g.goal, maxScroll(g.list));
  const gap = goal - g.at;
  if (Math.abs(gap) < 0.5) {
    g.list.scrollTop = goal;
    quietUntil = performance.now() + 120;
    glide = null;
    return;
  }
  g.at += gap * (1 - Math.pow(1 - EASE, dt / 16.7));
  g.list.scrollTop = g.at;
  quietUntil = performance.now() + 120;
  g.frame = requestAnimationFrame(step);
}

/* The slider moved: send the list to that song. */
export function slideTo(slider) {
  const list = listFor(slider);
  if (!list) return;
  const found = rowTops(list);
  if (!found.length) return;
  const index = Math.max(0, Math.min(found.length - 1, Math.round(Number(slider.value) || 0)));
  describe(slider, list, index);
  const goal = Math.max(0, Math.min(maxScroll(list), found[index] - GAP));
  if (reduced()) {
    stop();
    list.scrollTop = goal;
    quietUntil = performance.now() + 120;
    return;
  }
  if (glide && glide.list === list) { glide.goal = goal; return; }
  stop();
  glide = { list, goal, at: list.scrollTop, last: 0, frame: 0 };
  glide.frame = requestAnimationFrame(step);
}

/* The member scrolled the list: the thumb follows, unless the scroll is
   the glide's own or a finger is on the slider. */
let held = null;
let pendingSync = 0;
function sync(list) {
  pendingSync = 0;
  const slider = sliderFor(list);
  if (!slider || held === slider) return;
  const found = rowTops(list);
  if (!found.length) return;
  const top = list.scrollTop + GAP;
  let index;
  if (list.scrollTop >= maxScroll(list) - 1) index = found.length - 1;
  else {
    let low = 0, high = found.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (found[mid] <= top + 1) low = mid; else high = mid - 1;
    }
    index = low;
  }
  if (Number(slider.value) !== index) slider.value = String(index);
  describe(slider, list, index);
}

if (typeof document !== 'undefined') {
  document.addEventListener('scroll', event => {
    const list = event.target;
    if (!(list instanceof Element) || !list.matches(LIST)) return;
    if (glide || performance.now() < quietUntil || pendingSync) return;
    pendingSync = requestAnimationFrame(() => sync(list));
  }, { capture: true, passive: true });

  // A finger or the mouse on the list takes over from a glide.
  ['wheel', 'touchstart'].forEach(type => document.addEventListener(type, event => {
    if (glide && event.target instanceof Element && glide.list.contains(event.target)) { stop(); quietUntil = 0; }
  }, { capture: true, passive: true }));

  const SLIDER = '.guide-jump input[type=range]';
  document.addEventListener('pointerdown', event => {
    if (event.target instanceof Element && event.target.matches(SLIDER)) held = event.target;
  }, { capture: true, passive: true });
  const letGo = () => { held = null; };
  document.addEventListener('pointerup', letGo, { capture: true, passive: true });
  document.addEventListener('pointercancel', letGo, { capture: true, passive: true });
}
