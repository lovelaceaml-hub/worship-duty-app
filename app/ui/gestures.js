/* Phone gestures, for touch and pen only (a mouse keeps plain clicks):
   - Menu swipe: a swipe right that starts in the left third of the screen
     and travels at least 70px, mostly sideways, opens the side menu (the
     header's menu button), on every screen (Anthony, 2026-12-12). It is the
     only page swipe: no swipe changes tabs or months. A strip that scrolls
     sideways and is not at its start keeps the swipe for itself. On a page
     with a back button marked data-swipe-back (a service's page), the same
     swipe goes back instead.
   - Swipe actions: a row marked data-swipe-actions="act:Label;act:Label"
     slides left to show a 72px button per action. Each button runs that
     data-act with the row's other data-* values (My Duties: "Can't make it"
     opens the change request for that duty). It snaps open or shut.
   - Pull to refresh: at the top of the page, pulling down brings the white
     sheep down with the finger (with resistance: 70 * (1 - e^(-dy / 140)))
     inside a ring that fills as it comes; full, the ring turns ink, the
     sheep pops and the phone ticks. Let go then and the ring spins while
     the app checks for news (the same check as coming back to the app),
     draws a tick, then all settles up.
   Each gesture locks to one direction after a few pixels, so vertical
   scrolling is never blocked; rows set touch-action: pan-y. Under Reduce
   Motion everything moves at once, with no spring or bounce. */
import { reducedMotion } from './transitions.js';
import { renderSoon } from '../render.js';
import { checkReminders } from '../services/notifications.js';
import { SHEEP } from '../services/alerts.js';
import { icon } from './icons.js';

const EDGE = 1 / 3;       // share of the width, from the left, where the menu swipe starts
const LOCK = 8;           // px before a gesture picks its direction
const ACTION = 72;        // px per swipe action button
const MENU_AT = 70;       // px to swipe before the side menu opens
const PULL_AT = 50;       // px of pull (after resistance) that fills the ring: about 180px of finger
const PULL_MAX = 70;      // where the resistance tops out
// A song's drag grip (presider/reorder.js) keeps every gesture for itself.
const SKIP = 'input, select, textarea, [contenteditable], dialog, [data-slot="menu"], .assistant-body, .guide-grip';
// A control marked data-no-swipe still lets a pull down through, but not
// the edge swipe or a row's actions.
const OWN_SWIPE = '[data-no-swipe]';

/* The page's back button, where a swipe right goes back. */
function backButton() {
  const button = document.querySelector('#view [data-swipe-back]');
  return button && !button.disabled && button.offsetParent !== null ? button : null;
}

/* The header's menu button, when the side menu can open (signed in). */
function menuButton() {
  const button = document.querySelector('.header [data-act="open-side-menu"]');
  return button && !button.hidden && button.getAttribute('aria-expanded') !== 'true' ? button : null;
}

/* A sideways strip under the finger that is scrolled away from its start:
   a swipe right there scrolls it back rather than opening the menu. */
function scrolledStrip(target) {
  for (let el = target; el && el !== document.body; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 1 && el.scrollLeft > 0 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true;
  }
  return false;
}

/* Whether a swipe right from x may open the menu (presider/index.js asks
   too, so its own section swipe gives way). */
export const inMenuZone = x => phone() && x <= window.innerWidth * EDGE;

const phone = () => !!window.matchMedia?.('(max-width: 640px)').matches;
const touchy = event => event.pointerType === 'touch' || event.pointerType === 'pen';

let gesture = null;
let quietUntil = 0;       // the click that ends a swipe is not a tap
let openRow = null;
let refreshing = false;
let edge = null, sheep = null;

/* ---- swipe actions ---- */

function actionsOf(row) {
  return String(row.dataset.swipeActions || '').split(';').map(item => {
    const at = item.indexOf(':');
    return at > 0 ? { act: item.slice(0, at).trim(), label: item.slice(at + 1).trim() } : null;
  }).filter(Boolean);
}

function actionBox(row) {
  let box = row.querySelector(':scope > .swipe-actions');
  if (box) return box;
  const actions = actionsOf(row);
  box = document.createElement('div');
  box.className = 'swipe-actions';
  actions.forEach(({ act, label }) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.tabIndex = -1; // keyboard and screen reader users have the row's own buttons
    Object.entries(row.dataset).forEach(([key, value]) => { if (!key.startsWith('swipe')) button.dataset[key] = value; });
    button.dataset.act = act;
    button.textContent = label;
    box.append(button);
  });
  row.style.setProperty('--swipe-w', actions.length * ACTION + 'px');
  row.append(box);
  return box;
}

const rowWidth = row => actionsOf(row).length * ACTION;

function moveRow(row, x, state) {
  row.dataset.swipeState = state;
  row.style.setProperty('--swipe-x', x + 'px');
}

function closeRow(row) {
  if (!row) return;
  if (openRow === row) openRow = null;
  if (!row.isConnected) return;
  delete row.dataset.swipeOpen;
  moveRow(row, 0, reducedMotion() ? 'drag' : 'snap');
  const clear = () => {
    if (openRow === row || gesture?.row === row) return; // swiped open again meanwhile
    row.querySelector(':scope > .swipe-actions')?.remove();
    delete row.dataset.swipeState;
    row.style.removeProperty('--swipe-x');
    row.style.removeProperty('--swipe-w');
    if (!row.getAttribute('style')) row.removeAttribute('style');
  };
  if (reducedMotion()) clear(); else setTimeout(clear, 460);
}

function openRowAt(row) {
  openRow = row;
  moveRow(row, -rowWidth(row), reducedMotion() ? 'drag' : 'snap');
  row.dataset.swipeOpen = '';
}

/* ---- edge swipe: the side menu ---- */

function edgeMark() {
  if (edge && edge.isConnected) return edge;
  edge = document.createElement('div');
  edge.className = 'edge-back';
  edge.setAttribute('aria-hidden', 'true');
  document.body.append(edge);
  return edge;
}

function showEdge(dx) {
  const mark = edgeMark();
  const shape = backButton() ? 'chevron-left' : 'menu';
  if (mark.dataset.icon !== shape) { mark.innerHTML = String(icon(shape)); mark.dataset.icon = shape; }
  const x = Math.min(dx, MENU_AT + 24);
  mark.style.setProperty('--edge-x', x + 'px');
  mark.dataset.state = dx >= MENU_AT ? 'ready' : 'pull';
}

function hideEdge() {
  if (edge) { edge.dataset.state = ''; edge.style.setProperty('--edge-x', '0px'); }
}

/* ---- pull to refresh ---- */

function sheepMark() {
  if (sheep && sheep.isConnected) return sheep;
  sheep = document.createElement('div');
  sheep.className = 'pull-sheep';
  sheep.setAttribute('role', 'status');
  sheep.innerHTML = '<span class="pull-ring" aria-hidden="true">' +
    '<svg class="pull-arc" viewBox="0 0 52 52"><circle class="pull-track" cx="26" cy="26" r="24"/><circle class="pull-fill" cx="26" cy="26" r="24" pathLength="1"/></svg>' +
    '<img alt="" width="36" height="36">' +
    '<svg class="pull-done" viewBox="0 0 52 52"><path class="pull-tick" pathLength="1" d="M18.5 26.5l5 5L34 21"/></svg></span>' +
    '<span class="pull-label" aria-hidden="true"></span><span class="sr-only"></span>';
  sheep.querySelector('img').src = SHEEP.none;
  document.body.append(sheep);
  return sheep;
}

function pullTo(distance, state) {
  const mark = sheepMark();
  if (state === 'ready' && mark.dataset.state !== 'ready' && !reducedMotion()) navigator.vibrate?.(8);
  mark.dataset.state = state;
  mark.style.setProperty('--pull', distance + 'px');
  mark.style.setProperty('--p', String(Math.min(1, distance / PULL_AT).toFixed(3)));
}

/* The finger's travel, with resistance: it tops out near 70px. */
const resist = dy => PULL_MAX * (1 - Math.exp(-Math.max(0, dy) / 140));

/* The check the app runs when it comes back into view: reminders, a fresh
   draw of the live data, and a look for a new release. */
async function resync() {
  const jobs = [new Promise(done => setTimeout(done, reducedMotion() ? 300 : 900))];
  if (navigator.serviceWorker?.getRegistration) {
    jobs.push(navigator.serviceWorker.getRegistration().then(registration => registration && registration.update()).catch(() => {}));
  }
  try { checkReminders(); } catch (error) { console.warn('Reminders check failed:', error); }
  renderSoon();
  await Promise.all(jobs);
}

async function refresh() {
  refreshing = true;
  const mark = sheepMark();
  const label = mark.querySelector('.pull-label');
  mark.querySelector('.sr-only').textContent = 'Refreshing';
  // "Little is on it!" shimmers; under Reduce Motion a still "Refreshing…".
  label.textContent = reducedMotion() ? 'Refreshing…' : 'Little is on it!';
  label.classList.toggle('shimmer', !reducedMotion());
  pullTo(PULL_AT, 'refreshing');
  try { await resync(); } finally {
    mark.querySelector('.sr-only').textContent = '';
    pullTo(PULL_AT, 'done');
    await new Promise(done => setTimeout(done, reducedMotion() ? 200 : 400));
    pullTo(0, 'settle');
    refreshing = false;
  }
}

/* ---- one gesture at a time ---- */

function start(event) {
  if (openRow && !openRow.isConnected) openRow = null;
  if (openRow && !openRow.contains(event.target)) closeRow(openRow);
  if (gesture || !event.isPrimary || !touchy(event) || !phone()) return;
  const target = event.target instanceof Element ? event.target : null;
  if (!target || target.closest(SKIP)) return;
  const inView = !!target.closest('#view');
  const own = !!target.closest(OWN_SWIPE);
  const row = inView && !own ? target.closest('[data-swipe-actions]') : null;
  gesture = {
    id: event.pointerId, x0: event.clientX, y0: event.clientY, lock: '', kind: '',
    edge: inMenuZone(event.clientX) && !own && !(row && row === openRow) && !scrolledStrip(target) && !!(backButton() || menuButton()),
    row: row && actionsOf(row).length ? row : null,
    pull: inView && !refreshing && window.scrollY <= 0,
    base: row && row === openRow ? -rowWidth(row) : 0,
    dx: 0, dy: 0
  };
}

function move(event) {
  const g = gesture;
  if (!g || event.pointerId !== g.id) return;
  g.dx = event.clientX - g.x0;
  g.dy = event.clientY - g.y0;
  if (!g.lock) {
    if (Math.max(Math.abs(g.dx), Math.abs(g.dy)) < LOCK) return;
    g.lock = Math.abs(g.dx) > Math.abs(g.dy) ? 'x' : 'y';
    g.kind = g.lock === 'x' ? (g.edge && g.dx > 0 ? 'edge' : g.row ? 'row' : '') : (g.pull && g.dy > 0 ? 'pull' : '');
    if (!g.kind) { gesture = null; return; }
    if (g.kind === 'row') actionBox(g.row);
  }
  if (g.kind === 'edge') showEdge(Math.max(0, g.dx));
  else if (g.kind === 'row') {
    const width = rowWidth(g.row);
    let x = g.base + g.dx;
    if (x > 0) x = x / 4;                              // a little give past shut
    if (x < -width) x = -width + (x + width) / 4;      // and past open
    moveRow(g.row, Math.round(x), 'drag');
  } else if (g.kind === 'pull') {
    const distance = resist(g.dy);
    pullTo(Math.round(distance), distance >= PULL_AT ? 'ready' : 'pull');
  }
}

function end(event, cancelled) {
  const g = gesture;
  if (!g || event.pointerId !== g.id) return;
  gesture = null;
  if (!g.kind) return;
  quietUntil = Date.now() + 400;
  if (g.kind === 'edge') {
    hideEdge();
    const target = backButton() || menuButton();
    // Long and mostly sideways; the click is untrusted, so not swallowed.
    if (!cancelled && g.dx >= MENU_AT && Math.abs(g.dy) < g.dx / 2 && target) target.click();
  } else if (g.kind === 'row') {
    const width = rowWidth(g.row);
    const x = g.base + g.dx;
    if (!cancelled && x < -width / 2) openRowAt(g.row); else closeRow(g.row);
  } else if (g.kind === 'pull') {
    if (!cancelled && resist(g.dy) >= PULL_AT) refresh();
    else pullTo(0, 'settle');
  }
}

export function watchGestures() {
  // A swipe's own click (the finger lifts on a button) is swallowed.
  window.addEventListener('click', event => {
    if (event.isTrusted && Date.now() < quietUntil) {
      quietUntil = 0;
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    const row = event.target instanceof Element && event.target.closest('.swipe-actions') ? event.target.closest('[data-swipe-actions]') : null;
    if (row) setTimeout(() => closeRow(row), 0);
  }, true);
  window.addEventListener('pointerdown', start, { passive: true });
  window.addEventListener('pointermove', move, { passive: true });
  window.addEventListener('pointerup', event => end(event, false), { passive: true });
  window.addEventListener('pointercancel', event => end(event, true), { passive: true });
  // Once a gesture owns the finger, the page does not scroll or pull too.
  window.addEventListener('touchmove', event => {
    const g = gesture;
    if (!g || event.touches.length !== 1) return;
    if (g.kind) { if (event.cancelable) event.preventDefault(); return; }
    if (g.lock) return;
    const touch = event.touches[0];
    const dx = touch.clientX - g.x0, dy = touch.clientY - g.y0;
    const wants = (g.pull && dy > 0 && dy > Math.abs(dx)) || (g.edge && dx > 0 && dx > Math.abs(dy));
    if (wants && event.cancelable) event.preventDefault();
  }, { passive: false });
}
