/* The app's one icon set: thin outline icons on a 24 by 24 grid, drawn with
   a 1.5 stroke, round caps and joins, in currentColor. The size comes from
   CSS (.ic, styles/ux-chrome.css), never from the markup, so an icon is the
   same weight wherever it shows.

   icon('history')                      decorative (aria-hidden)
   icon('close', { className: 'x' })    with an extra class

   Each entry is the inner markup of the <svg>. Paths that other screens draw
   inline today are copied here under the same shape, so they can switch to
   icon(name) without a visible change. */
import { raw } from '../html.js';

export const ICONS = {
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 5V4a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h1"/>',
  open: '<path d="M6 18 18 6M6 6h12v12"/>',
  /* header */
  history: '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3.5 4.5v4h4"/><path d="M12 8v4.2l2.8 1.8"/>',
  sliders: '<path d="M4 8h9M17 8h3M4 16h3M11 16h9"/><circle cx="15" cy="8" r="2"/><circle cx="9" cy="16" r="2"/>',
  grip: '<circle cx="9" cy="6" r="1.1" fill="currentColor"/><circle cx="15" cy="6" r="1.1" fill="currentColor"/><circle cx="9" cy="12" r="1.1" fill="currentColor"/><circle cx="15" cy="12" r="1.1" fill="currentColor"/><circle cx="9" cy="18" r="1.1" fill="currentColor"/><circle cx="15" cy="18" r="1.1" fill="currentColor"/>',
  more: '<circle cx="5.5" cy="12" r="1.1" fill="currentColor"/><circle cx="12" cy="12" r="1.1" fill="currentColor"/><circle cx="18.5" cy="12" r="1.1" fill="currentColor"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',

  /* tabs and side menu (index.html draws these inline for the first paint) */
  schedule: '<path d="M4 7a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3zM4 9.5h16M8.5 2.5v3M15.5 2.5v3"/>',
  duties: '<path d="M8 4.5H7a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-10a3 3 0 0 0-3-3h-1M9 3.5h6v3H9zM8.5 13l2.5 2.5 4.5-5"/>',
  music: '<path d="M9 17.5V6l10-2.5v11.5M9 17.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM19 15a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z"/>',
  grid: '<path d="M10 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM10 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0z"/>',
  availability: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4m6-4v4m-6 8 2 2 4-4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7 7 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z"/>',
  'sign-out': '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 8l-4 4 4 4M6 12h10"/>',

  /* rows and buttons */
  'chevron-right': '<path d="M9 6l6 6-6 6"/>',
  'chevron-left': '<path d="M15 6l-6 6 6 6"/>',
  'chevron-down': '<path d="M6 9l6 6 6-6"/>',
  'arrow-right': '<path d="M5 12h13m-5-5 5 5-5 5"/>',
  'arrow-up': '<path d="M12 19V5m-6 6 6-6 6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  'check-circle': '<circle cx="12" cy="12" r="9"/><path d="M8 12.4l2.8 2.8 5.2-5.4"/>',
  upload: '<path d="M12 16V4m-4 4 4-4 4 4M5 15v4a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-4"/>',
  download: '<path d="M12 4v11m-4-4 4 4 4-4M5 19h14"/>',
  bell: '<path d="M6.5 16v-5a5.5 5.5 0 0 1 11 0v5l1.5 2h-14zM10 20.5h4"/>',
  chat: '<path d="M5 5h14v10H9l-4 4z"/>',
  swap: '<path d="M19 8.5A7.5 7.5 0 0 0 5.6 6.8M5 3.5v3.8h3.8M5 15.5a7.5 7.5 0 0 0 13.4 1.7M19 20.5v-3.8h-3.8"/>',
  sun: '<circle cx="12" cy="12" r="3.5"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  calendar: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M8 3v4M16 3v4M4 10h16"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  help: '<path d="M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM9.6 9.5a2.5 2.5 0 0 1 4.8.8c0 1.6-2.4 2-2.4 3.5M12 16.8h.01"/>',
  lock: '<path d="M6.5 11h11v9h-11zM8.5 11V8a3.5 3.5 0 0 1 7 0v3"/>',
  chart: '<path d="M4 20h16M7 16v-5M12 16V7M17 16v-8"/>',
  bars: '<path d="M5 19V9M12 19V13M19 19V5"/>',
  menu: '<path d="M4 8h16M4 16h10"/>',
  tasks: '<path d="M4 7.5l2 2 3.5-4M13 8h7M13 16.5h7"/><circle cx="6.5" cy="16.5" r="2.2"/>',
  eye: '<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  'arrow-down': '<path d="M12 5v14m-6-6 6 6 6-6"/>',
  filter: '<path d="M4 7h16M7 12h10M10 17h4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.8h.01"/>',

  /* Manage tools */
  services: '<path d="M8 3v3M16 3v3M4 8h16M5 5h14v15H5z"/>',
  planning: '<path d="M9 11l3 3 8-8M20 12v7a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h11"/>',
  requests: '<path d="M4 5h16v11H8l-4 4zM8 9h8M8 12h5"/>',
  members: '<path d="M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20v-1a6 6 0 0 1 12 0v1M16 4a3.5 3.5 0 0 1 0 7M18 14a5 5 0 0 1 3 5v1"/>',
  leaders: '<path d="M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z"/>',
  features: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4"/>',
  table: '<path d="M4 4h16v16H4zM4 10h16M4 15h16M10 4v16"/>',
  feedback: '<path d="M4 5h16v11H8l-4 4zM9 10h.01M12 10h.01M15 10h.01"/>',
  tiles: '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/>'
};

const ATTRS = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"';

/* Every stroke is measured as length 1 (pathLength), so any icon can draw
   itself in under .draw (styles/motion.css) with one dash value. */
const DRAWN = {};
const drawable = name => DRAWN[name] || (DRAWN[name] = ICONS[name].replace(/<(path|circle|rect|line|polyline)\b/g, '<$1 pathLength="1"'));

/* An icon as trusted markup for html``. Unknown names draw nothing. */
export function icon(name, { className = '' } = {}) {
  if (!ICONS[name]) return raw('');
  return raw(`<svg class="ic ic-${name}${className ? ' ' + className : ''}" ${ATTRS}>${drawable(name)}</svg>`);
}
