/* Shared-element transitions. A card marked data-vt="key" morphs into the
   element with the same data-vt key on the screen it opens (a week card into
   the service's card, a department row into its page title), and the page's
   Back button morphs it back into the card.

   How: a tap on a [data-vt] element, or on a Back button, is held for one
   frame while document.startViewTransition() takes a picture of the screen,
   then the same click is sent again inside the transition, so the action and
   its synchronous render() run exactly as before (code after render() still
   sees the new screen). Only the two matching elements get a
   view-transition-name, just for the transition. Browsers without the View
   Transitions API get a plain fade of the new screen; under Reduce Motion the
   screen swaps at once. Mouse, touch and keyboard all go through here. */

const HERO = 'wds-hero';
/* Buttons that go back a level (see also isBack below). */
const BACK = '.manage-back, [data-vt-back], [data-act$="-back"], [data-act^="plan-back"]';

let lastKey = '';
let replaying = false;
let named = [];

export const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function visible(el) {
  return !!el && el.getClientRects().length > 0 && !el.closest('[hidden], [inert]');
}

/* The first element on screen with this key. */
function keyed(key) {
  if (!key) return null;
  return Array.from(document.querySelectorAll('[data-vt]')).find(el => el.dataset.vt === key && visible(el)) || null;
}

function name(el) {
  if (!el) return;
  el.style.viewTransitionName = HERO;
  named.push(el);
}

function unname() {
  named.forEach(el => { el.style.viewTransitionName = ''; if (!el.getAttribute('style')) el.removeAttribute('style'); });
  named = [];
}

function isBack(el) {
  return el.matches(BACK);
}

/* Run `update` (which changes the screen synchronously) as a transition that
   morphs the element keyed `key` from the old screen into the new one. The
   rest of the screen slides 24px the way it goes: in from the right going
   forward (dir 1), from the left going back (-1). styles/motion.css. */
function transition(key, update, dir = 1) {
  const root = document.documentElement;
  if (reducedMotion()) { update(); return null; }
  if (typeof document.startViewTransition !== 'function') {
    update();
    fadeIn();
    return null;
  }
  unname();
  name(keyed(key));
  root.dataset.vt = 'running';
  root.dataset.transition = 'push';
  root.style.setProperty('--dir', String(dir));
  let done;
  try {
    done = document.startViewTransition(() => {
      unname();
      update();
      name(keyed(key));
    });
  } catch (_error) {
    unname();
    delete root.dataset.vt;
    delete root.dataset.transition;
    root.style.removeProperty('--dir');
    update();
    return null;
  }
  done.finished.catch(() => {}).finally(() => {
    unname();
    if (root.dataset.vt === 'running') delete root.dataset.vt;
    if (root.dataset.transition === 'push') { delete root.dataset.transition; root.style.removeProperty('--dir'); }
  });
  // A refused update (an action that threw) must not stop the click.
  done.updateCallbackDone.catch(() => {});
  done.ready.catch(() => {});
  return done;
}

/* The plain cross-fade where view transitions are not supported. */
function fadeIn() {
  const view = document.getElementById('view');
  if (!view || !view.animate) return;
  document.documentElement.dataset.vt = 'fallback';
  const fade = view.animate([{ opacity: .4 }, { opacity: 1 }], { duration: 180, easing: 'cubic-bezier(.165, .84, .44, 1)' });
  fade.finished.catch(() => {}).finally(() => {
    if (document.documentElement.dataset.vt === 'fallback') delete document.documentElement.dataset.vt;
  });
}

/* Send the held click again, to the same element. */
function replay(target) {
  replaying = true;
  try {
    target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, view: window }));
  } finally {
    replaying = false;
  }
}

export function watchTransitions() {
  window.addEventListener('click', event => {
    if (replaying || event.defaultPrevented || !(event.target instanceof Element)) return;
    const el = event.target.closest('[data-act]');
    if (!el || el.tagName === 'FORM' || el.disabled || el.type === 'submit') return;
    const source = el.closest('[data-vt]:not([data-vt=""])');
    const back = !source && isBack(el);
    if (!source && !back) return;
    const key = source ? source.dataset.vt : lastKey;
    if (source) lastKey = key;
    if (reducedMotion()) return; // an instant swap: the click goes on as usual
    const target = event.target;
    event.stopImmediatePropagation();
    transition(key, () => replay(target), back ? -1 : 1);
  }, true);
}
