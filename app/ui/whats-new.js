/* What's new: the bell in the header's right slot on Settings (painted by
   ui/header.js) and the popover it opens.
   The bell carries a blue dot that pings until the member has opened the
   popover once for the current list; that is kept on the device under
   wds-whats-new-seen. The popover is a non-modal dialog: opening it moves
   focus inside, Escape or a tap outside closes it and focus returns to the
   bell. Each item has one "Try it" button that takes the member there. */
import { html, raw } from '../html.js';
import { defineActions } from '../actions.js';
import { readText, writeText } from '../store.js';
import { render as redraw, goTo } from '../render.js';
import { openPlanAssistant, planAssistantAvailable } from '../screens/manage/plan-assistant.js';

/* Change this when the list changes, so the dot shows again. */
const WHATS_NEW_VERSION = '2026-12';
const SEEN_KEY = 'wds-whats-new-seen';

const ICONS = {
  chat: 'M5 5h14v10H9l-4 4z',
  swap: 'M19 8.5A7.5 7.5 0 0 0 5.6 6.8M5 3.5v3.8h3.8M5 15.5a7.5 7.5 0 0 0 13.4 1.7M19 20.5v-3.8h-3.8',
  moon: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z'
};

const ITEMS = [
  { id: 'assistant', icon: 'chat', title: 'Ask Little anything', action: 'Try it',
    detail: 'The round sheep button answers questions, sends change requests and takes feedback.' },
  { id: 'request', icon: 'swap', title: 'Request a change in one tap', action: 'Show me',
    detail: 'Open any of your duties and choose Request a change. Your leader sees it in Manage.' },
  { id: 'dark', icon: 'moon', title: 'Dark mode follows your phone', action: 'Got it',
    detail: 'The app turns dark when your phone does, and light again in the morning.' }
];

let open = false;
let focusAfter = '';

const unread = () => readText(SEEN_KEY) !== WHATS_NEW_VERSION;

const icon = path => raw(`<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`);

export function bell() {
  const dot = unread();
  return html`<div class="whats-new-anchor">
    <button type="button" class="whats-new-bell" data-act="whats-new-toggle" aria-haspopup="dialog" aria-expanded="${open ? 'true' : 'false'}" aria-controls="whats-new"
      aria-label="${dot ? "What's new, unread" : "What's new"}">
      ${raw('<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 16v-5a5.5 5.5 0 0 1 11 0v5l1.5 2h-14zM10 20.5h4"/></svg>')}
      ${dot ? html`<span class="whats-new-dot" aria-hidden="true"><span class="whats-new-ping"></span></span>` : ''}
    </button>
    ${open ? popover() : ''}
  </div>`;
}

function popover() {
  return html`<section class="whats-new" id="whats-new" role="dialog" aria-labelledby="whats-new-title" tabindex="-1">
    <h3 class="sr-only" id="whats-new-title">What's new</h3>
    ${ITEMS.map((item, index) => html`<div class="whats-new-item" style="--i:${index}">
      <span class="icon-tile" aria-hidden="true">${icon(ICONS[item.icon])}</span>
      <span class="whats-new-copy">
        <strong>${item.title}</strong>
        <span>${item.detail}</span>
        <button type="button" class="try-pill" data-act="whats-new-try" data-item="${item.id}">${item.action} <span aria-hidden="true">→</span></button>
      </span>
    </div>`)}
  </section>`;
}

function setOpen(next, { restore = true } = {}) {
  if (open === next) return;
  open = next;
  if (open) {
    writeText(SEEN_KEY, WHATS_NEW_VERSION);
    focusAfter = '#whats-new';
  } else if (restore) focusAfter = '.whats-new-bell';
  redraw();
}

/* Called after Settings is drawn: moves focus where it should go. The bell
   lives in the header, outside the view. */
export function mountedWhatsNew() {
  if (!focusAfter) return;
  const target = document.querySelector(focusAfter);
  focusAfter = '';
  if (target) target.focus({ preventScroll: true });
}

/* Leaving Settings closes it, so it is shut the next time. */
export function closeWhatsNew() { open = false; focusAfter = ''; }

document.addEventListener('keydown', event => {
  if (!open || event.key !== 'Escape') return;
  if (!document.getElementById('whats-new')) { open = false; return; }
  event.preventDefault();
  setOpen(false);
});
document.addEventListener('click', event => {
  if (!open) return;
  if (!document.getElementById('whats-new')) { open = false; return; }
  if (event.target.closest('.whats-new-anchor')) return;
  setOpen(false, { restore: false });
});
document.addEventListener('focusin', event => {
  if (!open || !document.getElementById('whats-new')) return;
  if (event.target.closest && event.target.closest('.whats-new-anchor')) return;
  setOpen(false, { restore: false });
});

defineActions({
  'whats-new-toggle': { public: true, run: () => setOpen(!open) },
  'whats-new-try': {
    public: true,
    run: el => {
      const item = el.dataset.item;
      setOpen(false, { restore: item === 'dark' });
      if (item === 'assistant') {
        if (planAssistantAvailable()) openPlanAssistant();
      } else if (item === 'request') goTo('my');
    }
  }
});
