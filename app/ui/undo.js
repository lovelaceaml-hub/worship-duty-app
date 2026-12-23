/* Undo instead of "Are you sure?". A reversible change happens at once and a
   toast says what happened, with Undo for about five seconds:

     withUndo(label, doFn, undoFn, { failed })
       doFn runs now. It may return a promise; false (or a throw) means it
       was not saved, and its own path has put the screen back. Undo waits
       for doFn, then runs undoFn through the same write path. A change that
       did not save shows an error toast with Retry, and only that: `failed`
       may be a function that gives the toast's words once the save failed.

     undoLater(label, { apply, revert, commit, failed })
       For a change that tells someone (a declined request, a note marked
       done): apply() shows it at once on this device, and commit() sends it
       when the toast goes (time, a swipe, another toast, leaving the page).
       Undo calls revert() and nothing is sent.

   Real confirmations stay only for what cannot be undone: deleting a member
   or a note, signing out of every device, imports that overwrite. */
import { showToast } from './toast.js';
import { memberSignal, onMemberChange } from '../store.js';

const UNDO_FOR = 5000;
const isFailure = value => value === false;

function retryToast(text, retry) {
  return showToast(text, { kind: 'error', duration: 8000, action: { label: 'Retry', run: retry } });
}

export function withUndo(label, doFn, undoFn, { failed = 'That was not saved.', undone = 'Undone.' } = {}) {
  const signal = memberSignal();
  const done = Promise.resolve().then(() => !signal.aborted && doFn()).then(value => !isFailure(value), () => false);
  const toast = showToast(label, {
    kind: 'undo',
    duration: UNDO_FOR,
    action: {
      label: 'Undo',
      run: async () => {
        if (!await done || signal.aborted) return;
        const back = await Promise.resolve().then(undoFn).then(value => !isFailure(value), () => false);
        if (signal.aborted) return;
        if (back) showToast(undone);
        else retryToast('The undo was not saved.', () => withUndo(label, undoFn, doFn, { failed, undone }));
      }
    }
  });
  done.then(ok => {
    if (signal.aborted || ok) return;
    toast.close('cleared');
    retryToast(typeof failed === 'function' ? failed() : failed, () => withUndo(label, doFn, undoFn, { failed, undone }));
  });
  return done;
}

/* Changes waiting for their toast to go. */
const waiting = new Set();

export function undoLater(label, { apply, revert, commit, failed = 'That was not saved.' }) {
  const signal = memberSignal();
  apply();
  const entry = { sent: false, send: null };
  entry.send = async () => {
    if (entry.sent) return;
    entry.sent = true;
    waiting.delete(entry);
    const ok = await Promise.resolve().then(() => !signal.aborted && commit()).then(value => !isFailure(value), () => false);
    if (signal.aborted || ok) return;
    revert();
    retryToast(failed, () => undoLater(label, { apply, revert, commit, failed }));
  };
  waiting.add(entry);
  showToast(label, {
    kind: 'undo',
    duration: UNDO_FOR,
    action: {
      label: 'Undo',
      run: () => {
        if (entry.sent) return;
        entry.sent = true;
        waiting.delete(entry);
        revert();
        showToast('Undone.');
      }
    },
    onClose: reason => { if (reason !== 'action') entry.send(); }
  });
}

/* Leaving the page or the member sends what is still waiting. Signing out
   and View as wait for it first (sendWaitingFor), while the member's own
   sign-in can still save it; the member change then finds nothing left. */
function sendWaiting() { return Promise.all(Array.from(waiting).map(entry => entry.send())); }

/* The same, but given at most `ms`: offline, a write waits for the
   connection, and signing out must not wait with it. */
export function sendWaitingFor(ms = 4000) {
  if (!waiting.size) return Promise.resolve();
  let timer;
  const timeout = new Promise(resolve => { timer = setTimeout(resolve, ms); });
  return Promise.race([sendWaiting(), timeout]).finally(() => clearTimeout(timer));
}
if (typeof window !== 'undefined') window.addEventListener('pagehide', sendWaiting);
onMemberChange(() => waiting.clear());
