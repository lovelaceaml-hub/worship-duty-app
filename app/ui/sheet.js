/* A bottom sheet: a modal <dialog> that slides up over a scrim and slides
   back down when it closes. It lives outside #view, so a redraw of the
   screen never replays its entrance; the screen that owns it calls
   syncSheet() after each draw with the markup it should show, or '' to
   close it. Escape and a tap on the scrim call `dismiss`, which should drop
   the state the sheet was drawn from and redraw.
     syncSheet(markup, { label, dismiss, focus, returnFocus })
       label        the id of the sheet's heading (aria-labelledby)
       focus        a selector inside the sheet to focus when it opens
       returnFocus  a function giving the element to focus once it closes
   Styles: styles/board-duties.css (.sheet). */
import { replaceMarkup } from './replace.js';
import { enterSheet } from './motion.js';

const CLOSE_MS = 450;
let dialog = null, panel = null, options = {}, closing = 0;

function create() {
  dialog = document.createElement('dialog');
  dialog.className = 'sheet';
  panel = document.createElement('div');
  panel.className = 'sheet-panel';
  dialog.appendChild(panel);
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    if (options.dismiss) options.dismiss();
  });
  // A tap on the scrim lands on the dialog itself, outside its panel.
  dialog.addEventListener('click', event => {
    if (event.target === dialog && options.dismiss) options.dismiss();
  });
  // The panel's own slide down, not an animation inside it.
  panel.addEventListener('animationend', event => {
    if (event.target === panel && closing) finishClose();
  });
  document.body.appendChild(dialog);
}

function finishClose() {
  clearTimeout(closing);
  closing = 0;
  dialog.classList.remove('is-closing');
  if (dialog.open) dialog.close();
  panel.textContent = '';
  const back = options.returnFocus ? options.returnFocus() : null;
  if (back && back.isConnected) back.focus({ preventScroll: true });
}

function hideSheet() {
  if (!dialog || !dialog.open || closing) return;
  dialog.classList.add('is-closing');
  closing = setTimeout(finishClose, CLOSE_MS);
}

export function syncSheet(markup, next = {}) {
  if (!markup) { hideSheet(); return; }
  if (!dialog) create();
  options = next;
  if (closing) { clearTimeout(closing); closing = 0; dialog.classList.remove('is-closing'); }
  const opening = !dialog.open;
  if (next.label) dialog.setAttribute('aria-labelledby', next.label);
  replaceMarkup(panel, String(markup), { keep: !opening });
  if (!opening) return;
  dialog.showModal();
  enterSheet(dialog);
  const first = next.focus && panel.querySelector(next.focus);
  if (first) first.focus({ preventScroll: true });
}
