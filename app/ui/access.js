/* Screen reader announcements the screens do not make themselves.
   A row that is saving shows "Saving…" in place (the .is-busy class) and
   is redrawn many times; one quiet live region says "Saving…" when the
   first save starts and "Saved" when the last one ends without a problem.
   A failed save already raises a banner, which is announced on its own. */

const BUSY = '#view .is-busy';
const FAILED = '#view .is-skipped';

export function watchSaving(view = document.getElementById('view')) {
  if (!view) return () => {};
  const live = document.createElement('div');
  live.className = 'sr-only';
  live.id = 'save-live-status';
  live.setAttribute('role', 'status');
  live.setAttribute('aria-live', 'polite');
  live.setAttribute('aria-atomic', 'true');
  view.after(live);
  let busy = false;
  const observer = new MutationObserver(() => {
    const now = !!document.querySelector(BUSY);
    if (now === busy) return;
    busy = now;
    if (now) live.textContent = 'Saving…';
    else live.textContent = document.querySelector(FAILED) ? '' : 'Saved';
  });
  observer.observe(view, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  return () => { observer.disconnect(); live.remove(); };
}

/* Resolve dynamic names (such as Previous month) when the pointer enters.
   A reused button always exposes its current action. */
export function watchTooltips() {
  document.addEventListener('pointerover', event => {
    if (event.pointerType !== 'mouse') return;
    const el = event.target.closest?.('button[aria-label], summary[aria-label]');
    if (!el || (el.title && !el.hasAttribute('data-auto-title'))) return;
    if (!el.textContent.trim() || el.classList.contains('icon-button')) {
      el.title = el.getAttribute('aria-label');
      el.dataset.autoTitle = '';
    }
  });
}
