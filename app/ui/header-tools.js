/* The header's right-hand icons (index.html, .header-tools):
   - On the Schedule only, View options (the sliders): it opens the
     Schedule's department filters
     (screens/schedule/calendar.js).
   - The Tasks button (screens/tasks.js; search, ui/search.js, on the Tasks
     page itself). Settings is in the side menu only.
   Recent activity, once a sheet here, is part of the Tasks page. */
import { onlyDepartment } from '../services/access.js';
import { departments, picksChanged } from '../screens/schedule/index.js';
import { ui } from '../store.js';
import { icon } from './icons.js';

let inApp = false;

const all = selector => document.querySelectorAll(selector);

/* Fill the icons drawn in the static header. */
function drawIcons(root = document) {
  root.querySelectorAll('[data-icon]:empty').forEach(el => { el.outerHTML = String(icon(el.dataset.icon)); });
}

/* Called with every header paint (ui/header.js). */
export function paintHeaderTools(appShown) {
  inApp = appShown && !!ui.me;
  drawIcons();
  // View options: on the Schedule only;
  // My Duty's cards step through their own views.
  const viewing = inApp && ui.tab === 'schedule' && !ui.schedule.detail && !onlyDepartment();
  all('[data-slot="header-view"]').forEach(button => {
    button.hidden = !viewing;
    const count = viewing && picksChanged() ? departments().length : null;
    if (count === null) delete button.dataset.count;
    else button.dataset.count = count;
    const label = count === null ? 'View options' : 'View options, ' + count + ' departments selected';
    button.setAttribute('aria-label', label);
    button.title = label;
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
