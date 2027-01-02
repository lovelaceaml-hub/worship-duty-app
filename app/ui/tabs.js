/* The main tabs: My Duty, Schedule, Presider, Manage. On phones they
   float at the bottom of the screen; a swipe does not change tabs. A green
   dot on My Duty means the member's duties changed (until they see it); a
   red dot on Manage means a request or double duty needs a look.
   Availability and Settings belong to no tab. */
import { ui } from '../store.js';
import { accountView, SCREEN_NAMES } from './header.js';
import { pageSize } from './full-width.js';

let drawn = false; // the first paint draws nothing

export function paintTabs({ inApp, presider, manager, newDuties, attention }) {
  const nav = document.querySelector('nav.tabs');
  if (!nav) return;
  nav.hidden = !inApp;
  nav.querySelectorAll('[data-tab]').forEach(button => {
    const tab = button.dataset.tab;
    if (tab === 'my') button.hidden = !ui.me;
    if (tab === 'songs') button.hidden = !presider;
    if (tab === 'manage') button.hidden = !manager;
    // Settings and Availability belong to no tab: none is lit while they show.
    const active = tab === ui.tab && !accountView();
    // A tab that lights up draws its outline in (.4s), then shows filled.
    if (active && !button.classList.contains('is-active') && drawn && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      button.classList.add('is-drawing');
      clearTimeout(button._drawn);
      button._drawn = setTimeout(() => button.classList.remove('is-drawing'), 450);
    }
    button.classList.toggle('is-active', active);
    if (active) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
    const dot = tab === 'my' ? newDuties : tab === 'manage' ? attention && ui.tab !== 'manage' : false;
    button.querySelector('.tab-dot').hidden = !dot;
    const label = SCREEN_NAMES[tab] + (dot ? (tab === 'my' ? ', duties changed' : ', needs a look') : '');
    if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label', label);
  });
  drawn = true;
  // The grey pill slides behind the active tab (phones).
  const shown = [...nav.querySelectorAll('[data-tab]')].filter(button => !button.hidden);
  const at = shown.findIndex(button => button.dataset.tab === ui.tab);
  nav.style.setProperty('--tab-count', String(shown.length || 1));
  nav.style.setProperty('--tab-index', String(Math.max(0, at)));
  nav.toggleAttribute('data-no-tab', !!accountView());
}

/* Hide the floating tab bar while the on-screen keyboard is open. */
export function watchKeyboard() {
  const viewport = window.visualViewport;
  if (!viewport) return;
  const root = document.documentElement;
  function update() {
    const keyboard = viewport.scale < 1.01 && pageSize().height - viewport.height > 150;
    if (keyboard) {
      root.dataset.keyboard = 'open';
      root.style.setProperty('--visible-height', viewport.height + 'px');
      root.style.setProperty('--keyboard-inset', Math.max(0, pageSize().height - viewport.height - viewport.offsetTop) + 'px');
    } else if (root.dataset.keyboard) {
      delete root.dataset.keyboard;
      root.style.removeProperty('--visible-height');
      root.style.removeProperty('--keyboard-inset');
    }
  }
  viewport.addEventListener('resize', update);
  viewport.addEventListener('scroll', update);
  update();
}
