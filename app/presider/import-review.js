/* Read-only bridge from an assistant song import to the Presider planner.
   It resolves an exact scheduled service and checks that the current member
   may edit songs before exposing catalog matches. It never opens a setlist. */
import { data, session, memberSignal } from '../store.js';
import { canEdit } from './access.js';
import { canEditSongsFor } from '../services/access.js';
import { planner } from './state.js';
import { loadSeed, loadPublished } from './catalog.js';
import { matchSongImportItems } from './song-import-match.js';
import { serviceId, isUpcoming } from '../lib/services.js';
import { loadSongSeed } from './assets.js';
import { isCalendarDate } from '../lib/dates.js';

const serviceKey = value => {
  const key = String(value || '').trim().toLowerCase().replace(/\s+service$/, '');
  return ({ m: 'morning', a: 'afternoon', e: 'evening' })[key] || key;
};

/* The published song list, or the copy that comes with the app. Empty when
   neither could be loaded. */
async function catalogSongs() {
  try {
    await loadSongSeed();
    loadSeed();
    await loadPublished();
  } catch (_error) {
    if (!window.SONG_SEED?.songs?.length) return [];
    loadSeed();
  }
  return planner.songs.length ? planner.songs : (window.SONG_SEED?.songs || []);
}

/* One song for each service is a choir song list; several for one service are
   a Presider's song list, which is made in the Presider tab. */
export function isChoirList(items) {
  const songs = new Map();
  return !!items?.length && items.every(item => {
    const place = item.date + '|' + serviceKey(item.service), song = songText(item);
    if (songs.has(place) && songs.get(place) !== song) return false;
    songs.set(place, song);
    return true;
  });
}
const songText = item => [item.songNumber, item.songTitle].map(part => String(part || '').trim()).filter(Boolean).join(' ');
const sameSong = (a, b) => a.replace(/^#\s*/, '').replace(/\s+/g, ' ').toLowerCase() === b.replace(/^#\s*/, '').replace(/\s+/g, ' ').toLowerCase();

/* A choir song list against the schedule: `rows` can be saved, each with the
   song the service has now; `left` says why the others cannot. The song goes
   in as the file writes it. `note` tells where the song list disagrees.
   When the file names another time than the only service of that day (a feast
   kept as Commemoration, say), the leader confirms it: `confirm`. */
export async function choirRows(items) {
  const catalog = await catalogSongs();
  const rows = [], left = [], seen = new Set();
  matchSongImportItems(items, catalog).forEach((match, index) => {
    const item = items[index];
    const text = item.songTitle ? songText(item) : [item.songNumber, match.songTitle].filter(Boolean).join(' ');
    const leave = reason => left.push({ date: item.date, service: item.service, duty: 'Choir song', memberName: text, reason });
    if (!isCalendarDate(item.date)) return leave('date-unreadable');
    const thatDay = data.services.filter(service => service.date === item.date);
    let found = thatDay.filter(service => serviceKey(service.service) === serviceKey(item.service));
    const confirm = !found.length && thatDay.length === 1 && items.every(other => other.date !== item.date || serviceKey(other.service) === serviceKey(item.service));
    if (confirm) found = thatDay;
    if (found.length !== 1) return leave(found.length ? 'ambiguous-service' : 'service-unmatched');
    const service = found[0], id = serviceId(service);
    if (seen.has(id)) return;
    seen.add(id);
    if (!isUpcoming(service)) return leave('past-service');
    if (!canEditSongsFor(service)) return leave('song-permission');
    const current = service.choirSong || '';
    if (sameSong(current, text)) return leave('song-already');
    const songNote = !catalog.length ? '' : match.status === 'mismatch' && item.songNumber ? 'Song list: ' + match.songNumber + ' ' + match.songTitle
      : match.status === 'unresolved' || match.status === 'ambiguous' ? 'Not found in the song list' : '';
    const written = ({ morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening' })[serviceKey(item.service)] || item.service;
    const note = [confirm ? (written ? 'The file says ' + written + '. ' : '') + 'This is the only service that day' : '', songNote].filter(Boolean).join('. ');
    rows.push({ serviceId: id, duty: 'choirSong', date: service.date, service: service.service, text, current, note, confirm });
  });
  return { rows, left };
}

export async function prepareSongImportReview(items) {
  if (!Array.isArray(items) || !items.length) return { ok: false, reason: 'There are no recognized song rows to review.' };
  const { date, service } = items[0];
  if (!isCalendarDate(date) || !service) {
    return { ok: false, reason: 'The import needs an exact date and service before songs can be reviewed.' };
  }
  if (items.some(item => item.date !== date || serviceKey(item.service) !== serviceKey(service))) {
    return { ok: false, reason: 'Review one date and service at a time.' };
  }
  const matches = data.services.filter(item => item.date === date && serviceKey(item.service) === serviceKey(service));
  if (matches.length !== 1) return { ok: false, reason: matches.length ? 'More than one scheduled service matches this date and service.' : 'No scheduled service matches this date and service.' };
  const target = matches[0];
  if (!isUpcoming(target)) return { ok: false, reason: 'This service is already in progress or has passed.' };
  if (planner.setlists[serviceId(target)]?.status === 'sung') return { ok: false, reason: 'This service has already been marked sung.' };
  if (!canEdit(target)) return { ok: false, reason: 'Only the assigned Presider or a song editor can review songs for this service.' };
  const signal = memberSignal();
  const memberUid = session.user?.uid;

  const songs = await catalogSongs();
  if (!songs.length) return { ok: false, reason: 'The song catalog could not be loaded. Try again when you are online.' };
  if (signal.aborted || session.status !== 'verified' || session.user?.uid !== memberUid) return { ok: false, reason: 'Your sign-in changed. Reopen the assistant to review these songs.' };
  const current = data.services.filter(item => item.date === date && serviceKey(item.service) === serviceKey(service));
  if (current.length !== 1 || !isUpcoming(current[0])) return { ok: false, reason: 'The service changed or has started. Check the schedule before reviewing these songs.' };
  if (planner.setlists[serviceId(current[0])]?.status === 'sung' || !canEdit(current[0])) {
    return { ok: false, reason: 'Song editing access for this service changed. Check with a song editor or the assigned Presider.' };
  }
  return { ok: true, review: {
    serviceId: serviceId(current[0]), date: current[0].date, service: current[0].service,
    worship: current[0].worship || 'Service', rows: matchSongImportItems(items, songs)
  } };
}
