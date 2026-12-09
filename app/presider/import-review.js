/* Read-only bridge from an assistant song import to the Presider planner.
   It resolves an exact scheduled service and checks that the current member
   may edit songs before exposing catalog matches. It never opens a setlist. */
import { data, session } from '../store.js';
import { canEdit } from './access.js';
import { planner } from './state.js';
import { loadSeed, loadPublished } from './catalog.js';
import { matchSongImportItems } from './song-import-match.js';
import { serviceId, isUpcoming } from '../lib/services.js';

let seedLoading;

function loadSongSeed() {
  if (window.SONG_SEED?.songs?.length) return Promise.resolve();
  if (!seedLoading) seedLoading = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = new URL('../../song-seed.js?v=DEV', import.meta.url).href;
    script.onload = resolve;
    script.onerror = () => { seedLoading = null; reject(new Error('The song catalog could not be loaded.')); };
    document.head.appendChild(script);
  });
  return seedLoading;
}

const serviceKey = value => {
  const key = String(value || '').trim().toLowerCase().replace(/\s+service$/, '');
  return ({ m: 'morning', a: 'afternoon', e: 'evening' })[key] || key;
};

export async function prepareSongImportReview(items) {
  if (!Array.isArray(items) || !items.length) return { ok: false, reason: 'There are no recognized song rows to review.' };
  const { date, service } = items[0];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) || !service) {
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
  const memberUid = session.user?.uid;

  try {
    await loadSongSeed();
    loadSeed();
    await loadPublished();
  } catch (_error) {
    if (!window.SONG_SEED?.songs?.length) return { ok: false, reason: 'The song catalog could not be loaded. Try again when you are online.' };
    loadSeed();
  }
  if (session.status !== 'verified' || session.user?.uid !== memberUid) return { ok: false, reason: 'Your sign-in changed. Reopen the assistant to review these songs.' };
  const current = data.services.filter(item => item.date === date && serviceKey(item.service) === serviceKey(service));
  if (current.length !== 1 || !isUpcoming(current[0])) return { ok: false, reason: 'The service changed or has started. Check the schedule before reviewing these songs.' };
  if (planner.setlists[serviceId(current[0])]?.status === 'sung' || !canEdit(current[0])) {
    return { ok: false, reason: 'Song editing access for this service changed. Check with a song editor or the assigned Presider.' };
  }
  const songs = planner.songs.length ? planner.songs : (window.SONG_SEED?.songs || []);
  return { ok: true, review: {
    serviceId: serviceId(current[0]), date: current[0].date, service: current[0].service,
    worship: current[0].worship || 'Service', rows: matchSongImportItems(items, songs)
  } };
}

