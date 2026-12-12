/* The app's one toast: a short frosted pill that rises above the tab bar
   and goes away by itself. A new toast takes the place of the one before,
   cross-fading in the same spot (styles/motion.css), rather than stacking. banners.js notice(text) uses it for confirmations;
   undo.js adds an Undo or Retry button.

     showToast(text, { action, kind, duration, onClose })
       action    { label, run }: a button; pressing it closes the toast
       kind      'info' (default), 'undo' or 'error'
       duration  ms on screen; by default long enough to read
       onClose   called once with why it closed: 'timeout', 'swipe',
                 'action', 'tap', 'replaced' or 'cleared'
     returns { close(reason), closed }

   It waits while the pointer rests on it or a finger holds it, and a swipe
   sideways or down puts it away. A plain toast also closes on a tap. */

import { toastMotion } from './motion.js';

const MAX = 1;
const live = new Set();

function region() { return document.getElementById('toasts'); }

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function showToast(text, { action = null, kind = 'info', duration = 0, onClose = null } = {}) {
  const box = region();
  const handle = { closed: true, close() {} };
  if (!box) { if (onClose) onClose('cleared'); return handle; }
  // The same plain message twice in a row shows once.
  if (!action && Array.from(live).some(item => !item.action && item.text === text)) return handle;

  const item = document.createElement('div');
  item.className = 'toast' + (kind !== 'info' ? ' is-' + kind : '') + (action ? ' has-action' : '');
  item.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  const words = document.createElement('span');
  words.className = 'toast-text';
  words.textContent = text;
  item.append(words);
  // A plain confirmation draws the Lottie check (motion.js).
  if (kind === 'info' && !action) toastMotion(item);
  let button = null;
  if (action) {
    button = document.createElement('button');
    button.type = 'button';
    button.className = 'toast-action';
    button.textContent = action.label;
    item.append(button);
  }

  const entry = { text, action, item, handle };
  let left = duration || Math.min(10000, Math.max(4000, text.length * 60));
  let started = Date.now(), timer = 0;
  const pause = () => { clearTimeout(timer); timer = 0; left -= Date.now() - started; };
  const resume = (least = 1500) => { clearTimeout(timer); started = Date.now(); timer = setTimeout(() => close('timeout'), Math.max(least, left)); };

  function close(reason = 'timeout') {
    if (handle.closed) return;
    handle.closed = true;
    clearTimeout(timer);
    live.delete(entry);
    item.classList.add('is-leaving');
    item.setAttribute('aria-hidden', 'true');
    setTimeout(() => item.remove(), reason === 'cleared' ? 0 : reduced() ? 160 : 220);
    if (onClose) onClose(reason);
  }
  handle.closed = false;
  handle.close = close;

  if (button) button.addEventListener('click', event => {
    event.stopPropagation();
    if (handle.closed) return;
    close('action');
    action.run();
  });
  item.addEventListener('mouseenter', pause);
  item.addEventListener('mouseleave', () => resume());
  item.addEventListener('click', () => { if (!action && !moved) close('tap'); });

  // Swipe away: follow the finger sideways or down; far enough (or fast) closes it.
  let start = null, moved = false;
  item.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.target.closest('.toast-action')) return;
    start = { x: event.clientX, y: event.clientY, at: Date.now(), id: event.pointerId };
    moved = false;
    pause();
  });
  item.addEventListener('pointermove', event => {
    if (!start || event.pointerId !== start.id) return;
    const dx = event.clientX - start.x, dy = Math.max(0, event.clientY - start.y);
    if (!moved && Math.hypot(dx, dy) < 6) return;
    if (!moved) { moved = true; try { item.setPointerCapture(event.pointerId); } catch (_error) { /* gone */ } }
    item.classList.add('is-dragging');
    const sideways = Math.abs(dx) >= dy;
    item.style.transform = sideways ? 'translateX(' + dx + 'px)' : 'translateY(' + dy + 'px)';
    item.style.opacity = String(Math.max(0.2, 1 - (sideways ? Math.abs(dx) / 220 : dy / 90)));
  });
  const release = event => {
    if (!start || event.pointerId !== start.id) return;
    const dx = event.clientX - start.x, dy = Math.max(0, event.clientY - start.y);
    const fast = (Math.abs(dx) + dy) / Math.max(1, Date.now() - start.at) > 0.6;
    start = null;
    item.classList.remove('is-dragging');
    if (moved && (Math.abs(dx) > 90 || dy > 36 || (fast && Math.hypot(dx, dy) > 24))) {
      item.dataset.swipe = Math.abs(dx) >= dy ? (dx < 0 ? 'left' : 'right') : 'down';
      close('swipe');
      return;
    }
    item.style.transform = '';
    item.style.opacity = '';
    resume();
  };
  item.addEventListener('pointerup', release);
  item.addEventListener('pointercancel', release);

  box.append(item);
  live.add(entry);
  // The oldest goes when there are too many.
  const all = Array.from(live);
  all.slice(0, Math.max(0, all.length - MAX)).forEach(old => old.handle.close('replaced'));
  resume(0);
  return handle;
}

/* Take every toast away now (a different member signed in). */
export function clearToasts() {
  Array.from(live).forEach(entry => entry.handle.close('cleared'));
  const box = region();
  if (box) box.textContent = '';
}
