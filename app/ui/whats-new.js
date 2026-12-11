/* What's new: a section of the Recent activity sheet (ui/header-tools.js),
   opened from inside Little Assistant. Until the member has opened that
   sheet once for the current list, the Recent activity entry carries a
   dot; that is kept on the device under wds-whats-new-seen. Each item has one button that takes the
   member there; the sheet closes behind it. */
import { html } from '../html.js';
import { defineActions } from '../actions.js';
import { readText, writeText } from '../store.js';
import { goTo } from '../render.js';
import { openPlanAssistant, planAssistantAvailable } from '../screens/manage/plan-assistant.js';
import { icon } from './icons.js';

/* Change this when the list changes, so the dot shows again. */
const WHATS_NEW_VERSION = '2026-12';
const SEEN_KEY = 'wds-whats-new-seen';

const ITEMS = [
  { id: 'assistant', icon: 'chat', title: 'Ask Little Assistant anything', action: 'Try it',
    detail: 'Little, the sheep floating above the tabs, answers questions, sends change requests and takes feedback.' },
  { id: 'request', icon: 'swap', title: 'Request a change in one tap', action: 'Show me',
    detail: 'Open any of your duties and choose Can\'t make it. Your leader sees it in Manage.' },
  { id: 'dark', icon: 'moon', title: 'Dark mode follows your phone', action: 'Got it',
    detail: 'The app turns dark when your phone does, and light again in the morning.' }
];

export const whatsNewUnread = () => readText(SEEN_KEY) !== WHATS_NEW_VERSION;

export function markWhatsNewSeen() {
  if (whatsNewUnread()) writeText(SEEN_KEY, WHATS_NEW_VERSION);
}

export function whatsNewSection() {
  return html`<section class="ux-group ux-whats-new" aria-labelledby="ux-whats-new"><h3 class="ux-label" id="ux-whats-new">What's new</h3>
    <ul class="ux-list">${ITEMS.map(item => html`<li class="ux-row whats-new-item">
      <span class="icon-tile" aria-hidden="true">${icon(item.icon)}</span>
      <span class="whats-new-copy">
        <strong>${item.title}</strong>
        <span>${item.detail}</span>
        <button type="button" class="try-pill" data-act="whats-new-try" data-item="${item.id}">${item.action} <span aria-hidden="true">→</span></button>
      </span>
    </li>`)}</ul>
  </section>`;
}

defineActions({
  // The sheet closes itself on this click (ui/header-tools.js).
  'whats-new-try': {
    public: true,
    run: el => {
      const item = el.dataset.item;
      if (item === 'assistant') {
        if (planAssistantAvailable()) openPlanAssistant();
      } else if (item === 'request') goTo('my');
    }
  }
});
