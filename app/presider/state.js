/* The song planner's own state. Songs come from song-seed.js (replaced by
   the published song list when it loads), song lists from setlists/*, and
   times sung from songStats/*. The schedule itself is the app's. */
import { readText, onMemberChange } from '../store.js';

export const SECTIONS = ['home', 'library', 'services', 'history'];
export const SECTION_NAMES = { home: 'Home', library: 'Library', services: 'Services', history: 'History' };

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
  guide: null,            // Home: id of the Presider service being planned (the next one when unset)
  step: null,             // Home: { id, step } once the member moves between Pick, Confirm and Share
  stepEnter: false,       // a step was just opened, so it rises in
  pick: '',               // Home: the "Number or title" search
  copied: null,           // id of the list copied for Signal a moment ago
  setlist: null,          // id of the song list open in the Library
  slot: null,             // 'glory', 'thanks' or 'choir' while picking that song
  runsheet: null,         // id of the service shown full screen
  otherDate: false,       // "Plan another date" form open
  search: '',
  category: 'All',
  sort: 'number',
  page: 0,                // first 100-song group shown
  more: 0,                // groups added below it by scrolling
  openSong: null,
  ageOpen: null,
  songsShown: {},         // service id -> songs shown or hidden on its card
  showPast: false,
  backfill: null,         // { songId, date } while adding a past date
  justConfirmed: null,    // id of the list confirmed a moment ago, for the drawn check
  helpHidden: readText('nss-help-dismissed') === '1'
});

export const view = start();
onMemberChange(() => Object.assign(view, start()));

/* Plain values the planner shows in several places. */
export const RECENT_DAYS = 28;
export const PAGE_SIZE = 100;
export const SORTS = [['number', 'Number'], ['times', 'Times sung'], ['last', 'Longest since sung'], ['duration', 'Length']];
