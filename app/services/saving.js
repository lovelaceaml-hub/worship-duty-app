/* The small save marker beside the header's sync status. Every write goes
   through saving(): firebase.js wraps direct Firestore writes and the Cloud
   Functions that change something. The screen has already changed (each
   write path updates the store first), so the marker only says where the
   change is:

     Saving…                              a write is on its way
     Saved ✓                              all of them arrived (fades)
     Offline, will save when connected    the phone is offline: writes wait
                                          for the connection, then go
     Not saved                            one failed; its own path rolled the
                                          screen back and said why (fades)

   While offline, nothing is sent: a write waits for the browser's 'online'
   event, the same signal the header's Offline status follows. */

const SHOWN_SAVED = 1600;
const SHOWN_FAILED = 3200;
let active = 0, waiting = 0, failedAt = 0, fade = 0;
let state = 'idle';

const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

function untilOnline() {
  return new Promise(resolve => {
    if (!offline()) { resolve(); return; }
    window.addEventListener('online', function back() { window.removeEventListener('online', back); resolve(); });
  });
}

/* Run one write (`start` returns its promise) and show its progress. */
export async function saving(start) {
  if (offline()) {
    waiting += 1;
    paint();
    await untilOnline();
    waiting -= 1;
  }
  active += 1;
  failedAt = 0;
  paint();
  try {
    const result = await start();
    active -= 1;
    paint();
    return result;
  } catch (error) {
    active -= 1;
    failedAt = Date.now();
    paint();
    throw error;
  }
}

function next() {
  if (waiting) return 'offline';
  if (active) return offline() ? 'offline' : 'saving';
  if (failedAt) return 'failed';
  return state === 'idle' ? 'idle' : 'saved';
}

const WORDS = {
  saving: 'Saving…',
  saved: 'Saved ✓',
  offline: 'Offline, will save when connected',
  failed: 'Not saved'
};

/* Beside the header's sync status when the header shows; where it does not
   (a phone's Manage pages have their own top bar), docked in that bar's
   right end, so it never floats over a card. Only with neither does it sit
   in the toast stack. */
function marker() {
  if (typeof document === 'undefined' || !document.body) return null;
  let el = document.querySelector('.save-marker');
  if (!el) {
    el = document.createElement('span');
    el.className = 'save-marker';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.hidden = true;
    el.innerHTML = '<span class="save-marker-spin" aria-hidden="true"></span><span class="save-marker-text"></span>';
  }
  const sync = document.querySelector('.header [data-slot="sync"]');
  const title = sync && sync.parentElement;
  const inHeader = !!title && title.getBoundingClientRect().width > 0;
  const bar = !inHeader && document.querySelector('#view .manage-bar-action');
  const toasts = document.getElementById('toasts');
  if (inHeader) { if (el.previousElementSibling !== sync) sync.after(el); }
  else if (bar) { if (el.parentElement !== bar) bar.prepend(el); }
  else if (toasts && el.parentElement !== toasts) toasts.prepend(el);
  el.classList.toggle('is-docked', !inHeader && !!bar);
  el.classList.toggle('is-floating', !inHeader && !bar);
  return el;
}

function paint() {
  const now = next();
  clearTimeout(fade);
  const el = marker();
  state = now;
  if (!el) return;
  if (now === 'idle') { el.hidden = true; return; }
  el.hidden = false;
  el.dataset.state = now;
  el.classList.remove('is-fading');
  const text = el.querySelector('.save-marker-text');
  if (text.textContent !== WORDS[now]) text.textContent = WORDS[now];
  document.documentElement.dataset.saving = now;
  if (now === 'saved' || now === 'failed') {
    fade = setTimeout(() => {
      el.classList.add('is-fading');
      fade = setTimeout(() => {
        if (now === 'failed') failedAt = 0;
        state = 'idle';
        el.hidden = true;
        delete document.documentElement.dataset.saving;
      }, 400);
    }, now === 'saved' ? SHOWN_SAVED : SHOWN_FAILED);
  }
}

/* After each screen paint (render.js): a redraw can replace the bar the
   marker sat in, so it is put back while it shows. */
export function syncSaving() {
  if (state !== 'idle' && !document.querySelector('.save-marker:not([hidden])')) paint();
  else if (state !== 'idle') marker();
}

if (typeof window !== 'undefined') {
  // Going offline or back changes what a write in flight is waiting for.
  window.addEventListener('offline', () => { if (active || waiting) paint(); });
  window.addEventListener('online', () => { if (active || waiting) paint(); });
}
