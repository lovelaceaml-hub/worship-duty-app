/* The header's right-hand icons (index.html, .header-tools):
   - On the Schedule only, View options (the sliders): it opens the
     Schedule's popover of Week or Month and departments
     (screens/schedule/calendar.js).
   - The Tasks button (screens/tasks.js; search, ui/search.js, on the Tasks
     page itself), then a Settings gear that opens Settings.
   Recent activity, once a sheet here, is part of the Tasks page. */
import { ui } from '../store.js';
import { draftOnly } from '../preview.js';
import { icon } from './icons.js';
import { hasNewDuties } from '../services/notifications.js';
import { whatsNewUnread } from './whats-new.js';

let inApp = false;

/* Something on the Tasks page the member has not seen yet: new duty
   changes, or What's new not yet opened (Little's Recent activity dot). */
export const activityUnseen = () => !!ui.me && (hasNewDuties() || whatsNewUnread());

const all = selector => document.querySelectorAll(selector);

/* Fill the icons drawn in the static header. */
function drawIcons(root = document) {
  root.querySelectorAll('[data-icon]:empty').forEach(el => { el.outerHTML = String(icon(el.dataset.icon)); });
}

/* Called with every header paint (ui/header.js). */
export function paintHeaderTools(appShown) {
  inApp = appShown && !!ui.me;
  drawIcons();
  all('[data-slot="header-settings"]').forEach(button => { button.hidden = !inApp || draftOnly; });
  // View options: on My Duty (Week or Month) and the Schedule (and the departments).
  const viewing = inApp && (ui.tab === 'schedule' || (ui.tab === 'my' && !ui.account)) && !ui.schedule.detail;
  all('[data-slot="header-view"]').forEach(button => {
    button.hidden = !viewing;
    button.setAttribute('aria-expanded', viewing && ui.schedule.filters ? 'true' : 'false');
  });
  if (!inApp) document.documentElement.removeAttribute('data-header-compact');
}

/* ---- compact header on scroll ----
   Once the page moves (4px) html[data-past-top] is set: on a phone a
   frosted band fades in behind the header, melting into the page
   (styles/ux-chrome.css). Past the top html[data-header-compact] is set:
   the header shrinks and section labels pin under it. Back at the top it grows again. One passive
   listener, read once per frame. */
let ticking = false;
function onScroll() {
  ticking = false;
  const y = Math.max(0, window.scrollY);
  const root = document.documentElement;
  const compact = root.hasAttribute('data-header-compact');
  // A little slack, so it does not flicker on the boundary.
  if (!compact && y > 24) root.setAttribute('data-header-compact', '');
  else if (compact && y < 8) root.removeAttribute('data-header-compact');
  root.toggleAttribute('data-scrolled', y > 40);
  root.toggleAttribute('data-past-top', y > 4);
}
window.addEventListener('scroll', () => {
  if (ticking) return;
  ticking = true;
  requestAnimationFrame(onScroll);
}, { passive: true });
