/* Phone gestures, for touch and pen only (a mouse keeps plain clicks):
   - Edge swipe back: a swipe right that starts in the left 20px presses the
     screen's Back button, when it has one (ui/transitions.js finds it, and
     morphs the card back).
   - Swipe actions: a row marked data-swipe-actions="act:Label;act:Label"
     slides left to show a 72px button per action. Each button runs that
     data-act with the row's other data-* values (My Duties: "Can't make it"
     opens the change request for that duty). It snaps open or shut.
   - Pull to refresh: at the top of the page, pulling down brings the white
     sheep down with the finger; let go past the mark and it bounces while the
     app checks for news (the same check as coming back to the app), then
     settles.
   Each gesture locks to one direction after a few pixels, so vertical
   scrolling is never blocked; rows set touch-action: pan-y. Under Reduce
   Motion everything moves at once, with no spring or bounce. */
import { reducedMotion, backButton } from './transitions.js';
import { renderSoon } from '../render.js';
import { checkReminders } from '../services/notifications.js';
import { SHEEP } from '../services/alerts.js';
import { icon } from './icons.js';

const EDGE = 20;          // px from the left edge where a back swipe starts
const LOCK = 8;           // px before a gesture picks its direction
const ACTION = 72;        // px per swipe action button
const BACK_AT = 64;       // px to swipe before Back is pressed
const PULL_AT = 70;       // px the sheep comes down before a release refreshes
const PULL_MAX = 110;
const SKIP = 'input, select, textarea, [contenteditable], dialog, [data-slot="menu"], .assistant-body, #song-root';
// A control with its own sideways swipe (the month changer) still lets a
// pull down through, but not the edge swipe or a row's actions.
const OWN_SWIPE = '[data-no-swipe]';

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

/* ---- edge back ---- */

function edgeMark() {
  if (edge && edge.isConnected) return edge;
  edge = document.createElement('div');
  edge.className = 'edge-back';
  edge.setAttribute('aria-hidden', 'true');
  edge.innerHTML = String(icon('chevron-left'));
  document.body.append(edge);
  return edge;
}

function showEdge(dx) {
  const mark = edgeMark();
  const x = Math.min(dx, BACK_AT + 24);
  mark.style.setProperty('--edge-x', x + 'px');
  mark.dataset.state = dx >= BACK_AT ? 'ready' : 'pull';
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
  sheep.innerHTML = '<img alt="" width="44" height="44"><span class="sr-only"></span>';
  sheep.querySelector('img').src = SHEEP.none;
  document.body.append(sheep);
  return sheep;
}

function pullTo(distance, state) {
  const mark = sheepMark();
  mark.dataset.state = state;
  mark.style.setProperty('--pull', distance + 'px');
  mark.style.setProperty('--spin', (state === 'refreshing' ? 0 : Math.round(distance * 1.6)) + 'deg');
}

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
  mark.querySelector('.sr-only').textContent = 'Refreshing';
  pullTo(PULL_AT, 'refreshing');
  try { await resync(); } finally {
    mark.querySelector('.sr-only').textContent = '';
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
    edge: event.clientX <= EDGE && !own && !!backButton(),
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
    const distance = Math.max(0, Math.min(PULL_MAX, g.dy * 0.55));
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
    const back = backButton();
    if (!cancelled && g.dx >= BACK_AT && back) back.click(); // untrusted, so not swallowed
  } else if (g.kind === 'row') {
    const width = rowWidth(g.row);
    const x = g.base + g.dx;
    if (!cancelled && x < -width / 2) openRowAt(g.row); else closeRow(g.row);
  } else if (g.kind === 'pull') {
    if (!cancelled && g.dy * 0.55 >= PULL_AT) refresh();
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
  // The tab swipe (ui/tabs.js) leaves edge swipes and swipe rows alone.
  window.addEventListener('touchstart', event => {
    if (!phone() || event.touches.length !== 1) return;
    const touch = event.touches[0];
    const target = event.target instanceof Element ? event.target : null;
    if ((touch.clientX <= EDGE && backButton()) || target?.closest('#view [data-swipe-actions]')) event.stopPropagation();
  }, { capture: true, passive: true });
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
