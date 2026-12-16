/* The opening tab. When the app opens (not at every tab change) it shows
   My Duty for a member with duties coming up, else the Schedule; both open
   on the next service (screens/schedule), by the rule in lib/landing.js. A deep link keeps its own place: ?tab=
   opens that tab, and any other link (#join=…) is left for its own screen
   to act on. Once the member taps, types, swipes or scrolls, the choice is
   theirs. Signing out and in again is opening the app afresh.

   render.js calls openingTab(inApp) before choosing the screen. */
import { data, loaded, session, ui } from '../store.js';
import { openingTab as choose } from '../lib/landing.js';
import { dutiesOf, isUpcoming, isInProgress } from '../lib/services.js';
import { pacificNow } from '../lib/dates.js';

/* The member has a duty under way or still to come. */
function hasDuties() {
  if (!ui.me) return false;
  const now = pacificNow().wall;
  return dutiesOf(ui.me, data.services.filter(service => isUpcoming(service, now) || isInProgress(service, now))).length > 0;
}

/* A link to a tab (?tab=schedule) opens that tab. */
const linkTab = (() => {
  try { return new URLSearchParams(location.search).get('tab') || ''; } catch (_error) { return ''; }
})();
const deepLink = !!linkTab || (() => { try { return !!location.hash; } catch (_error) { return false; } })();

let decided = false, linked = deepLink, touched = false;

/* Any tap, key, wheel or swipe inside the app (the tabs show) counts as the
   member taking over. The sign-in and passcode screens do not count. */
function inApp() {
  const nav = document.querySelector('nav.tabs');
  return !!nav && !nav.hidden;
}
['pointerdown', 'keydown', 'wheel', 'touchmove'].forEach(type => document.addEventListener(type, () => {
  if (inApp()) touched = true;
}, { capture: true, passive: true }));

/* Before the screen is chosen: pick the opening tab once. */
export function openingTab(shown) {
  if (session.status === 'signedOut') { decided = false; linked = linked || !!linkTab; touched = false; return; }
  if (decided || !shown) return;
  // Whether the member has duties needs the schedule (saved or live).
  if (!linked && !touched && !data.services.length && !loaded.schedule) return;
  decided = true;
  if (linked) {
    linked = false;
    if (linkTab) ui.tab = choose(linkTab);
    return;
  }
  if (touched) return;
  ui.tab = choose('', hasDuties());
  ui.account = '';
}
