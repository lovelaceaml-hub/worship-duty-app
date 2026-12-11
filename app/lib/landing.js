/* Where the app opens: the rule alone, without the screen, so it can be
   checked outside a browser. app/services/landing.js applies it. */

/* The tabs a member can be sent to. */
export const TABS = ['schedule', 'my', 'songs', 'manage'];

/* The opening tab: the tab a link names (?tab=my), else the Schedule. The
   Schedule itself opens on the next service (screens/schedule). */
export function openingTab(linkTab = '') {
  return TABS.includes(linkTab) ? linkTab : 'schedule';
}
