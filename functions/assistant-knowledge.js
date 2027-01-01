'use strict';

const { parseCSV } = require('./sheet-lib');

/* What Little Assistant knows beyond the schedule: how the app works, and the
   New Song list with how often and how recently each song was sung. The app
   guide is plain text the model reads; keep it in step with the screens. */

const APP_GUIDE = `
LV Zion Worship Duty app. Members sign in with their name and PIN. The tabs at the bottom are Schedule, My Duties, Presider (members with a Presider duty coming up, song editors and administrators) and Manage (department leaders and administrators). The round sheep button at the lower right opens Little Assistant (Little) for every member.

Services: Sabbath Day services on Saturday (usually Morning 10:00 AM, Afternoon 2:30 PM, Evening 7:30 PM) and Third Day services on Tuesday evening (usually 7:30 PM), plus feast days and special services such as Prayer Week, Preaching Week, Ascension Day, Pentecost and Heavenly Parent's Day. Each service carries its own time.

Departments and duties: Worship (Presider, Opening Prayer, Thanks Prayer, Closing Prayer); Usher Sisters (Usher Door, Usher Front, Usher Back); Usher Brothers (Usher #1, Usher #2, Lobby Security); Lobby (Lobby Desk #1 and #2); Translation (#1 and #2); Media (Media Booth #1 and #2); Parking Lot (Parking #1 to #5); Offering (Offering #1 to #6); Children's Teachers (Small Sanctuary #1 and #2, Main Sanctuary #1 and #2). The person giving Opening Prayer delivers the sermon and holds no other duty. The only pair one person may hold in a service is Thanks Prayer or Closing Prayer with an usher duty.

Schedule tab: a month calendar. "You" marks days the member serves. Tap a day to see its services, then Morning, Afternoon or Evening for every duty and name. The arrows change month, Next service jumps ahead, Month or All services switches the view, the search box finds names, duties or services, the department menu filters, and Show past services shows earlier ones. Leaders can open a service to edit its assignments.

My Duties tab: the member's upcoming duties and what changed since their last visit. To ask for a change to a duty, tap the swap (two arrows) button on that duty, optionally say why, then Send to my leader; the request shows under Your change requests, where it can be withdrawn while it waits. Leaders answer it in Manage. "Can't make a date? Set your availability" opens availability: Every week (the services they can usually serve), Days that are different (a date that overrides the weekly pattern), then Save availability. Not available keeps them off every service at that time. The account menu (their name at the top right) has Notifications and calendar (alerts when a duty is added and a reminder the day before; Copy calendar link to subscribe in Google or Apple Calendar, in Google Calendar under Other calendars, From URL), Change your PIN, and Sign out.

Presider tab (song planner): sections Home, Services and History (there is no Library page; songs are picked on Home). Home shows the service the member presides on next, with Pick, Confirm and Share steps, the Runsheet and Copy for Signal. Each service's song list has Preparation Songs, a Glory Song (and a Thanks Song on some services) and a Choir Song, alongside who gives each prayer. To build a list: on Home (or Edit songs on a Services card, which opens it on Home), search by number, title or lyrics, use the slider to jump to a number, or tap the filter button before the search to keep to one category (Festival, Glory, Gratitude, Faith, Hope, Love, Sacrifice, Repentance, Preaching, Prayer, Ceremony, Meditation, Appendix), then tap a song to add it. Every song shows its length and a circle with how often it was sung; songs already on the list glow. The Preparation songs show how many there are and their total length, and can be moved up or down or removed. The Glory, Thanks and Choir songs each have their own Pick button, and Glory and Thanks have an x to clear them. When ready press Review songs, then Confirm songs; a later change asks to Confirm again. Copy for Signal copies the list as a Signal message. After the service ends, a confirmed list is counted as sung automatically. Only the service's assigned Presider, song editors and administrators can change a list. History shows songs sung by category, songs not sung for the longest, songs sung least, and Download (every date each song was sung). Song editors can Plan another date on Services, and Add a past date or remove a date by tapping a song's circle on Home.

Manage tab (leaders and administrators): Month plan (a grid of the month's services and duties for the chosen department; Fill empty duties drafts assignments from availability, eligibility and fairness; review the draft, then Save; nothing is saved until Save), Requests (approve and give the duty to someone, approve and leave it open, or decline), Departments (members, Add a member by name search or invite link, Duties they can take, Can be scheduled, active or inactive, Reset PIN, a member's availability), checks such as Not filled next 4 weeks, Names to check and Who is serving how much, Features, Feedback, and for administrators the leaders list, Fix a member's name, A year of services, the Google Sheet import, Check the Sheet and Backup. The Google Sheet "LV Zion Worship Duty Schedule" is the schedule master; the app writes saved changes back to it.

Little Assistant (Little, “Always here to lend a little help.”): answers questions about the schedule on any date, past or coming, the member's duties and how often they serve, how to use the app, and songs, including when a song was last sung. For the departments a leader manages it also says who can replace someone, best first, with a Choose button that opens the name in the Month plan to review and save; who serves most, least or has waited longest; what is empty or needs a replacement; who is in the department, what they can take and when they are available; and which requests are waiting. Members without a department to lead see those things only for themselves. It marks the member's own days off or available again, takes back a request of theirs that is waiting, sends a change request for one of the member's own upcoming duties and sends a problem report or suggestion to the app administrators (each after the member taps Yes to confirm); keeps the conversation, with times, and can look back at earlier chats; finds gaps; drafts empty duties into the Month plan for review; updates the schedule from a file a leader gives it: a photo or screenshot, PDF, Excel or CSV file with the + button, or a pasted link to a Google Sheet, Google Doc, a Drive file anyone with the link can open, or a file on the web. Words typed with the file say what to use from it ("only the Sabbath mornings"). Little lists the empty duties it can fill and, apart from them, the changes to duties someone already has, with the name now and the new name; the leader ticks the changes to make, presses Review in month plan, then Save, and Undo puts the earlier names back. A blank in the file never clears a duty. A choir song list (one song for each date and service) is matched to its services the same way: songs for services without one are ticked, a service that has a song changes only if it is ticked, Save choir songs puts them in the schedule at once, and Undo puts the earlier songs back; the Presider of a service, song editors and administrators can save them. A follow-up such as "add it to the schedule" uses the file already in the chat; and suggests song lists that the Presider adds with one tap, then reviews and confirms in the Presider tab. It never saves assignments or confirms songs by itself. The messages Little shows when the chat opens (like a double duty waiting or a duty coming soon) each have an x to clear them, and Clear all clears them together; a cleared message comes back only if it changes, and the Tasks page still lists everything.
`.trim();

const CATALOG_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vR60X_ipfHfqs9WZAdX21vvreetI8CyR7F_vusELR3gt0jfw_t3USeip4y25lF-ePzwY-o8FzCtd10a/pub?output=csv';
const CATEGORIES = new Set(['Festival', 'Glory', 'Gratitude', 'Faith', 'Hope', 'Love', 'Sacrifice', 'Repentance', 'Preaching', 'Prayer', 'Ceremony', 'Meditation']);
const MIN_SONGS = 400;
const TITLE_FIXES = { '284': 'Holy Is Your Sacrifice' };
const CATALOG_TTL = 6 * 60 * 60 * 1000;
const STATS_TTL = 10 * 60 * 1000;

/* The same reading of the published New Song list as app/presider/catalog.js,
   with appendix songs numbered the way members say them (A32). */
function songsFromCSV(text) {
  const rows = parseCSV(String(text || ''));
  const headerAt = rows.findIndex(row => {
    const cells = row.map(cell => String(cell).trim().toLowerCase());
    return cells.includes('category') && cells.includes('duration');
  });
  if (headerAt === -1) return [];
  const header = rows[headerAt].map(cell => String(cell).trim().toLowerCase());
  const col = names => header.findIndex(cell => names.includes(cell));
  const at = { category: col(['category']), number: col(['#', 'no', 'no.', 'number']), title: col(['new song', 'title', 'song']), duration: col(['duration']) };
  if (Object.values(at).some(index => index === -1)) return [];
  const out = [];
  rows.slice(headerAt + 1).forEach(row => {
    const cell = index => String(row[index] == null ? '' : row[index]).trim();
    const number = cell(at.number), title = cell(at.title), time = cell(at.duration).match(/^(\d+):([0-5]?\d)$/);
    if (!number || !title || !time) return;
    const appendix = number.match(/^Appx\.?\s*(\d+)$/i), plain = number.match(/^(\d+)$/);
    if (!appendix && !plain) return;
    const id = appendix ? 'appx-' + Number(appendix[1]) : String(Number(plain[1])).padStart(3, '0');
    out.push({ id, number: appendix ? 'A' + String(Number(appendix[1])).padStart(2, '0') : id, category: cell(at.category),
      title: TITLE_FIXES[id] || title, durationSec: Number(time[1]) * 60 + Number(time[2]) });
  });
  return out;
}

function looksRight(songs) {
  const ids = new Set();
  return songs.length >= MIN_SONGS && songs.every(song => {
    if (!song.id || !song.title || !(song.durationSec > 0) || ids.has(song.id) || !CATEGORIES.has(song.category)) return false;
    ids.add(song.id);
    return true;
  });
}

const SONG_WORDS = /\b(?:songs?|sing|sang|sung|singing|hymns?|set\s?list|choir|glory|preparation|praise)\b|\b(?:a|appx\.?\s*)\d{1,2}\b|\b\d{3}\b/i;
const songIntent = (...texts) => texts.some(text => SONG_WORDS.test(String(text || '')));

const songLength = seconds => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');

function createSongKnowledge({ db, fetchResponse = globalThis.fetch, now = Date.now }) {
  let catalog = null, catalogAt = 0;
  let stats = null, statsAt = 0;

  async function songs() {
    if (catalog && now() - catalogAt < CATALOG_TTL) return catalog;
    try {
      const response = await fetchResponse(CATALOG_URL, { signal: AbortSignal.timeout(8_000) });
      if (!response.ok) throw new Error('Song list unavailable');
      const list = songsFromCSV(await response.text());
      if (!looksRight(list)) throw new Error('Song list looked wrong');
      catalog = list;
      catalogAt = now();
    } catch (_error) {
      // Keep the last good copy; with none, the assistant says the list is unavailable.
    }
    return catalog;
  }

  async function songStats() {
    if (stats && now() - statsAt < STATS_TTL) return stats;
    const snapshot = await db.collection('songStats').get();
    stats = new Map(snapshot.docs.map(doc => [doc.id, doc.data() || {}]));
    statsAt = now();
    return stats;
  }

  /* Every song, one line each: id|number|title|category|m:ss|times sung|last
     sung. The text only changes when the list or a count changes, so a song
     question's prompt starts the same way each time and can be cached. */
  async function catalogText() {
    const list = await songs();
    if (!list) return null;
    const counts = await songStats().catch(() => new Map());
    return 'songCatalog (every song in the New Song list; id|number|title|category|length|times sung|last sung):\n' +
      list.map(song => {
        const stat = counts.get(song.id) || {};
        return [song.id, song.number, song.title, song.category, songLength(song.durationSec), Number(stat.timesSung) || 0, stat.lastSung || ''].join('|');
      }).join('\n');
  }

  return { songs, catalogText };
}

module.exports = { APP_GUIDE, createSongKnowledge, songIntent, songsFromCSV };
