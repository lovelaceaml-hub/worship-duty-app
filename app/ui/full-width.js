/* The whole screen on a closed iPhone Duo, for the app opened from the Home
   Screen. The phone keeps a column on the right for its clock, and since iOS
   27.2 it hands the page only what is left of it (382 of 466), with no safe
   area to say so. CSS cannot reach past that edge. Asking for the screen's
   own size in the viewport tag does lay the page out across all of it.

   iOS still treats that column as its own, so three things are put right:
   - a tap there reaches the page without the button under it, so it is
     passed on to that button (watchTaps);
   - over a sheet or the open menu not even that arrives, so their own
     buttons stay left of the column (html[data-column], styles/side-strip.css);
   - the page could slide sideways by the column's width, so it is held.
   Only the side column's buttons live there (ui/side-strip.js); the page and
   its lists stay left of it. Every other phone and browser is left alone. */

import { PAGE } from '../release.js';

const NARROWEST = 56, WIDEST = 120;   // the column's width, in px
const TAP = 10;                       // a finger that moves more is no tap

/* The column the phone kept back, or 0. `layout` is the page at its normal
   width; `right` is the safe area the phone reports there. */
export function keptColumn({ screenWidth, width, height, right }) {
  const column = Math.round(screenWidth - width);
  const closed = screenWidth >= 430 && screenWidth <= 500 && height >= 650 && height > screenWidth;
  return closed && !right && column >= NARROWEST && column <= WIDEST ? column : 0;
}

let size = null;      // { width, height } while the page is laid out full width
let column = 0;

export const fullWidthColumn = () => column;
/* The page's own size. innerWidth and innerHeight are not it while the page
   is laid out full width: iOS goes on reporting the part left of the column. */
export const pageSize = () => size || { width: window.innerWidth, height: window.innerHeight };

const scale = () => window.visualViewport?.scale ?? 1;
const zoomed = () => scale() > 1.01;  // by the member; iOS alone goes under 1
const homeScreenApp = () => window.navigator.standalone === true;

export function watchFullWidth() {
  const meta = document.querySelector('meta[name="viewport"]');
  if (!meta || !homeScreenApp()) return;
  const normal = meta.content;
  const root = document.documentElement;
  const probe = document.createElement('div');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = 'position:fixed;left:0;top:0;height:0;visibility:hidden;pointer-events:none;width:env(safe-area-inset-right,0px)';
  document.body.appendChild(probe);
  let seen = '';
  const shape = () => [screen.width, window.innerWidth, matchMedia('(orientation: portrait)').matches].join();

  function apply() {
    const before = column;
    meta.content = normal;
    const layout = { screenWidth: screen.width, width: root.clientWidth, height: root.clientHeight, right: probe.offsetWidth };
    column = keptColumn(layout);
    size = column ? { width: screen.width, height: layout.height } : null;
    if (size) meta.content = normal.replace(/width=[^,]*/, `width=${size.width}, height=${size.height}`) + ', minimum-scale=1';
    root.toggleAttribute('data-column', !!size);
    seen = shape();
    if (column !== before) window.dispatchEvent(new Event('full-width'));
  }
  // The keyboard changes none of the shape's parts; folding and turning do.
  const check = () => {
    if (scale() < .99) { unshrink(); return; }
    if (!zoomed() && shape() !== seen) apply();
  };
  // iOS can shrink the page a little for the keyboard and leave it so. One
  // layout at the normal width, once the typing is over, gives its size back.
  let mending = false;
  function unshrink() {
    if (mending || !size) return;
    mending = true;
    setTimeout(() => {
      if (!size || typing() || scale() >= .99) { mending = false; return; }
      meta.content = normal;
      twoFrames(() => { apply(); setTimeout(() => { mending = false; }, 1000); });
    }, 400);
  }
  document.addEventListener('focusout', () => setTimeout(check, 400));
  window.addEventListener('resize', check);
  window.visualViewport?.addEventListener('resize', check);
  // Folded or opened while the app was away: no resize comes for it.
  const back = () => { if (!document.hidden) setTimeout(() => { if (!typing() && !zoomed()) apply(); }, 300); };
  document.addEventListener('visibilitychange', back);
  window.addEventListener('pageshow', event => { if (event.persisted) back(); });

  let holding = false;
  window.addEventListener('scroll', () => {
    if (!size || !window.scrollX || holding || zoomed()) return;
    window.scrollTo({ left: 0, top: window.scrollY, behavior: 'instant' });
    holding = true;
    // iOS can hold a slide against scrollTo. One layout at the normal width ends it.
    twoFrames(() => {
      if (!size || !window.scrollX) { holding = false; return; }
      const full = meta.content;
      meta.content = normal;
      twoFrames(() => { if (size) meta.content = full; holding = false; });
    });
  }, { passive: true });

  watchTaps();
  apply();
}

/* Only an iPhone Duo's Home Screen app has something to report: its screen is
   466 wide, as no other iPhone's is. */
export const isDuoApp = () => homeScreenApp() && screen.width >= 460 && screen.width <= 475;

/* The sizes this phone gives the app, for Settings, Screen check. Sizes
   only: nothing about the member. */
export function screenReport() {
  const root = document.documentElement, view = window.visualViewport;
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100dvh;visibility:hidden;box-sizing:border-box;'
    + 'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
  document.body.appendChild(probe);
  const style = getComputedStyle(probe);
  const edges = [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft].map(edge => Math.round(parseFloat(edge))).join(' ');
  const full = `${probe.offsetWidth} x ${probe.offsetHeight}`;
  probe.remove();
  return [
    `Screen ${screen.width} x ${screen.height}`,
    `Window ${window.innerWidth} x ${window.innerHeight}`,
    `Page ${root.clientWidth} x ${root.clientHeight}`,
    `Full ${full}`,
    `Visible ${Math.round(view?.width || 0)} x ${Math.round(view?.height || 0)}, zoom ${view?.scale ?? 1}`,
    `Edges ${edges}`,
    `Side column ${column}, strip ${root.hasAttribute('data-strip') ? 'on' : 'off'}`,
    `iOS ${/OS (\d+(?:_\d+)*)/.exec(navigator.userAgent)?.[1].replace(/_/g, '.') || '?'}, app ${PAGE}`
  ].join('\n');
}

const twoFrames = run => requestAnimationFrame(() => requestAnimationFrame(run));
const typing = () => !!document.activeElement?.matches('input:not([type="checkbox"], [type="radio"], [type="range"]), textarea, select');

/* ---- Taps in the column ---- */

const CONTROLS = 'button, a[href], summary, input, select, textarea, label, [role="button"]';
const FIELDS = 'input, select, textarea';
const openDialog = () => [...document.querySelectorAll('dialog:modal')].pop() || null;
const holds = (el, x, y) => { const box = el.getBoundingClientRect(); return box.width > 0 && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom; };
const inColumn = (x, target) => !!size && x >= size.width - column && !(target instanceof Element && target.closest(CONTROLS + ', dialog'));

/* The control under a point in the column. iOS finds nothing there itself, so
   this looks at where they are: in the open dialog if there is one, and
   otherwise only at what floats over the page (the side column, a menu and
   its scrim), the topmost first. The page itself never reaches in here. */
function controlAt(x, y) {
  const dialog = openDialog();
  // The open menu's scrim is only painted over the column: a tap there closes it.
  const scrim = dialog ? null : document.querySelector('[data-slot="scrim"]:not([hidden])');
  if (scrim) return scrim;
  let found = null, top = dialog ? -1 : 0;
  (dialog || document).querySelectorAll(CONTROLS).forEach(el => {
    if (!holds(el, x, y) || el.closest('[inert], [hidden]')) return;
    const style = getComputedStyle(el);
    if (style.visibility !== 'visible' || style.pointerEvents === 'none') return;
    const layer = layerAt(el, x, y);
    if (layer > top || (layer === top && dialog)) { found = el; top = layer; }
  });
  return found;
}

/* How high a control floats: 0 in the page, -2 where a scrolling box around
   it hides that point. */
function layerAt(el, x, y) {
  for (let at = el; at && at !== document.body; at = at.parentElement) {
    const style = getComputedStyle(at);
    if (at !== el && style.overflowY !== 'visible' && !holds(at, x, y)) return -2;
    if (style.position === 'fixed') return 1 + (Number(style.zIndex) || 0);
  }
  return 0;
}

/* What a press in the column is on, for code that listens for presses. */
export const pressedOn = event => (inColumn(event.clientX, event.target) && controlAt(event.clientX, event.clientY)) || event.target;

/* A tap beside an open sheet closes it, in the column too. */
function tapBeside(x, y) {
  const dialog = openDialog();
  if (!dialog || holds(dialog.querySelector('.sheet-panel') || dialog, x, y)) return;
  const at = { bubbles: true, cancelable: true, clientX: x, clientY: y };
  dialog.dispatchEvent(new PointerEvent('pointerdown', { ...at, isPrimary: true, pointerType: 'touch' }));
  dialog.dispatchEvent(new MouseEvent('click', at));
}

/* Drags that a slider, a scrolling row or a grip uses itself. */
const slides = target => target instanceof Element && !!target.closest('input[type="range"], .scroll-x, .edge-fade, .stats-strip, .guide-grip, .assistant-launch');

function watchTaps() {
  let tap = null, slide = null;
  const drop = () => { tap?.el?.classList.remove('is-pressed'); tap = null; };

  document.addEventListener('touchstart', event => {
    drop();
    slide = null;
    if (!size || event.touches.length !== 1) return;
    const { clientX: x, clientY: y } = event.touches[0];
    slide = { x, y, block: null };
    // When the phone finds the button itself, its own click does the work.
    if (!inColumn(x, event.target)) return;
    const el = controlAt(x, y);
    if (el?.disabled) return;
    tap = { el, x, y };
    el?.classList.add('is-pressed');
  }, { capture: true, passive: true });

  document.addEventListener('touchmove', event => {
    if (!size) return;
    const touch = event.touches[0];
    if (tap && Math.hypot(touch.clientX - tap.x, touch.clientY - tap.y) > TAP) drop();
    if (!slide || event.touches.length !== 1 || zoomed()) return;
    if (slide.block === null) {
      const dx = Math.abs(touch.clientX - slide.x), dy = Math.abs(touch.clientY - slide.y);
      if (Math.hypot(dx, dy) <= TAP) return;
      slide.block = dx > dy && !slides(event.target);
    }
    if (slide.block && event.cancelable) event.preventDefault();
  }, { capture: true, passive: false });

  document.addEventListener('touchend', event => {
    const was = tap;
    drop();
    slide = null;
    if (!was) return;
    if (event.cancelable) event.preventDefault(); // no second click beside the column
    const { el } = was;
    if (!el) { tapBeside(was.x, was.y); return; }
    if (!el.isConnected || el.disabled) return;
    // As iOS does: a field takes focus, a button does not, and typing ends.
    if (el.matches(FIELDS)) el.focus({ preventScroll: true });
    else if (typing()) document.activeElement.blur();
    el.click();
  }, { capture: true, passive: false });
  document.addEventListener('touchcancel', () => { drop(); slide = null; }, { capture: true, passive: true });
}
