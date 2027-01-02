/* Little floats outside navigation by default. Its position and placement
   are stored on this device. Drag to the navigation bar to dock it, or use
   Settings to choose a placement. */
import { sideStrip } from './side-strip.js';
import { pageSize } from './full-width.js';

const KEY = 'wds-little-spot';
const MODE = 'wds-little-placement';

let memoryMode = null;
let memorySpot;

export function littlePlacement() {
  if (memoryMode !== null) return memoryMode;
  try {
    const mode = localStorage.getItem(MODE);
    return ['floating', 'bar', 'hidden'].includes(mode) ? mode : 'floating';
  } catch { return 'floating'; }
}

export function setLittlePlacement(mode) {
  if (!['floating', 'bar', 'hidden'].includes(mode)) return;
  memoryMode = mode;
  memorySpot = null;
  try {
    localStorage.setItem(MODE, mode);
    localStorage.removeItem(KEY);
  } catch { /* Storage may be unavailable. */ }
  window.dispatchEvent(new Event('little-placement'));
}

const LIFT = 6;          // px of movement before a press becomes a drag
const LONG_PRESS = 550;  // ms
const DOUBLE_TAP = 280;  // ms

const clamp = (value, low, high) => Math.min(Math.max(value, low), Math.max(low, high));

/* ---- Pure geometry (unit tested) ---- */

/* The sheep's top left corner for a stored spot (null is the default corner). */
export function spotPoint(spot, box) {
  const edge = spot?.edge === 'left' ? 'left' : 'right';
  const y = spot ? box.minY + spot.y * (box.maxY - box.minY) : box.maxY;
  return { x: edge === 'left' ? box.minX : box.maxX, y: clamp(y, box.minY, box.maxY) };
}

/* The spot for a sheep let go at x, y: the nearer side, the same height. */
export function snapSpot(x, y, box) {
  const edge = x - box.minX < box.maxX - x ? 'left' : 'right';
  const range = box.maxY - box.minY;
  return { edge, y: range > 0 ? Math.round(clamp((y - box.minY) / range, 0, 1) * 1000) / 1000 : 1 };
}

/* ---- Stored spot ---- */

function readSpot() {
  if (memorySpot !== undefined) return memorySpot;
  try {
    const spot = JSON.parse(localStorage.getItem(KEY));
    if (spot && (spot.edge === 'left' || spot.edge === 'right') && spot.y >= 0 && spot.y <= 1) return { edge: spot.edge, y: spot.y };
  } catch (_error) { /* no storage, or not ours */ }
  return null;
}

function saveSpot(spot) {
  memorySpot = spot;
  try {
    if (spot && !(spot.edge === 'right' && spot.y >= 1)) localStorage.setItem(KEY, JSON.stringify(spot));
    else localStorage.removeItem(KEY);
  } catch (_error) { /* private mode: the spot lasts for this visit only */ }
}

/* ---- Measuring the page ---- */

let probe = null;
function safeInsets() {
  if (!probe) {
    probe = document.createElement('div');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;'
      + 'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
    document.body.appendChild(probe);
  }
  const style = getComputedStyle(probe);
  return { top: parseFloat(style.paddingTop) || 0, right: parseFloat(style.paddingRight) || 0, bottom: parseFloat(style.paddingBottom) || 0, left: parseFloat(style.paddingLeft) || 0 };
}

const shown = el => !!el && el.offsetHeight > 0 && getComputedStyle(el).display !== 'none';

/* The free area for the sheep's top left corner: below the header, above
   the bottom bar. */
function measure(button) {
  const size = button.offsetWidth || 58;
  const safe = safeInsets();
  const width = document.documentElement.clientWidth;
  const { height } = pageSize();
  const gap = width <= 640 ? 12 : 24;

  const header = document.querySelector('.app > .header');
  let headerBottom = 0;
  if (shown(header)) {
    const rect = header.getBoundingClientRect();
    const fixed = /sticky|fixed/.test(getComputedStyle(header).position);
    headerBottom = rect.bottom + (fixed ? 0 : window.scrollY);
  }
  const top = Math.max(safe.top, headerBottom);

  let bottom = height - safe.bottom;
  const tabs = document.querySelector('nav.tabs');
  if (shown(tabs) && getComputedStyle(tabs).position === 'fixed') {
    const rect = tabs.getBoundingClientRect();
    if (rect.top > height / 2) bottom = Math.min(bottom, rect.top);
  }
  const sticky = document.querySelector('#view .sticky-actions');
  // The sticky bar ends before the department links. Reserve space for
  // it only while it actually crosses the floating button's resting area.
  if (shown(sticky)) {
    const rect = sticky.getBoundingClientRect();
    if (rect.bottom > bottom - gap - size && rect.top < bottom) bottom = rect.top;
  }

  return {
    size,
    box: { minX: safe.left + gap, maxX: width - safe.right - gap - size, minY: top + gap, maxY: bottom - gap - size }
  };
}

/* ---- The floating, draggable sheep ---- */

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* Wires dragging, double tap and long press onto the sheep. `onTap` runs for
   a plain tap; `onMenu` for a long press, right click or the context-menu
   key; `onMove` (optional) runs whenever the sheep has moved. */
export function floatSheep(button, { onTap, onMenu, onMove }) {
  let point = null, press = null, quietUntil = 0, tapTimer = 0, snapTimer = 0;

  const set = (x, y) => {
    point = { x, y };
    button.style.translate = `${Math.round(x)}px ${Math.round(y)}px`;
  };

  function place({ animate = false } = {}) {
    if (button.hidden || press?.dragging || !button.isConnected) return;
    if (!button.offsetWidth) return;
    const { box } = measure(button);
    // A saved floating position follows the nearest edge and relative height.
    const spot = readSpot();
    const tabs = document.querySelector('nav.tabs');
    const docked = littlePlacement() === 'bar' && shown(tabs) && getComputedStyle(tabs).position === 'fixed';
    const to = spotPoint(spot, box);
    const strip = sideStrip();
    if (strip) {
      // A closed iPhone Duo: under the tabs in the side column, always. The
      // member's own spot is kept for when the phone is open.
      to.x = document.documentElement.clientWidth - strip / 2 + 18 - button.offsetWidth;
      to.y = pageSize().height - 32 - button.offsetHeight;
    } else if (docked) {
      const slot = tabs.getBoundingClientRect();
      const safe = safeInsets();
      to.x = slot.right - safe.right - button.offsetWidth - 8;
      to.y = slot.top + (slot.height - safe.bottom - button.offsetHeight) / 2;
    } else if (littlePlacement() === 'bar' && !spot && shown(tabs) && getComputedStyle(tabs).position === 'sticky') {
      // Only use the header slot when the actual tab and tool boxes fit.
      const tools = document.querySelector('.header-tools')?.getBoundingClientRect();
      const nav = tabs.getBoundingClientRect();
      const x = tools && tools.left - button.offsetWidth - 12;
      if (x && x > nav.right + 8 && tools.height && tools.top >= 0) {
        to.x = x;
        to.y = Math.max(0, tools.top + (tools.height - button.offsetHeight) / 2);
      }
    }
    button.classList.toggle('is-docked', docked || strip > 0);
    if (point && Math.abs(point.x - to.x) < 0.5 && Math.abs(point.y - to.y) < 0.5 && button.classList.contains('is-floating')) return;
    if (animate && point && !calm()) {
      button.classList.add('is-snapping');
      clearTimeout(snapTimer);
      snapTimer = setTimeout(() => button.classList.remove('is-snapping'), 700);
    }
    set(to.x, to.y);
    button.classList.add('is-floating');
    onMove?.();
  }

  function moveTo(spot) {
    saveSpot(spot);
    place({ animate: true });
  }

  button.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (!point) place();
    press = { id: event.pointerId, sx: event.clientX, sy: event.clientY, ox: point?.x ?? 0, oy: point?.y ?? 0, dragging: false, long: false };
    // A quick mouse can leave the sheep before the drag starts: keep its moves.
    try { button.setPointerCapture(event.pointerId); } catch (_error) { /* pointer already gone */ }
    press.timer = setTimeout(() => {
      if (!press || press.dragging) return;
      press.long = true;
      onMenu();
    }, LONG_PRESS);
  });

  button.addEventListener('pointermove', event => {
    if (!press || event.pointerId !== press.id) return;
    const dx = event.clientX - press.sx, dy = event.clientY - press.sy;
    if (!press.dragging) {
      if (press.long || Math.hypot(dx, dy) < LIFT) return;
      // In the side column Little stays put: a slide there is no tap.
      if (sideStrip()) { press.long = true; clearTimeout(press.timer); return; }
      press.dragging = true;
      clearTimeout(press.timer);
      clearTimeout(snapTimer);
      button.classList.remove('is-snapping');
      button.classList.add('is-dragging');
      onMove?.('drag');
    }
    event.preventDefault();
    const { box } = measure(button);
    set(clamp(press.ox + dx, box.minX, box.maxX), clamp(press.oy + dy, box.minY, window.innerHeight - button.offsetHeight));
  });

  function release(event) {
    if (!press || event.pointerId !== press.id) return;
    clearTimeout(press.timer);
    const was = press;
    press = null;
    if (was.long) quietUntil = performance.now() + 500;
    if (!was.dragging) return;
    if (event.type === 'pointercancel') {
      button.classList.remove('is-dragging');
      place();
      return;
    }
    const released = { ...point };
    quietUntil = performance.now() + 500;
    button.classList.remove('is-dragging');
    const { box } = measure(button);
    const tabs = document.querySelector('nav.tabs');
    const rect = shown(tabs) ? tabs.getBoundingClientRect() : null;
    const inBar = rect && getComputedStyle(tabs).position === 'fixed' &&
      event.clientY >= rect.top;
    if (inBar) setLittlePlacement('bar');
    else {
      setLittlePlacement('floating');
      saveSpot(snapSpot(released.x, released.y, box));
    }
    place({ animate: true });
  }
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);

  // Long press on a touch screen, a right click, or Shift+F10.
  button.addEventListener('contextmenu', event => {
    event.preventDefault();
    if (press) { press.long = true; clearTimeout(press.timer); }
    quietUntil = performance.now() + 500;
    onMenu();
  });

  button.addEventListener('click', event => {
    if (performance.now() < quietUntil) { event.preventDefault(); return; }
    // Moved somewhere else: a second tap soon after puts it back in the corner.
    if (event.detail > 0 && readSpot() && !sideStrip()) {
      if (tapTimer) { clearTimeout(tapTimer); tapTimer = 0; moveTo(null); return; }
      tapTimer = setTimeout(() => { tapTimer = 0; onTap(); }, DOUBLE_TAP);
      return;
    }
    onTap();
  });

  // Keep keyboard focus unobstructed even when a custom resting spot
  // overlaps the control. Do not change the user's saved placement.
  document.addEventListener('focusin', event => {
    if (button.hidden || press || !event.target.closest('#view')) return;
    const target = event.target;
    requestAnimationFrame(() => {
      if (document.activeElement !== target || button.hidden || button.classList.contains('is-docked')) return;
      const a = target.getBoundingClientRect(), b = button.getBoundingClientRect();
      if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) {
        target.scrollIntoView({ block: 'center', behavior: 'instant' });
      }
    });
  });

  let placementFrame = 0;
  function requestPlacement() {
    if (placementFrame) return;
    placementFrame = requestAnimationFrame(() => {
      placementFrame = 0;
      place();
    });
  }
  window.addEventListener('resize', requestPlacement);
  window.addEventListener('side-strip', requestPlacement);
  // The tabs can appear or change height after Little was placed (signing in,
  // the keyboard closing): without this it stayed on top of the last tab.
  const bar = document.querySelector('nav.tabs');
  if (bar && typeof ResizeObserver === 'function') new ResizeObserver(requestPlacement).observe(bar);
  window.addEventListener('scroll', () => {
    if (!button.hidden && !press && !button.classList.contains('is-docked') &&
        document.querySelector('#view .sticky-actions')) requestPlacement();
  }, { passive: true });

  return {
    place
  };
}
