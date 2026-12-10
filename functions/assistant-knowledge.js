'use strict';

/* What Duty Assistant knows beyond the schedule: how the app works, and the
   New Song list with how often and how recently each song was sung. The app
   guide is plain text the model reads; keep it in step with the screens. */

const APP_GUIDE = `
LV Zion Worship Duty app. Members sign in with their name and PIN. The tabs at the bottom are Schedule, My Duties, Presider (members with a Presider duty coming up, song editors and administrators) and Manage (department leaders and administrators). The round button at the lower right opens Duty Assistant for leaders, or the feedback form for everyone else.

Services: Sabbath Day services on Saturday (usually Morning 10:00 AM, Afternoon 2:30 PM, Evening 7:30 PM) and Third Day services on Tuesday evening (usually 7:30 PM), plus feast days and special services such as Prayer Week, Preaching Week, Ascension Day, Pentecost and Heavenly Parent's Day. Each service carries its own time.

Departments and duties: Worship (Presider, Opening Prayer, Thanks Prayer, Closing Prayer); Usher Sisters (Usher Door, Usher Front, Usher Back); Usher Brothers (Usher #1, Usher #2, Lobby Security); Lobby (Lobby Desk #1 and #2); Translation (#1 and #2); Media (Media Booth #1 and #2); Parking Lot (Parking #1 to #5); Offering (Offering #1 to #6); Children's Teachers (Small Sanctuary #1 and #2, Main Sanctuary #1 and #2). The person giving Opening Prayer delivers the sermon and holds no other duty. The only pair one person may hold in a service is Thanks Prayer or Closing Prayer with an usher duty.

Schedule tab: a month calendar. "You" marks days the member serves. Tap a day to see its services, then Morning, Afternoon or Evening for every duty and name. The arrows change month, Next service jumps ahead, Month or All services switches the view, the search box finds names, duties or services, the department menu filters, and Show past services shows earlier ones. Leaders can open a service to edit its assignments.

My Duties tab: the member's upcoming duties and what changed since their last visit. To ask for a change to a duty, tap the swap (two arrows) button on that duty, optionally say why, then Send to my leader; the request shows under Your change requests, where it can be withdrawn while it waits. Leaders answer it in Manage. "Can't make a date? Set your availability" opens availability: Every week (the services they can usually serve), Days that are different (a date that overrides the weekly pattern), then Save availability. Not available keeps them off every service at that time. The account menu (their name at the top right) has Notifications and calendar (alerts when a duty is added and a reminder the day before; Copy calendar link to subscribe in Google or Apple Calendar, in Google Calendar under Other calendars, From URL), Change your PIN, and Sign out.

Presider tab (song planner): sections Home, Library, Services and History. Home lists the services the member presides on, with Plan your songs, See your songs, Runsheet and Copy for Signal. Each service's song list has Preparation Songs, a Glory Song (and a Thanks Song on some services) and a Choir Song, alongside who gives each prayer. To build a list: open the service (Pick songs or Edit songs), search the Library by number or title or filter by category (Festival, Glory, Gratitude, Faith, Hope, Love, Sacrifice, Repentance, Preaching, Prayer, Ceremony, Meditation, Appendix), sort by Number, Times sung, Longest since sung or Length, and tap a song to add it. The Glory, Thanks and Choir songs each have their own Choose button. Songs in the list can be reordered or removed. When ready press Confirm songs; a later change asks to Confirm again. Copy for Signal copies the list as a Signal message. After the service ends, a confirmed list is counted as sung automatically. Only the service's assigned Presider, song editors and administrators can change a list. History shows songs sung by category, songs not sung for the longest, songs sung least, and Download (every date each song was sung). Song editors can Plan another date and Add a past date.

Manage tab (leaders and administrators): Month plan (a grid of the month's services and duties for the chosen department; Fill empty duties drafts assignments from availability, eligibility and fairness; review the draft, then Save; nothing is saved until Save), Requests (approve and give the duty to someone, approve and leave it open, or decline), Departments (members, Add a member by name search or invite link, Duties they can take, Can be scheduled, active or inactive, Reset PIN, a member's availability), checks such as Not filled next 4 weeks, Names to check and Who is serving how much, Features, Feedback, and for administrators the leaders list, Fix a member's name, A year of services, the Google Sheet import, Check the Sheet and Backup. The Google Sheet "LV Zion Worship Duty Schedule" is the schedule master; the app writes saved changes back to it.

Duty Assistant: answers questions about the schedule, the member's duties, how to use the app, and songs; finds gaps; drafts empty duties into the Month plan for review; imports a duty or song schedule from a pasted range, CSV or Excel file, Google Sheets link or screenshot with the + button; and suggests song lists that the Presider adds with one tap, then reviews and confirms in the Presider tab. It never saves assignments or confirms songs by itself.
`.trim();

const CATALOG_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vR60X_ipfHfqs9WZAdX21vvreetI8CyR7F_vusELR3gt0jfw_t3USeip4y25lF-ePzwY-o8FzCtd10a/pub?output=csv';
const CATEGORIES = new Set(['Festival', 'Glory', 'Gratitude', 'Faith', 'Hope', 'Love', 'Sacrifice', 'Repentance', 'Preaching', 'Prayer', 'Ceremony', 'Meditation']);
const MIN_SONGS = 400;
const TITLE_FIXES = { '284': 'Holy Is Your Sacrifice' };
const CATALOG_TTL = 6 * 60 * 60 * 1000;
const STATS_TTL = 10 * 60 * 1000;

function parseCSV(text) {
  const rows = []; let row = []; let field = ''; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(field); field = ''; rows.push(row); row = []; }
    else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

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

const MAX_SHORTLIST = 90;
const PER_CATEGORY = 14;
const PER_CATEGORY_BROWSE = 5;
const words = value => String(value || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const songLength = seconds => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');

/* The songs a member named: "A32", "App 32", "312", or a title written out. */
function requestedSongs(list, texts) {
  const text = texts.join(' \n ');
  const ids = new Set();
  for (const match of text.matchAll(/\b(?:a|app|appx)\.?\s*(\d{1,2})\b/gi)) ids.add('appx-' + Number(match[1]));
  for (const match of text.matchAll(/(?<![\d/.:-])(\d{3})(?![\d/:])/g)) ids.add(match[1]);
  const plain = ' ' + words(text) + ' ';
  return list.filter(song => ids.has(song.id) || (words(song.title).length >= 8 && plain.includes(' ' + words(song.title) + ' ')));
}

/* A short list worth reading for this question, instead of all 500+ songs:
   the songs named, songs already on the upcoming lists, then the songs sung
   longest ago in the categories that fit (the named songs' categories, any
   category mentioned, and Glory), or a few from every category. */
function songShortlist(list, stats, { texts = [], onLists = [] } = {}) {
  const byId = new Map(list.map(song => [song.id, song]));
  const named = requestedSongs(list, texts);
  const listed = onLists.map(id => byId.get(id)).filter(Boolean);
  const mentioned = Array.from(CATEGORIES).filter(category => words(texts.join(' ')).includes(category.toLowerCase()));
  const categories = new Set([...named.map(song => song.category), ...mentioned]);
  const stat = song => stats.get(song.id) || {};
  const oldestFirst = (a, b) => String(stat(a).lastSung || '').localeCompare(String(stat(b).lastSung || '')) ||
    (Number(stat(a).timesSung) || 0) - (Number(stat(b).timesSung) || 0);
  const pick = (category, count) => list.filter(song => song.category === category).sort(oldestFirst).slice(0, count);
  const fitting = categories.size
    ? [...categories, 'Glory'].flatMap(category => pick(category, PER_CATEGORY))
    : Array.from(CATEGORIES).flatMap(category => pick(category, PER_CATEGORY_BROWSE));
  const chosen = [];
  for (const song of [...named, ...listed, ...fitting]) {
    if (!chosen.includes(song)) chosen.push(song);
    if (chosen.length >= MAX_SHORTLIST) break;
  }
  return {
    named: named.map(song => song.id),
    lines: chosen.map(song => [song.id, song.number, song.title, song.category, songLength(song.durationSec),
      Number(stat(song).timesSung) || 0, stat(song).lastSung || ''].join('|'))
  };
}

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

  /* id|number|title|category|m:ss|times sung|last sung, for the shortlist only. */
  async function shortlist(options) {
    const list = await songs();
    if (!list) return null;
    return songShortlist(list, await songStats().catch(() => new Map()), options);
  }

  return { songs, shortlist };
}

module.exports = { APP_GUIDE, createSongKnowledge, songIntent, songShortlist, songsFromCSV };
