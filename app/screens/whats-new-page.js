/* The What's new page (Settings > What's new, or Learn more on the What's
   new card, ui/welcome.js): the new look and features, a short section
   each, with a button where there is something to try. */
import { html } from '../html.js';
import { defineActions } from '../actions.js';
import { goTo } from '../render.js';
import { openPlanAssistant, planAssistantAvailable } from './manage/plan-assistant.js';
import { setMenu } from '../ui/header.js';

const SECTIONS = [
  { color: 'lavender', title: 'A calmer, cleaner look',
    text: 'Fewer lines and boxes, light and dark that follow your phone, and gentle motion. Changing tabs is one quick crossfade, and Reduce Motion on your phone turns the motion off.' },
  { color: 'peach', title: 'My Duty as a timeline',
    text: 'Your duties line up by day along a thin line, like a calendar you scroll. Each service has its own soft color: peach for morning, mint for afternoon and lavender for evening. This week\'s days are filled in.',
    action: ['my', 'See My Duty'] },
  { color: 'mint', title: 'Your own color',
    text: 'Everyone has a soft color of their own, on their initials in the menu and Settings. You can pick a different one in Settings. On a service, your own duty is highlighted in that service\'s color.',
    action: ['settings', 'Pick your color'] },
  { color: 'butter', title: 'Little, the sheep',
    text: 'Tap the sheep above the tabs to ask a question, ask for a change or send feedback. It changes color when something is waiting for you, and it always asks before it saves anything.',
    action: ['little', 'Say hello to Little'] },
  { color: 'sky', title: 'Swipe to open the menu',
    text: 'Swipe right from the left side of any screen to open the menu, with Home, your serving, Help and Settings.',
    action: ['menu', 'Open the menu'] },
  { color: 'rose', title: 'Can\'t make it, in one tap',
    text: 'Open a duty and choose Can\'t make it or Swap, or swipe the duty card to the left. You stay on the duty until your leader answers.' },
  { color: 'sage', title: 'A smaller calendar',
    text: 'The Schedule\'s month calendar takes less room, so the day you pick shows sooner.' }
];

export function render() {
  return html`<div class="wn-page">
    <p class="wn-lede">What changed in December 2026.</p>
    ${SECTIONS.map(section => html`<section class="wn-section" data-pastel="${section.color}">
      <span class="wn-mark" aria-hidden="true"></span>
      <div class="wn-body">
        <h3 class="wn-heading">${section.title}</h3>
        <p>${section.text}</p>
        ${section.action ? html`<button type="button" class="try-pill" data-act="wn-try" data-to="${section.action[0]}">${section.action[1]} <span aria-hidden="true">→</span></button>` : ''}
      </div>
    </section>`)}
  </div>`;
}

defineActions({
  'wn-try': {
    public: true,
    run: el => {
      const to = el.dataset.to;
      if (to === 'my') goTo('my');
      else if (to === 'settings') goTo('my', { account: 'settings' });
      else if (to === 'menu') setMenu(true);
      else if (to === 'little' && planAssistantAvailable()) openPlanAssistant();
    }
  }
});
