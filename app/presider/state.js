/* The song planner's own state. Songs come from song-seed.js (replaced by
   the published song list when it loads), song lists from setlists/*, and
   times sung from songStats/*. The schedule itself is the app's. */
import { onMemberChange } from '../store.js';

/* Home is the one place songs are picked (Anthony, 2026-12-12): the
   separate Library section was folded into it. */
export const SECTIONS = ['home', 'services', 'history'];
export const SECTION_NAMES = { home: 'Home', services: 'Services', history: 'History' };

export const planner = {
  drafts: { setlists: {} },
  songs: [],        // [{ id, number, category, title, durationSec }]
  songById: {},
  setlists: {},     // id -> setlist
  stats: {},        // song id -> { songId, timesSung, lastSung, history }
  listening: false,
  loaded: { setlists: false, stats: false }
};

/* Where the planner is. A member who signs out leaves it for the next one
   to start fresh. */
const start = () => ({
  section: 'home',
  guide: null,            // Home: id of the service being planned (the member's next Presider service when unset)
  held: null,             // Home: the service shown while none is chosen, kept so a live update never swaps it
  step: null,             // Home: { id, step } once the member moves between Pick, Confirm and Share
  stepEnter: false,       // a step was just opened, so it rises in
  pick: '',               // Home: the "Number, title or lyrics" search
  category: 'All',        // Home: the song category the list is filtered to
  filterOpen: false,      // Home: the category choices are showing
  copied: null,           // id of the list copied for Signal a moment ago
  slot: null,             // 'glory', 'thanks' or 'choir' while picking that song
  runsheet: null,         // id of the service shown full screen
  otherDate: false,       // "Plan another date" form open
  ageOpen: null,
  songsShown: {},         // service id -> songs shown or hidden on its card
  showPast: false,
  backfill: null,         // { songId, date } while adding a past date
  historyMonth: null,     // History: the month picked on the chart, 'YYYY-MM'
  historySort: { key: 'times', dir: 'asc' }, // History: how the song table is sorted
  historyCategory: null,  // History: the category the song table is narrowed to
  historyAll: false,      // History: every song in the table, not just the first 15
  justConfirmed: null     // id of the list confirmed a moment ago, for the drawn check
});

export const view = start();
onMemberChange(() => Object.assign(view, start()));
