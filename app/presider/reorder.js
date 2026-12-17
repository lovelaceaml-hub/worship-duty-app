/* Drag to reorder the preparation songs on Home's Pick step (Anthony,
   2026-12-12: no up and down arrows, just drag). Each song has a grip
   (.guide-grip) at its left; pressing it and moving lifts the row, the rows
   it passes slide out of the way, and letting go puts the song there.
   The grip takes touch-action: none, so the page does not scroll while a
   finger drags it; the rest of the row scrolls as usual. With the keyboard,
   the up and down arrow keys on a grip move that song one place.
   Under Reduce Motion the rows move without sliding.

   `place(list, from, to)` saves the move: from and to are the song's index
   in the list's songs (Glory and Thanks sit in that array too, so a drop
   lands at the index of the prep song it took the place of). */
import { reducedMotion } from '../ui/transitions.js';

const GRIP = '.guide-grip';
const START = 4; // px before a press becomes a drag

let drag = null;
let dropped = null;

// A touch or click without a drag offers every destination, including
// rows outside the viewport. The same move function handles all inputs.
function pickPosition(event, place) {
  const grip = event.target.closest(GRIP);
  const row = grip?.closest('li[data-index]');
  if (!row || (event.detail && grip === dropped)) return;
  const rows = rowsOf(row.parentElement);
  const sheet = document.createElement('dialog');
  sheet.className = 'song-position';
  sheet.setAttribute('aria-label', 'Move song');
  const label = document.createElement('label');
  label.textContent = 'Move ' + row.querySelector('.guide-song').textContent + ' to';
  const select = document.createElement('select');
  rows.forEach((item, i) => select.add(new Option('Position ' + (i + 1), item.dataset.index, false, item === row)));
  label.append(select);
  const actions = document.createElement('div');
  actions.className = 'action-pair';
  for (const [name, style] of [['Move', 'primary'], ['Cancel', 'ghost']]) {
    const button = document.createElement('button');
    button.textContent = name;
    button.className = style;
    button.onclick = () => sheet.close(name);
    actions.append(button);
  }
  sheet.append(label, actions);
  sheet.onclose = () => {
    sheet.remove();
    if (sheet.returnValue === 'Move' && select.value !== row.dataset.index) {
      place(grip.dataset.list, Number(row.dataset.index), Number(select.value));
      document.querySelectorAll(`${GRIP}[data-list="${CSS.escape(grip.dataset.list)}"]`)[select.selectedIndex]?.focus();
    } else grip.focus();
  };
  document.body.append(sheet);
  sheet.showModal();
}

function rowsOf(list) {
  return Array.from(list.children).filter(item => item.matches('li[data-index]'));
}

/* Where the lifted row would land: the count of other rows it is below.
   A row under it is passed once the lifted middle reaches that row's middle,
   and a row above once the middle comes back up past it, so the top and the
   bottom place are both reachable within the drag's limits. */
function landing(d) {
  const middle = d.top + d.dy + d.height / 2;
  let at = 0;
  d.rects.forEach((rect, index) => {
    const mid = rect.top + rect.height / 2;
    if (index < d.from ? mid < middle : index > d.from && mid <= middle) at += 1;
  });
  return at;
}

function shift(d) {
  const at = landing(d);
  d.rows.forEach((row, index) => {
    if (index === d.from) return;
    let by = 0;
    if (d.from < at && index > d.from && index <= at) by = -d.height - d.gap;
    if (d.from > at && index < d.from && index >= at) by = d.height + d.gap;
    row.style.transform = by ? `translateY(${by}px)` : '';
  });
  d.at = at;
}

function finish(commit) {
  const d = drag;
  drag = null;
  if (!d) return;
  d.list.classList.remove('is-reordering');
  d.row.classList.remove('is-lifted');
  d.rows.forEach(row => { row.style.transform = ''; });
  dropped = d.moved ? d.grip : null;
  if (commit && d.moved && d.at !== d.from) {
    d.place(d.listId, Number(d.rows[d.from].dataset.index), Number(d.rows[d.at].dataset.index));
  }
}

function down(event, place) {
  const grip = event.target instanceof Element ? event.target.closest(GRIP) : null;
  // A drag whose grip a redraw replaced is over.
  if (drag && !drag.grip.isConnected) finish(false);
  if (!grip || drag || (event.pointerType === 'mouse' && event.button !== 0)) return;
  const row = grip.closest('li[data-index]');
  const list = row && row.parentElement;
  if (!list) return;
  const rows = rowsOf(list);
  const rects = rows.map(item => item.getBoundingClientRect());
  const from = rows.indexOf(row);
  const gap = rects.length > 1 ? Math.max(0, rects[1].top - rects[0].bottom) : 0;
  drag = {
    id: event.pointerId, y0: event.clientY, dy: 0, moved: false, place, grip, list, row, rows, rects, from, at: from, gap,
    top: rects[from].top, height: rects[from].height, listId: grip.dataset.list
  };
  try { grip.setPointerCapture(event.pointerId); } catch { /* the pointer may already be gone */ }
  event.preventDefault();
}

function move(event) {
  const d = drag;
  if (!d || event.pointerId !== d.id) return;
  if (!d.grip.isConnected) { finish(false); return; }
  d.dy = event.clientY - d.y0;
  if (!d.moved) {
    if (Math.abs(d.dy) < START) return;
    d.moved = true;
    d.list.classList.add('is-reordering');
    d.list.classList.toggle('is-still', reducedMotion());
    d.row.classList.add('is-lifted');
  }
  // Keep the row inside its list.
  const first = d.rects[0].top, last = d.rects[d.rects.length - 1].bottom;
  d.dy = Math.max(first - d.top, Math.min(last - d.top - d.height, d.dy));
  d.row.style.transform = `translateY(${d.dy}px)`;
  shift(d);
  event.preventDefault();
}

function key(event, place) {
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
  const grip = event.target instanceof Element ? event.target.closest(GRIP) : null;
  const row = grip && grip.closest('li[data-index]');
  if (!row) return;
  const rows = rowsOf(row.parentElement);
  const from = rows.indexOf(row);
  const to = from + (event.key === 'ArrowUp' ? -1 : 1);
  event.preventDefault();
  if (to < 0 || to >= rows.length) return;
  const listId = grip.dataset.list;
  place(listId, Number(row.dataset.index), Number(rows[to].dataset.index));
  // place() redraws synchronously. Move focus before the next keydown,
  // even when several key presses arrive within one animation frame.
  const again = document.querySelectorAll(`${GRIP}[data-list="${CSS.escape(listId)}"]`)[to];
  again?.focus();
}

let ending = false;

/* Starts on the planner's root element. The move and the letting go are
   heard on the document, so a drag ends even when the finger lifts outside
   the planner or a live update redraws the list under it; a drop only
   counts while the grip it started on is still on the page. */
export function wireReorder(element, place) {
  element.addEventListener('click', event => pickPosition(event, place));
  element.addEventListener('pointerdown', event => down(event, place));
  element.addEventListener('keydown', event => key(event, place));
  if (ending) return;
  ending = true;
  document.addEventListener('pointermove', move, true);
  const end = commit => event => { if (drag && event.pointerId === drag.id) finish(commit && drag.grip.isConnected); };
  document.addEventListener('pointerup', end(true), true);
  document.addEventListener('pointercancel', end(false), true);
  document.addEventListener('lostpointercapture', end(true), true);
}
