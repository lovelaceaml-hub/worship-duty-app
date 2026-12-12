/* Where the app opens: the rule alone, without the screen, so it can be
   checked outside a browser. app/services/landing.js applies it. */

/* The tabs a member can be sent to, in the tab bar's order. */
export const TABS = ['my', 'schedule', 'songs', 'manage'];

/* Older links: the Schedule's Department view is the Schedule tab now, and
   its My Duty view the My Duty tab. */
const ALIASES = { department: 'schedule', mine: 'my', duty: 'my' };

/* The opening tab: the tab a link names (?tab=my), else My Duty for a
   member with duties coming up, else the Schedule. Both open on the next
   service (screens/schedule). */
export function openingTab(linkTab = '', hasDuties = false) {
  const named = ALIASES[linkTab] || linkTab;
  if (TABS.includes(named)) return named;
  return hasDuties ? 'my' : 'schedule';
}
