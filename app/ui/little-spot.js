/* Where Little's sheep floats. By default it sits at the bottom right, just
   above the bottom bar on a phone. It can be dragged anywhere: on release it
   springs to the nearer side and keeps its height. The spot is kept on this
   device as a side and a fraction of the free height (0 at the top, 1 at the
   bottom), so turning the phone or resizing the window keeps it sensible.
   The sheep moves with transform only (the `translate` property). */

const KEY = 'wds-little-spot';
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

/* The next corner for "Move Little": bottom right, bottom left, top left,
   top right, then back. Bottom right is the default (null). */
export function nextCorner(spot) {
  const edge = spot?.edge === 'left' ? 'left' : 'right';
  const top = spot ? spot.y < 0.5 : false;
  if (!top && edge === 'right') return { edge: 'left', y: 1 };
  if (!top) return { edge: 'left', y: 0 };
  if (edge === 'left') return { edge: 'right', y: 0 };
  return null;
}

export function cornerName(spot) {
  const edge = spot?.edge === 'left' ? 'left' : 'right';
  return (spot && spot.y < 0.5 ? 'top ' : 'bottom ') + edge;
}

/* Where Little's card goes: above the sheep when it fits (or has more room
   there), otherwise below; lined up with the sheep's side, inside the view. */
export function cardPlace(sheep, card, view) {
  const gap = 8;
  const right = sheep.x + sheep.size / 2 > view.width / 2;
  const left = clamp(right ? sheep.x + sheep.size - card.width : sheep.x, view.margin, view.width - view.margin - card.width);
  const roomAbove = sheep.y - gap - view.top;
  const roomBelow = view.bottom - (sheep.y + sheep.size + gap);
  const above = card.height <= roomAbove || (card.height > roomBelow && roomAbove >= roomBelow);
  const height = Math.min(card.height, Math.max(above ? roomAbove : roomBelow, 0) || card.height);
  const top = above ? sheep.y - gap - height : sheep.y + sheep.size + gap;
  return {
    left: Math.round(left),
    top: Math.round(clamp(top, view.top, view.bottom - height)),
    maxHeight: height < card.height ? Math.floor(height) : null,
    above,
    side: right ? 'right' : 'left'
  };
}

/* ---- Stored spot ---- */

export function readSpot() {
  try {
    const spot = JSON.parse(localStorage.getItem(KEY));
    if (spot && (spot.edge === 'left' || spot.edge === 'right') && spot.y >= 0 && spot.y <= 1) return { edge: spot.edge, y: spot.y };
  } catch (_error) { /* no storage, or not ours */ }
  return null;
}

function saveSpot(spot) {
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

/* The free area for the sheep's top left corner, and the edges of the
   screen it lives in (below the header, above the bottom bar). */
export function measure(button) {
  const size = button.offsetWidth || 58;
  const safe = safeInsets();
  const width = document.documentElement.clientWidth;
  const height = window.innerHeight;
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
  if (shown(sticky)) bottom -= sticky.offsetHeight + (bottom < height - safe.bottom ? 0 : 12);

  return {
    size,
    box: { minX: safe.left + gap, maxX: width - safe.right - gap - size, minY: top + gap, maxY: bottom - gap - size },
    view: { width, top: safe.top + 8, bottom: bottom - 8, margin: Math.max(12, safe.left, safe.right) }
  };
}

/* ---- The floating, draggable sheep ---- */

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* Wires dragging, double tap and long press onto the sheep. `onTap` runs for
   a plain tap; `onMenu` opens Little's card with its place options (long
   press, right click, or the context-menu key); `onMove` runs whenever the
   sheep has moved, so the card can follow it. */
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
    const to = spotPoint(readSpot(), box);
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
      press.dragging = true;
      clearTimeout(press.timer);
      clearTimeout(snapTimer);
      button.classList.remove('is-snapping');
      button.classList.add('is-dragging');
      onMove?.('drag');
    }
    event.preventDefault();
    const { box } = measure(button);
    set(clamp(press.ox + dx, box.minX, box.maxX), clamp(press.oy + dy, box.minY, box.maxY));
  });

  function release(event) {
    if (!press || event.pointerId !== press.id) return;
    clearTimeout(press.timer);
    const was = press;
    press = null;
    if (was.long) quietUntil = performance.now() + 500;
    if (!was.dragging) return;
    quietUntil = performance.now() + 500;
    button.classList.remove('is-dragging');
    const { box } = measure(button);
    saveSpot(snapSpot(point.x, point.y, box));
    place({ animate: true });
  }
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);

  // Long press on a touch screen, a right click, or Shift+F10: the card with "Move Little".
  button.addEventListener('contextmenu', event => {
    event.preventDefault();
    if (press) { press.long = true; clearTimeout(press.timer); }
    quietUntil = performance.now() + 500;
    onMenu();
  });

  button.addEventListener('click', event => {
    if (performance.now() < quietUntil) { event.preventDefault(); return; }
    // Moved somewhere else: a second tap soon after puts it back in the corner.
    if (event.detail > 0 && readSpot()) {
      if (tapTimer) { clearTimeout(tapTimer); tapTimer = 0; moveTo(null); return; }
      tapTimer = setTimeout(() => { tapTimer = 0; onTap(); }, DOUBLE_TAP);
      return;
    }
    onTap();
  });

  let resizeFrame = 0;
  window.addEventListener('resize', () => {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(() => place());
  });

  return {
    place,
    reset: () => moveTo(null),
    nextCorner: () => { moveTo(nextCorner(readSpot())); return cornerName(readSpot()); },
    point: () => point && { ...point, size: button.offsetWidth }
  };
}
