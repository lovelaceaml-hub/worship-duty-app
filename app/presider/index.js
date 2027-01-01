/* The Presider song planner, loaded when a presider opens the Presider tab.
   Home walks the presider through Pick, Confirm and Share for their next
   service, or for a list opened from Services, and is the one place songs
   are picked (the Library page was folded into it, Anthony, 2026-12-12);
   Services lists every service; History shows what has been sung. */
import { loadLyrics } from './lyrics.js';
import { defineActions } from '../actions.js';
import { data, ui, session } from '../store.js';
import { notice } from '../ui/banners.js';
import { inMenuZone } from '../ui/gestures.js';
import { replaceMarkup } from '../ui/replace.js';
import { planner, view, SECTIONS } from './state.js';
import { canEdit, canManageSongs } from './access.js';
import { loadSeed, loadPublished, songLine, statsFor } from './catalog.js';
import { missingSongs, signalText } from './cards.js';
import { updateService } from '../services/schedule.js';
import {
  listen, myServices, ensureSetlist, addSong, addSongs, removeSong, moveSong, setSlot, clearSlot, confirmSongs,
  deleteSetlist, addPastDate, removePastEntry
} from './data.js';
import { frame, home, services, history, guided } from './screens.js';
import { serviceId } from '../lib/services.js';
import { todayISO } from '../lib/dates.js';
import { draftOnly } from '../preview.js';
import { celebrate } from '../ui/motion.js';
import { slideTo, LIST } from './glide.js';
import { wireReorder } from './reorder.js';

let root = null, started = false;
const wired = new WeakSet();

const BODIES = { home, services, history };

/* Like the app's redraw, this keeps focus, unsaved fields and scrolling. */
/* A song found in the app's search: Home's Pick list, narrowed to that song
   with who sang it open, whatever step the list was on (Pick is where the
   song list is). */
export function showSong(number, id) {
  const target = guided();
  Object.assign(view, { section: 'home', runsheet: null, slot: null, pick: number, category: 'All', filterOpen: false, ageOpen: id });
  if (target) view.step = { id: target.id, step: 'pick' };
  draw();
}

/* A redraw keeps the member where they were (Anthony, 2026-12-13: tapping
   a song jumped the screen): the page stays at the same height, and Home's
   song list keeps its scroll while it shows the same songs (the search and
   the category are unchanged). A scroll the browser makes a moment later,
   such as for a field taking focus back, is undone too; a move to the top
   on purpose (song-step and the like) is left alone. Always 'instant': the
   page scrolls smoothly by default, which showed the top and slid back. */
let listShows = '';
export function draw() {
  if (!root || !root.isConnected) return;
  const pageTop = window.scrollY;
  // Home stays on the service it shows: one that ends, or a new earlier one,
  // must not swap it while songs are chosen.
  if (view.section === 'home' && !view.guide) {
    const id = guided()?.id || null;
    if (view.held && view.held !== id) { view.step = null; view.slot = null; view.pick = ''; }
    view.held = id;
  }
  const list = root.querySelector(LIST);
  const listTop = list ? list.scrollTop : 0;
  const shows = view.section + '|' + view.pick + '|' + view.category;
  const sameList = shows === listShows;
  listShows = shows;
  replaceMarkup(root, String(frame(BODIES[view.section]())));
  const next = sameList && listTop ? root.querySelector(LIST) : null;
  if (next) next.scrollTop = listTop;
  if (Math.abs(window.scrollY - pageTop) > 1) window.scrollTo({ top: pageTop, behavior: 'instant' });
  const settled = window.scrollY;
  requestAnimationFrame(() => {
    if (window.scrollY !== settled && window.scrollY !== 0 && Math.abs(window.scrollY - pageTop) > 1) window.scrollTo({ top: pageTop, behavior: 'instant' });
  });
}

/* Home plans that list next, from its Pick step. */
function openOnHome(id) {
  view.guide = id;
  view.section = 'home';
  view.step = null;
  view.slot = null;
  view.pick = '';
  view.runsheet = null;
}

function findService(id) { return data.services.find(service => serviceId(service) === id) || null; }

/* Open a service's song list on Home, making the list if needed. */
function openList(id) {
  const service = findService(id);
  const target = planner.setlists[id] || data.setlists[id] || service;
  if (!target || !canEdit(target)) {
    notice(target && target.status === 'sung' ? 'These songs were counted as sung after the service, so they stay as they are.'
      : 'Only the assigned Presider or a song editor can change these songs.', true);
    return false;
  }
  if (!planner.setlists[id] && !data.setlists[id] && service) ensureSetlist(service, 'schedule');
  openOnHome(id);
  return true;
}

/* Add Little Assistant's suggested songs once the song lists have loaded, so
   the list is the one saved, not an empty stand-in. */
function addSuggestion(id, songIds, tries = 0, who = session.member && session.member.memberName) {
  // Signed out or viewing as someone else since: the suggestion is dropped.
  if (!session.member || session.member.memberName !== who) return;
  if (!planner.loaded.setlists || !planner.setlists[id]) {
    if (tries < 40) setTimeout(() => addSuggestion(id, songIds, tries + 1, who), 250);
    else notice('The suggested songs could not be added. Add them on Home.', true);
    return;
  }
  const added = addSongs(id, songIds);
  notice(added ? 'Added ' + added + (added === 1 ? ' song' : ' songs') + ' from Little. Review them, then Confirm songs.'
    : 'Those songs are already on this list.');
  draw();
}

function wireSwipe(element) {
  if (wired.has(element)) return;
  wired.add(element);
  // A drop on the grip of a preparation song saves the new order
  // (moveSong checks that this person may change the list).
  element.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const options = event.target.closest('.svc-options[open]');
    if (!options) return;
    event.preventDefault();
    event.stopPropagation();
    options.open = false;
    options.querySelector('summary').focus();
  });
  element.addEventListener('click', event => {
    const active = element.querySelector('.svc-options[open]');
    if (active && !active.contains(event.target)) active.open = false;
  });
  wireReorder(element, (id, from, to) => { moveSong(id, from, to); draw(); });
  let start = null;
  element.addEventListener('touchstart', event => {
    if (event.touches.length !== 1 || event.target.closest('input, select, textarea, .chips, .planner-sections, .guide-grip')) { start = null; return; }
    start = { x: event.touches[0].clientX, y: event.touches[0].clientY, at: Date.now() };
  }, { passive: true });
  element.addEventListener('touchend', event => {
    if (!start) return;
    const dx = event.changedTouches[0].clientX - start.x, dy = event.changedTouches[0].clientY - start.y, x0 = start.x;
    const quick = Date.now() - start.at < 600;
    start = null;
    if (!quick || Math.abs(dx) < 60 || Math.abs(dx) <= Math.abs(dy) * 1.5) return;
    // A swipe right from the left third opens the menu instead (ui/gestures.js).
    if (dx > 0 && inMenuZone(x0)) return;
    if (view.runsheet) { view.runsheet = null; draw(); return; }
    const next = SECTIONS[SECTIONS.indexOf(view.section) + (dx < 0 ? 1 : -1)];
    if (next) { view.section = next; view.slot = null; draw(); }
  }, { passive: true });
}

/* Back after half an hour away: Home opens on the next service again. */
let awaySince = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { awaySince = Date.now(); return; }
  if (!view.guide && awaySince && Date.now() - awaySince > 30 * 60000) { view.held = null; draw(); }
  awaySince = 0;
});

export function mount(element) {
  root = element;
  view.held = null;
  if (!started) {
    started = true;
    loadSeed();
    loadPublished().then(replaced => { if (replaced) draw(); });
  }
  listen(); // starts once; again after a session ended and stopped it
  wireSwipe(root);
  if (ui.songNav) {
    ui.songNav = false;
    view.runsheet = null;
    view.slot = null;
    const suggestion = ui.songSuggestion;
    ui.songSuggestion = null;
    // A presider's own service opens on Home, at its next step.
    const own = !(suggestion && suggestion.length) && myServices().some(service => serviceId(service) === ui.songService);
    if (own) { view.section = 'home'; view.guide = ui.songService; view.pick = ''; }
    else if (!ui.songService || !openList(ui.songService)) view.section = 'home';
    else if (suggestion && suggestion.length) addSuggestion(ui.songService, suggestion);
    ui.songService = null;
  }
  draw();
}

/* ---- actions ---- */

function downloadHistory() {
  // A cell starting = + - or @ would run as a formula in a spreadsheet: a ' keeps it text.
  const escape = value => {
    const text = /^[=+\-@]/.test(String(value)) ? "'" + value : String(value);
    return /[",\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  };
  const rows = [['songId', 'number', 'title', 'date', 'service', 'by', 'addedByHand'].join(',')];
  planner.songs.forEach(song => (statsFor(song.id).history || []).slice().sort((a, b) => (a.date || '').localeCompare(b.date || ''))
    .forEach(entry => rows.push([song.id, song.number, song.title, entry.date || '', entry.service || '', entry.by || '', entry.backfilled ? 'yes' : 'no'].map(escape).join(','))));
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' }));
  link.download = 'song-history-' + todayISO() + '.csv';
  // Some browsers cancel a download whose link is not on the page or whose
  // address is freed at once.
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

const listOf = el => planner.setlists[el.dataset.id];
const canEditList = el => !!listOf(el) && canEdit(listOf(el));
/* The list a song button works on: each button names it. */
const target = el => el.dataset.list;
const canEditTarget = el => !!target(el) && canEdit(planner.setlists[target(el)]);

/* Move Home to another step; the new step rises in. */
function goTo(id, step) {
  view.step = { id, step };
  view.slot = null;
  view.pick = '';
  view.stepEnter = true;
  setTimeout(() => { view.stepEnter = false; }, 800);
}

/* "Copy for Signal" turns green for a moment, on the button itself so the
   colour change can be seen. */
function copiedOn(el, id) {
  view.copied = id;
  el.classList.add('is-copied');
  el.textContent = '✓ Copied';
  setTimeout(() => { if (view.copied === id) { view.copied = null; draw(); } }, 2000);
}

defineActions({
  'song-section': el => { view.section = el.dataset.section; view.slot = null; view.runsheet = null; view.pick = ''; view.step = null; draw(); },
  'song-guide': el => { view.guide = el.dataset.id; view.step = null; view.slot = null; view.pick = ''; draw(); },
  /* A list opened from Services: back to the member's own next service. */
  'song-guide-close': () => { view.guide = null; view.held = null; view.step = null; view.slot = null; view.pick = ''; draw(); },
  /* The dots pager on Home: the previous or next Presider service. Only a
     tap changes it (Anthony, 2027-01-01): songs are chosen for the one shown. */
  'song-guide-step': el => {
    const mine = myServices();
    const at = mine.findIndex(service => serviceId(service) === (view.guide || view.held));
    const next = mine[Math.max(0, Math.min(mine.length - 1, Math.max(0, at) + Number(el.dataset.step || 0)))];
    if (!next) return;
    view.guide = serviceId(next); view.step = null; view.slot = null; view.pick = ''; draw();
  },
  'song-step': el => { goTo(el.dataset.id, el.dataset.step); draw(); window.scrollTo({ top: 0 }); },
  // The slider glides the list to that song; nothing redraws (glide.js).
  'song-jump': el => slideTo(el),
  'song-pick-search': el => { view.pick = el.value; loadLyrics(draw); draw(); },
  'song-toggle-past': () => { view.showPast = !view.showPast; draw(); },
  'song-toggle-songs': el => { view.songsShown[el.dataset.id] = el.getAttribute('aria-expanded') !== 'true'; draw(); },
  'song-runsheet': el => { view.runsheet = el.dataset.id; draw(); window.scrollTo({ top: 0 }); },
  'song-runsheet-close': () => { view.runsheet = null; draw(); },
  'song-edit': el => { if (openList(el.dataset.id)) { draw(); window.scrollTo({ top: 0 }); } },
  'song-other-open': { allowed: () => !draftOnly && canManageSongs(), run: () => { view.otherDate = true; draw(); } },
  'song-other-date': {
    allowed: () => !draftOnly && canManageSongs(),
    run: form => {
      const values = new FormData(form);
      const service = { date: String(values.get('date')), service: String(values.get('label')), worship: String(values.get('worship')), assignments: {} };
      if (!/^\d{4}-\d{2}-\d{2}$/.test(service.date)) return;
      const scheduled = findService(serviceId(service));
      openOnHome(ensureSetlist(scheduled || service, 'manual', { noService: !scheduled }));
      view.otherDate = false;
      draw();
      window.scrollTo({ top: 0 });
    }
  },
  // The small filter button before Home's search, then a category to show.
  'song-filter': () => { view.filterOpen = !view.filterOpen; draw(); },
  'song-category': el => { view.category = el.dataset.category || 'All'; view.filterOpen = false; draw(); },
  'song-age': el => { view.ageOpen = view.ageOpen === el.dataset.id ? null : el.dataset.id; draw(); },
  'song-add': {
    allowed: el => canEditTarget(el) && !(draftOnly && view.slot === 'choir'),
    run: el => {
      const id = target(el);
      if (view.slot === 'choir') {
        const service = findService(id);
        if (service && !draftOnly) updateService(service, 'choirSong', songLine(el.dataset.id));
        view.slot = null;
      } else if (view.slot) { setSlot(id, view.slot, el.dataset.id); view.slot = null; }
      else addSong(id, el.dataset.id);
      // Home's search starts over for the next song.
      if (el.dataset.list) view.pick = '';
      draw();
    }
  },
  'song-remove': { allowed: canEditTarget, run: el => { removeSong(target(el), Number(el.dataset.index)); draw(); } },
  'song-slot': el => { view.slot = view.slot === el.dataset.slot ? null : el.dataset.slot; draw(); },
  'song-slot-clear': {
    allowed: el => canEditTarget(el) && !(draftOnly && el.dataset.slot === 'choir'),
    run: el => {
      if (el.dataset.slot !== 'choir') clearSlot(target(el), el.dataset.slot);
      else if (findService(target(el))) updateService(findService(target(el)), 'choirSong', '');
      // The X does what Change did: the slot is empty and ready for the next song.
      view.slot = el.dataset.slot;
      draw();
    }
  },
  'song-slot-cancel': () => { view.slot = null; draw(); },
  'song-confirm': {
    allowed: el => !draftOnly && canEditList(el),
    run: el => {
      const missing = missingSongs(listOf(el), findService(el.dataset.id));
      if (missing.length && !confirm(missing.join(' ') + ' Confirm these songs anyway?')) return;
      confirmSongs(el.dataset.id);
      if (el.dataset.flow) goTo(el.dataset.id, el.dataset.flow);
      celebrate('songs-confirmed'); // a short sparkle round a music note (ui/motion.js)
      // The green check draws itself once, on this list only.
      view.justConfirmed = el.dataset.id;
      setTimeout(() => { if (view.justConfirmed === el.dataset.id) view.justConfirmed = null; }, 1200);
      draw();
    }
  },
  'song-delete': {
    allowed: el => !draftOnly && canEditList(el),
    run: el => {
      if (!confirm('Delete this song list? This cannot be undone. Songs already counted as sung keep their count.')) return;
      if (view.held === el.dataset.id) view.held = null;
      if (view.guide === el.dataset.id) { view.guide = null; view.step = null; }
      deleteSetlist(el.dataset.id);
    }
  },
  'song-copy': {
    allowed: el => !draftOnly && !!listOf(el),
    run: el => {
      const text = signalText(listOf(el));
      navigator.clipboard.writeText(text).then(() => el.dataset.flow ? copiedOn(el, el.dataset.id) : notice('Copied. Paste it into Signal.'),
        () => window.prompt('Copy this message:', text));
    }
  },
  'song-download': () => downloadHistory(),
  'song-past-date': { allowed: () => !draftOnly && canManageSongs(), run: el => { view.section = 'history'; view.backfill = { songId: el.dataset.id }; draw(); } },
  'song-past-cancel': () => { view.backfill = null; draw(); },
  'song-past-save': {
    allowed: () => !draftOnly && canManageSongs(),
    run: async form => {
      const values = new FormData(form);
      if (!values.get('song') || !values.get('date')) return;
      const result = await addPastDate(String(values.get('song')), String(values.get('date')));
      if (result === 'saved') { view.backfill = null; notice('Past date saved.'); draw(); }
      else if (result === 'exists') { view.backfill = null; notice('That song is already recorded for that date.', true); draw(); }
    }
  },
  // History's chart and table (Anthony, 2026-12-13).
  'song-history-month': el => { view.historyMonth = el.dataset.month; draw(); },
  'song-history-category': el => {
    const category = el.dataset.category || null;
    view.historyCategory = view.historyCategory === category ? null : category;
    view.historyAll = false;
    draw();
  },
  'song-history-order': el => {
    const [key, dir] = el.value.split(':');
    view.historySort = { key, dir };
    draw();
    document.querySelector('[data-change="song-history-order"]')?.focus({ preventScroll: true });
  },
  'song-history-sort': el => {
    const key = el.dataset.key;
    const was = view.historySort;
    const dir = el.dataset.dir || (was.key === key ? (was.dir === 'asc' ? 'desc' : 'asc') : key === 'times' ? 'desc' : 'asc');
    view.historySort = { key, dir };
    draw();
  },
  'song-history-all': () => { view.historyAll = !view.historyAll; draw(); },
  'song-history-remove': {
    allowed: () => !draftOnly && canManageSongs(),
    run: el => { if (confirm('Remove this date from the song’s history? Its count goes down by one.')) removePastEntry(el.dataset.id, el.dataset.service); }
  }
});
