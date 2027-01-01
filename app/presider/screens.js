/* The planner's sections. */
import { lyricMatch } from './lyrics.js';
import { numberKey, textKey } from './song-import-match.js';
import { html, plural, raw } from '../html.js';
import { data, nameOf } from '../store.js';
import { draftOnly } from '../preview.js';
import { planner, view, SECTIONS, SECTION_NAMES } from './state.js';
import { canEdit, canManageSongs } from './access.js';
import { myServices, current, isConfirmed, changedSinceConfirmed, totalTime, countedSongs } from './data.js';
import { serviceCard, serviceSheet, kindOf, missingSongs, confirmedCheck, songStatus, signalText } from './cards.js';
import { categories, categoryColor, inCategory, songNumber, songLine, minutes, statsFor } from './catalog.js';
import { serviceId, serviceClock, byStart } from '../lib/services.js';
import { shortDate, longDate, todayISO, daysSince, relativeDay, weekdayShort } from '../lib/dates.js';
import { SERVICE_LABELS, WORSHIP_TYPES } from '../config/duties.js';
import { sheepLoading, sheepNotice } from '../ui/sheep-art.js';
import { dotsPager } from '../ui/dots-pager.js';
import { callout, shimmerCard, statsStrip } from '../ui/pieces.js';
import { icon } from '../ui/icons.js';

/* ---- frame ---- */

/* A song editor with no Presider duty coming up works on everyone's lists. */
function editorOnly() { return !myServices().length && canManageSongs(); }

/* Grey icon tiles, drawn in the app's rounded outline style. */
const ICONS = {
  music: '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
  calendar: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M8 3v4M16 3v4M4 10h16"/>',
  low: '<path d="M5 19V9M12 19V13M19 19V5"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
  chart: '<path d="M4 20h16M7 16v-5M12 16V7M17 16v-8"/>',
  download: '<path d="M12 4v11m-4-4 4 4 4-4M5 19h14"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  filter: '<path d="M4 7h16M7 12h10M10 17h4"/>'
};
function tile(name) {
  return html`<span class="icon-tile" aria-hidden="true"><svg viewBox="0 0 24 24">${raw(ICONS[name])}</svg></span>`;
}

const TITLES = { home: 'Songs', services: 'Services', history: 'History' };

/* The service Home plans: one of the member's Presider services, or a list
   opened from Services (a song editor's, Little's suggestion, another date),
   else their next Presider service. service is the scheduled service, or
   null for a list made for a date with none; head is what the title shows. */
export function guided() {
  const mine = myServices();
  const own = mine.find(service => serviceId(service) === view.guide);
  if (own) return { id: view.guide, service: own, head: own, other: false };
  if (view.guide) {
    const service = data.services.find(item => serviceId(item) === view.guide) || null;
    const setlist = planner.setlists[view.guide];
    if (service || setlist) {
      return { id: view.guide, service, other: true,
        head: service || { date: setlist.date, service: setlist.serviceLabel, worship: setlist.worshipType } };
    }
  }
  return mine[0] ? { id: serviceId(mine[0]), service: mine[0], head: mine[0], other: false } : null;
}

/* With more than one Presider service coming up, the dots pager moves
   between them (the "Upcoming as presider" rows still list them all). */
function servicePager(service) {
  const mine = myServices();
  if (mine.length < 2) return '';
  const index = mine.indexOf(service);
  return html`<div class="guide-pager"><span class="guide-pager-text">Service ${index + 1} of ${mine.length}</span>
    ${dotsPager({ act: html`data-act="song-guide-step"`, index, count: mine.length, label: 'Your Presider services', back: 'Previous service', next: 'Next service', countdown: 'presider-guide' })}</div>`;
}

function header() {
  const target = view.section === 'home' ? guided() : null;
  // Home plans one service, so it is the title: "Sat morning", then its date.
  if (target) {
    const service = target.head;
    // Runsheet sits beside the title, so the head is two rows, not three.
    return html`<div class="guide-title-row"><h2 class="planner-title">${weekdayShort(service.date)} ${String(service.service).toLowerCase()}</h2>
        <button type="button" class="link guide-runsheet" data-act="song-runsheet" data-id="${target.id}">Runsheet</button></div>
      <p class="planner-head guide-date"><span>${longDate(service.date)} · ${service.worship}${target.service ? ' · ' + serviceClock(target.service) : ''}</span></p>
      ${target.other ? html`<div class="guide-pager"><button type="button" class="link guide-close" data-act="song-guide-close">Close this list</button></div>` : servicePager(target.service)}`;
  }
  // As on the department board: a title, then one quiet summary line.
  const role = editorOnly() ? 'Song editor' : 'Presider';
  // The summary line shows on Home only; the other sections just have a title.
  return html`<h2 class="planner-title">${TITLES[view.section] || 'Songs'}</h2>
  ${view.section === 'home' ? html`<p class="planner-head"><span class="planner-role">${role}</span></p>` : ''}`;
}

function sections() {
  return html`<nav class="planner-sections" aria-label="Presider sections" data-subnav>
    ${SECTIONS.map(section => html`<button type="button" class="${view.section === section ? 'is-active' : ''}" data-act="song-section"
      data-section="${section}"${view.section === section ? html` aria-current="page"` : ''}>${SECTION_NAMES[section]}</button>`)}
  </nav>`;
}

/* Services and song lists together: every current service on the schedule,
   plus song lists made for other dates. */
function allCurrent() {
  const byId = {};
  data.services.filter(current).forEach(service => { byId[serviceId(service)] = { service, setlist: planner.setlists[serviceId(service)] || null }; });
  Object.values(planner.setlists).forEach(setlist => {
    if (byId[setlist.id] || setlist.status === 'sung' || setlist.date < todayISO()) return;
    byId[setlist.id] = { service: null, setlist };
  });
  const asService = item => item.service || { date: item.setlist.date, service: item.setlist.serviceLabel };
  return Object.values(byId).sort((a, b) => byStart(asService(a), asService(b)));
}

function pastLists() {
  const liveIds = new Set(allCurrent().map(item => (item.setlist || {}).id));
  return Object.values(planner.setlists).filter(setlist => !liveIds.has(setlist.id) && (setlist.status === 'sung' || setlist.date <= todayISO()))
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}

function serviceFor(setlist) { return data.services.find(service => serviceId(service) === setlist.id) || null; }

function pastBlock(list) {
  if (!list.length) return '';
  return html`<div class="center"><button type="button" class="link" data-act="song-toggle-past">${view.showPast ? 'Hide past services' : 'Show ' + list.length + ' past services'}</button></div>
    ${view.showPast ? list.map(setlist => serviceCard(serviceFor(setlist), setlist)) : ''}`;
}

/* ---- Home: Pick, Confirm and Share for one Presider service, one panel at
   a time with no step boxes above it (Anthony, 2026-12-13) ---- */

/* The step a list is on. Members move between steps themselves; until then
   a confirmed list opens on Share and any other on Pick. A list changed
   since (here or from Signal) goes back to Confirm. */
function stepOf(setlist) {
  const chosen = view.step && view.step.id === setlist.id ? view.step.step : null;
  const confirmed = isConfirmed(setlist) && !draftOnly;
  const songs = (setlist.songs || []).length;
  if (chosen === 'share' && !confirmed) return songs ? 'confirm' : 'pick';
  if (chosen === 'confirm' && !songs) return 'pick';
  return chosen || (confirmed ? 'share' : 'pick');
}

/* The song a choir line names, such as "#311 I Repent of My Sin",
   "68 Father ..." or "App 33 ...": the number at its start, matched to the
   song list. A line with another title keeps its own words. */
function choirSongOf(text) {
  const match = /^#?\s*((?:appx?\.?\s*|a)?\d+)(?:\s+(.*))?$/i.exec(String(text || '').trim());
  const wanted = match && numberKey(match[1]);
  const song = wanted && planner.songs.find(item => numberKey(item.number || item.id) === wanted);
  return song && (!match[2] || textKey(song.title).startsWith(textKey(match[2]).slice(0, 8))) ? song : null;
}

/* One Glory, Thanks or Choir slot, laid out like the Preparation songs
   header (Anthony, 2026-12-19): the short label ("Glory", "Thanks",
   "Choir") with the song on the same line, its number, title and time,
   then the remove button. The X takes the song off and starts choosing a
   new one, so there is no Change button. An empty slot shows "Not chosen"
   with Pick (or Choosing while it is the slot being filled). A choir song
   is text on the service, such as "#311 I Repent of My Sin". */
function slotLine(slot, setlist, service) {
  const text = slot === 'choir' ? (service && service.choirSong) || '' : songLine(setlist[slot + 'Song']);
  const song = slot === 'choir' ? choirSongOf(text) : planner.songById[setlist[slot + 'Song']] || null;
  const active = view.slot === slot;
  const fixed = slot === 'choir' && (draftOnly || !service);
  const name = song ? song.title : text;
  if (text) {
    return html`<div class="guide-slot is-${slot} is-filled">
      <span class="guide-slot-text"><span class="guide-label">${SLOT_NAMES[slot]}</span>
        <span class="guide-slot-song"><span class="num">${song ? songNumber(song) : ''}</span><span class="guide-song" tabindex="0" title="${name}">${name}</span><span class="time">${song ? minutes(song.durationSec) : ''}</span></span></span>
      ${fixed ? html`<span class="guide-slot-clear is-fixed" aria-hidden="true"></span>` : html`<button type="button" class="icon-button guide-slot-clear" data-act="song-slot-clear" data-slot="${slot}" data-list="${setlist.id}" aria-label="Remove the ${SLOT_NAMES[slot]} song and choose another">&times;</button>`}
    </div>`;
  }
  return html`<div class="guide-slot is-${slot}${active ? ' is-active' : ''}">
    <span class="guide-slot-text"><span class="guide-label">${SLOT_NAMES[slot]}</span>
      <span class="guide-song is-empty">Not chosen</span></span>
    ${fixed ? '' : html`<button type="button" class="guide-pick" data-act="song-slot" data-slot="${slot}" aria-pressed="${active}"
      aria-label="${(active ? 'Choosing the ' : 'Pick the ') + SLOT_NAMES[slot] + ' song'}">${active ? 'Choosing' : 'Pick'}</button>`}
  </div>`;
}

/* How long since a song was sung, as a small circle with how many times
   (Anthony, 2026-12-12): red within 10 days, yellow within 31, grey after
   that, an empty ring when never sung. In the Pick list it is a button that
   opens who sang it and when, kept compact. */
function ageClass(stats) {
  if (!stats.lastSung || !stats.timesSung) return 'is-never';
  const days = daysSince(stats.lastSung);
  return days <= 10 ? 'is-red' : days <= 31 ? 'is-yellow' : 'is-grey';
}
function ageWords(stats) {
  return stats.timesSung ? 'Sung ' + plural(stats.timesSung, 'time') + ', last ' + relativeDay(stats.lastSung) : 'Never sung';
}
function ageDot(song, tappable = false) {
  const stats = statsFor(song.id);
  const inner = stats.timesSung || '';
  return tappable
    ? html`<button type="button" class="age-dot ${ageClass(stats)}" data-act="song-age" data-id="${song.id}" aria-expanded="${view.ageOpen === song.id}" aria-label="${ageWords(stats)}. Who sang it">${inner}</button>`
    : html`<span class="age-dot ${ageClass(stats)}" title="${ageWords(stats)}"><span aria-hidden="true">${inner}</span><span class="sr-only">${ageWords(stats)}</span></span>`;
}
function ageDetail(song) {
  const history = (statsFor(song.id).history || []).slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  // A song editor can correct the count here, as on the old Library page.
  const manage = canManageSongs() && !draftOnly;
  const addPast = manage ? html`<button type="button" class="link small age-add" data-act="song-past-date" data-id="${song.id}">Add a past date</button>` : '';
  if (!history.length) return html`<p class="age-detail is-empty">Never sung.${addPast}</p>`;
  return html`<ul class="age-detail${manage ? ' can-manage' : ''}">${history.map(entry => {
    const list = planner.setlists[entry.service];
    const label = String(entry.service || '').split('_')[1] || '';
    const where = list ? list.serviceLabel || list.worshipType || '' : label.charAt(0).toUpperCase() + label.slice(1);
    const day = entry.date ? new Date(entry.date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: entry.date.slice(0, 4) === todayISO().slice(0, 4) ? undefined : '2-digit' }) : '';
    return html`<li><span>${day}</span><span>${where}</span><span>${entry.by ? nameOf(entry.by) : ''}</span>${manage
      ? html`<button type="button" class="link danger small" data-act="song-history-remove" data-id="${song.id}" data-service="${entry.service}" aria-label="Remove ${day} from ${song.title}">Remove</button>` : ''}</li>`;
  })}${addPast ? html`<li class="age-add-row">${addPast}</li>` : ''}</ul>`;
}

/* The slider over the whole list (glide.js): one step per song, so the list
   glides as it slides. A mark where each hundred starts, then Appendix,
   placed where that song sits along the track; a drag catches on each. */
function jumpMark(song) {
  if (/^appx/i.test(song.id) || /appendix/i.test(song.category || '')) return 'appx';
  const number = parseInt(song.number, 10);
  return Number.isFinite(number) ? String(Math.floor((number - 1) / 100)) : null;
}
function jumpStops() {
  const seen = new Set();
  return planner.songs.flatMap((song, index) => {
    const mark = jumpMark(song);
    if (mark === null || seen.has(mark)) return [];
    seen.add(mark);
    return [{ mark, index }];
  });
}
function jumpSlider() {
  if (view.pick.trim() || view.category !== 'All') return '';
  const stops = jumpStops();
  const last = planner.songs.length - 1;
  if (stops.length < 2 || last < 1) return '';
  const label = mark => mark === 'appx' ? 'Appx' : String(Number(mark) * 100 + 1);
  return html`<div class="guide-jump">
    <input type="range" min="0" max="${last}" step="1" value="0" data-input="song-jump" data-stops="${stops.map(stop => stop.index).join(',')}"
      aria-label="Slide through the songs" aria-valuetext="From ${songNumber(planner.songs[0])}">
    <div class="guide-jump-marks" aria-hidden="true">${stops.map(stop => html`<span style="--at: ${(stop.index / last).toFixed(4)}">${label(stop.mark)}</span>`)}</div>
  </div>`;
}

/* The small filter button before the search: it shows the song categories
   to narrow the list to (Anthony, 2026-12-12). Filled while one is chosen. */
function filterButton() {
  const on = view.category !== 'All';
  return html`<button type="button" class="guide-filter${on ? ' is-on' : ''}" data-act="song-filter" aria-expanded="${view.filterOpen}"
    aria-label="${on ? 'Song category: ' + view.category + '. Change it' : 'Filter by song category'}"><svg viewBox="0 0 24 24" aria-hidden="true">${raw(ICONS.filter)}</svg></button>`;
}
function filterChoices() {
  if (view.filterOpen) {
    return html`<div class="chips scroll-x edge-fade guide-filter-choices" role="group" aria-label="Song category">${['All', 'Appendix'].concat(categories()).map(category => html`<button type="button"
      class="chip${view.category === category ? ' is-active' : ''}" data-act="song-category" data-category="${category}" aria-pressed="${view.category === category}">${category}</button>`)}</div>`;
  }
  if (view.category === 'All') return '';
  return html`<p class="guide-filter-on">${view.category === 'Appendix' ? 'Appendix' : view.category} songs only
    <button type="button" class="link" data-act="song-category" data-category="All">Show all</button></p>`;
}

/* The search, the filter and the slider, then the whole song list, or the
   songs that match "Number, title or lyrics" in the category chosen. Each
   song shows its length and how often it was sung. With a list, a tap adds
   the song to the slot being chosen, and the songs already on the list glow
   instead of carrying a tag (Anthony, 2026-12-12). Without one the list is
   for looking only. */
function songFinder(setlist) {
  const label = !setlist ? 'Find a song' : 'Find a ' + (view.slot ? SLOT_NAMES[view.slot] + ' song' : 'preparation song');
  return html`<div class="guide-search-row">${filterButton()}
      <input type="search" class="guide-search" data-input="song-pick-search" value="${view.pick}" placeholder="Number, title or lyrics"
        aria-label="${label}" autocomplete="off"></div>
    ${filterChoices()}
    ${jumpSlider()}
    <div class="guide-results">${results(setlist)}</div>`;
}

function results(setlist) {
  const query = view.pick.trim().toLowerCase();
  const pool = planner.songs.filter(song => inCategory(song, view.category));
  const byNumber = query ? pool.filter(song => songNumber(song).toLowerCase().startsWith(query) || String(song.number).toLowerCase().startsWith(query)) : pool;
  const byTitle = query ? pool.filter(song => !byNumber.includes(song) && song.title.toLowerCase().includes(query)) : [];
  // Then songs whose lyrics have the words, with those words shown.
  const lines = {};
  const byLyrics = query.length >= 3 ? pool.filter(song => !byNumber.includes(song) && !byTitle.includes(song) && (lines[song.id] = lyricMatch(song.id, query))) : [];
  const found = byNumber.concat(byTitle, byLyrics);
  if (!found.length) return html`<p class="hint guide-hint">No songs match.</p>`;
  const target = view.slot ? SLOT_NAMES[view.slot] + ' song' : 'preparation song';
  return found.map(song => {
    const title = html`<span class="num">${songNumber(song)}</span>
      <span class="title">${song.title}${lines[song.id] ? html`<span class="guide-lyric">${lines[song.id]}</span>` : ''}</span><span class="time">${minutes(song.durationSec)}</span>`;
    const detail = view.ageOpen === song.id ? ageDetail(song) : '';
    if (!setlist) return html`<div class="guide-hit"><div class="guide-result is-static">${title}</div>${ageDot(song, true)}${detail}</div>`;
    const used = song.id === setlist.glorySong ? 'Glory' : song.id === setlist.thanksSong ? 'Thanks' : (setlist.songs || []).includes(song.id) ? 'preparation' : '';
    return html`<div class="guide-hit${used ? ' is-picked' : ''}"><button type="button" class="guide-result" data-act="song-add" data-id="${song.id}" data-list="${setlist.id}"><span class="sr-only">${(used ? 'Chosen as a ' + used + ' song. ' : '') + (view.slot ? 'Use' : 'Add') + ' as the ' + target + ': '}</span>${title}</button>
      ${ageDot(song, true)}${detail}</div>`;
  });
}

function pickStep(setlist, service) {
  const kind = kindOf(setlist, service);
  const prep = (setlist.songs || []).map((id, index) => ({ id, index })).filter(item => item.id !== setlist.glorySong && item.id !== setlist.thanksSong);
  const choosing = !view.slot;
  // How long the preparation songs take together; Glory and Thanks are not counted.
  const total = prep.length ? html`<span class="guide-prep-total">${plural(prep.length, 'song')} · ${minutes(totalTime(setlist))}</span>` : '';
  return html`<section class="card guide-slots">
      <div class="guide-slot${choosing ? ' is-active' : ''}">
        <span class="guide-slot-text"><span class="guide-label">Preparation songs</span>
          ${prep.length ? total : html`<span class="guide-song is-empty">None yet</span>`}</span>
        <button type="button" class="guide-pick" data-act="song-slot-cancel" aria-pressed="${choosing}"
          aria-label="${choosing ? 'Choosing preparation songs' : 'Pick preparation songs'}">${choosing ? 'Choosing' : prep.length ? 'Add' : 'Pick'}</button>
        ${prep.length ? html`<ol class="guide-prep${prep.length > 1 ? ' can-reorder' : ''}">${prep.map((item, position) => {
          const song = planner.songById[item.id];
          const name = song ? song.title : item.id;
          // Drag the grip to change the order the songs are sung in; with
          // the keyboard, the up and down arrow keys on it (reorder.js).
          const grip = prep.length < 2 ? '' : html`<button type="button" class="guide-grip" data-no-swipe data-list="${setlist.id}" data-index="${item.index}"
            aria-label="Reorder ${name}, number ${position + 1} of ${prep.length}. Tap to choose a position, drag, or press the up or down arrow">${icon('grip')}</button>`;
          return html`<li data-index="${item.index}">${grip}<span class="num">${song ? songNumber(song) : ''}</span><span class="guide-song" tabindex="0" title="${name}">${name}</span><span class="time">${song ? minutes(song.durationSec) : ''}</span>
            <button type="button" class="icon-button" data-act="song-remove" data-index="${item.index}" data-list="${setlist.id}" aria-label="Remove ${name}">&times;</button></li>`;
        })}</ol>` : ''}
      </div>
      ${slotLine('glory', setlist, service)}
      ${kind.thanks || setlist.thanksSong ? slotLine('thanks', setlist, service) : ''}
      ${kind.choir ? slotLine('choir', setlist, service) : ''}
    </section>
    ${songFinder(setlist)}
    <button type="button" class="primary guide-next" data-act="song-step" data-id="${setlist.id}" data-step="confirm"${(setlist.songs || []).length ? '' : ' disabled'}>Review songs</button>`;
}

function confirmStep(setlist, service) {
  const missing = missingSongs(setlist, service);
  const counted = countedSongs(setlist).length;
  return html`<section class="card guide-review">
      <h3 class="card-subtitle">Your songs</h3>
      ${serviceSheet(setlist, service)}
      <p class="hint guide-total">${plural(counted, 'song')} · ${minutes(totalTime(setlist))}</p>
      ${missing.length ? html`<p class="guide-missing">${missing.join(' ')}</p>` : ''}
    </section>
    ${draftOnly ? callout('Draft only. Songs are not confirmed or shared in this preview.', { role: 'status' }) : ''}
    <div class="guide-actions">
      <button type="button" class="ghost" data-act="song-step" data-id="${setlist.id}" data-step="pick">Back</button>
      ${draftOnly ? '' : html`<button type="button" class="primary" data-act="song-confirm" data-id="${setlist.id}" data-flow="share">${changedSinceConfirmed(setlist) ? 'Confirm again' : 'Confirm songs'}</button>`}
    </div>`;
}

function shareStep(setlist) {
  const copied = view.copied === setlist.id;
  return html`<p class="guide-confirmed">${confirmedCheck(setlist.id)}Songs confirmed${setlist.confirmedBy ? ' by ' + nameOf(setlist.confirmedBy) : ''}</p>
    <section class="card guide-message"><h3 class="card-subtitle">Message preview</h3>
      <div class="guide-preview">${signalText(setlist)}</div></section>
    <button type="button" class="primary guide-copy${copied ? ' is-copied' : ''}" data-act="song-copy" data-id="${setlist.id}" data-flow="share">${copied ? '✓ Copied' : 'Copy for Signal'}</button>
    <div class="center"><button type="button" class="link guide-edit" data-act="song-step" data-id="${setlist.id}" data-step="pick">Edit songs</button></div>`;
}

/* Every Presider duty coming up, the one being planned marked. */
function upcomingRows(currentId) {
  if (!myServices().length) return '';
  return html`<section class="guide-upcoming"><h3 class="section-heading">Upcoming as presider</h3>
    <div class="card guide-rows">${myServices().map(service => {
      const id = serviceId(service);
      const here = id === currentId;
      return html`<button type="button" class="guide-row${here ? ' is-current' : ''}" data-act="song-guide" data-id="${id}"${here ? html` aria-current="true"` : ''}>
        <span class="guide-when">${shortDate(service.date)} · ${service.service}<span class="guide-clock">${serviceClock(service)}</span></span>
        <span class="guide-status">${songStatus(planner.setlists[id])[1]}</span></button>`;
    })}</div></section>`;
}

/* No Presider duty coming up: say so, and keep every song below to look
   through, with its length and how often it was sung. */
function noDuty() {
  return html`${shimmerCard({
    icon: 'calendar',
    title: 'No Presider duty coming up',
    body: 'When you are scheduled to preside, you pick, confirm and share your songs here. Every song is below to look through.',
    action: canManageSongs() ? html`<button type="button" class="primary" data-act="song-section" data-section="services">Songs for every service</button>` : null,
    className: 'guide-empty'
  })}
  <section class="guide-browse" aria-label="Songs">${songFinder(null)}</section>`;
}

export function home() {
  const target = guided();
  const loading = !data.services.length || !planner.loaded.setlists;
  if (!target) return loading ? sheepLoading('Loading the schedule…') : noDuty();
  const { id, service } = target;
  const setlist = planner.setlists[id];
  if (!setlist) return html`<p class="empty">Opening your song list…</p>${upcomingRows(id)}`;
  if (!canEdit(setlist)) {
    return html`<section class="card"><p class="hint">These songs were counted as sung after the service, so they stay as they are.</p>
      ${serviceSheet(setlist, service)}</section>${upcomingRows(id)}`;
  }
  const step = stepOf(setlist);
  return html`<div class="guide${view.stepEnter ? ' is-entering' : ''}" data-step="${step}">
      <div class="guide-panel">${step === 'pick' ? pickStep(setlist, service) : step === 'confirm' ? confirmStep(setlist, service) : shareStep(setlist)}</div>
    </div>
    ${upcomingRows(id)}`;
}

const SLOT_NAMES = { glory: 'Glory', thanks: 'Thanks', choir: 'Choir' };

/* ---- Services ---- */

/* A song editor can start songs for a date with no list yet; it opens on Home. */
function otherDate() {
  if (!canManageSongs()) return '';
  return html`<section class="card guide-other-date">
    ${view.otherDate ? html`<h3 class="card-subtitle">${tile('calendar')}Another date</h3>` : ''}
    ${view.otherDate
      ? html`<form class="inline-form" data-act="song-other-date">
          <input type="date" name="date" value="${todayISO()}" aria-label="Date" required>
          <select name="worship" aria-label="Worship">${WORSHIP_TYPES.map(type => html`<option>${type}</option>`)}</select>
          <select name="label" aria-label="Service">${SERVICE_LABELS.map(label => html`<option${label === 'Morning' ? ' selected' : ''}>${label}</option>`)}</select>
          <button type="submit" class="primary">Start</button>
        </form>`
      : html`<button type="button" class="link" data-act="song-other-open">${tile('calendar')}Plan another date</button>`}
  </section>`;
}

export function services() {
  const items = allCurrent();
  return html`${otherDate()}<h3 class="section-heading">Coming up</h3>
    ${items.length ? items.map(item => serviceCard(item.service, item.setlist)) : sheepNotice('No services coming up.')}
    ${pastBlock(pastLists())}`;
}

/* ---- History ---- */

/* History, analytical and data driven (Anthony, 2026-12-13): the headline
   numbers count up, a chart of songs sung each month (tap a month to read
   it), categories as bars (tap one to narrow the table), and a table of
   every song that sorts by any column. Bars grow in once per visit; under
   Reduce Motion nothing moves. */
const MONTHS = 12;
const TABLE_ROWS = 15;
const PRESETS = [['times', 'asc', 'Sung least'], ['last', 'asc', 'Longest since'], ['times', 'desc', 'Most sung']];

function monthKey(date) { return String(date || '').slice(0, 7); }
function monthName(key, long = false) {
  const [year, month] = key.split('-').map(Number);
  return new Date(year, month - 1, 15).toLocaleDateString('en-US', long ? { month: 'long', year: 'numeric' } : { month: 'short' });
}
function recentMonths(today = todayISO()) {
  const [year, month] = today.split('-').map(Number);
  return Array.from({ length: MONTHS }, (_, index) => {
    const at = new Date(year, month - 1 - (MONTHS - 1 - index), 15);
    return at.getFullYear() + '-' + String(at.getMonth() + 1).padStart(2, '0');
  });
}

/* Every time a song was sung: { song, date, service }. A past date added by
   hand carries its own per-song key (song-lib.js backfillServiceId), not a
   service, so those count as one service per date. */
function singings() {
  return planner.songs.flatMap(song => (statsFor(song.id).history || []).filter(entry => entry.date).map(entry => ({
    song, date: entry.date,
    service: entry.backfilled || /^backfill-/.test(entry.service || '') ? 'added:' + entry.date : entry.service || entry.date
  })));
}

function monthChart(all) {
  const months = recentMonths();
  const byMonth = Object.fromEntries(months.map(key => [key, []]));
  all.forEach(item => { const key = monthKey(item.date); if (byMonth[key]) byMonth[key].push(item); });
  const most = Math.max(1, ...months.map(key => byMonth[key].length));
  const withData = months.filter(key => byMonth[key].length);
  const picked = months.includes(view.historyMonth) ? view.historyMonth : withData[withData.length - 1] || months[months.length - 1];
  const items = byMonth[picked];
  const services = new Set(items.map(item => item.service)).size;
  const counts = {};
  items.forEach(item => { counts[item.song.id] = (counts[item.song.id] || 0) + 1; });
  const top = Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], undefined, { numeric: true })).slice(0, 3);
  const total = all.length;
  return html`<section class="card hist-card"><h3 class="card-subtitle">${tile('chart')}Songs by month</h3>
    <div class="hist-months" data-sweep="months:${total}:${months[0]}" role="group" aria-label="Songs sung in the last ${MONTHS} months">${months.map((key, index) => {
      const count = byMonth[key].length;
      return html`<button type="button" class="hist-month${key === picked ? ' is-picked' : ''}" data-act="song-history-month" data-month="${key}" aria-pressed="${key === picked}"
        aria-label="${count} ${monthName(key).charAt(0)} · ${monthName(key, true)}, ${plural(count, 'song')} sung" style="--h: ${(count / most).toFixed(3)}; --i: ${index}">
        <span class="hist-month-value" aria-hidden="true">${count}</span>
        <span class="hist-month-bar" aria-hidden="true"></span><span class="hist-month-name" aria-hidden="true">${monthName(key).charAt(0)}</span></button>`;
    })}</div>
    <div class="hist-readout" aria-live="polite">
      <p class="hist-readout-head"><strong>${monthName(picked, true)}</strong><span>${plural(items.length, 'song')} sung · ${plural(services, 'service')}</span></p>
      ${top.length ? html`<ol class="hist-top">${top.map(([id, count]) => {
        const song = planner.songById[id];
        return html`<li><span class="num">${song ? songNumber(song) : id}</span><span class="title">${song ? song.title : id}</span><span class="times">${count}×</span></li>`;
      })}</ol>` : html`<p class="hint">No songs were counted this month.</p>`}
    </div></section>`;
}

function categoryChart() {
  const rows = categories().map(category => {
    const songs = planner.songs.filter(song => song.category === category);
    const sung = songs.filter(song => statsFor(song.id).timesSung > 0).length;
    const times = songs.reduce((sum, song) => sum + statsFor(song.id).timesSung, 0);
    return { category, sung, total: songs.length, times };
  });
  return html`<section class="card hist-card"><h3 class="card-subtitle">${tile('low')}Songs by category</h3>
    <p class="hint">Select a category to filter the list.</p>
    <div class="hist-cats" data-sweep="cats:${rows.map(row => row.sung).join('.')}">${rows.map(row => {
      const share = row.total ? row.sung / row.total : 0;
      const on = view.historyCategory === row.category;
      return html`<button type="button" class="hist-cat${on ? ' is-picked' : ''}" data-act="song-history-category" data-category="${row.category}" aria-pressed="${on}"
        style="--w: ${share.toFixed(3)}; --c: ${categoryColor(row.category)}">
        <span class="hist-cat-name"><span class="dot" aria-hidden="true"></span><span>${row.category}</span></span>
        <span class="hist-cat-track" aria-hidden="true"><span></span></span>
        <span class="hist-cat-figure"><strong>${Math.round(share * 100)}%</strong> ${row.sung} of ${row.total}</span></button>`;
    })}</div></section>`;
}

function songTable() {
  const { key, dir } = view.historySort;
  const byNumber = (a, b) => String(a.number).localeCompare(String(b.number), undefined, { numeric: true });
  const pool = planner.songs.filter(song => !view.historyCategory || song.category === view.historyCategory);
  const sign = dir === 'desc' ? -1 : 1;
  // Never sung has no date, so it goes last when sorting by the last time sung.
  const lastOf = song => statsFor(song.id).lastSung || '';
  const compare = {
    times: (a, b) => sign * (statsFor(a.id).timesSung - statsFor(b.id).timesSung) || byNumber(a, b),
    last: (a, b) => (!lastOf(a) - !lastOf(b)) || sign * lastOf(a).localeCompare(lastOf(b)) || byNumber(a, b),
    number: (a, b) => sign * byNumber(a, b)
  }[key];
  const sorted = pool.slice().sort(compare);
  const shown = view.historyAll ? sorted : sorted.slice(0, TABLE_ROWS);
  const most = Math.max(1, ...pool.map(song => statsFor(song.id).timesSung));
  const never = pool.filter(song => !statsFor(song.id).timesSung).length;
  const header = (name, label, className = '') => {
    const on = key === name;
    const sort = on ? (dir === 'asc' ? 'ascending' : 'descending') : 'none';
    return html`<th scope="col" class="${className}" aria-sort="${sort}"><button type="button" class="hist-sort${on ? ' is-on' : ''}" data-act="song-history-sort" data-key="${name}">${label}<span class="hist-arrow" aria-hidden="true">${on ? (dir === 'asc' ? '↑' : '↓') : ''}</span></button></th>`;
  };
  return html`<section class="card hist-card"><h3 class="card-subtitle">${tile('clock')}Every song</h3>
    <label class="hist-select"><span>Sort by</span>
      <select data-change="song-history-order">${[...PRESETS, ['last', 'desc', 'Most recent'], ['number', 'asc', 'Number ↑'], ['number', 'desc', 'Number ↓']].map(([name, way, label]) =>
        html`<option value="${name}:${way}"${key === name && dir === way ? ' selected' : ''}>${label}</option>`)}</select>
    </label>
    <div class="chips hist-presets" role="group" aria-label="Sort the songs">${PRESETS.map(([name, way, label]) => {
      const on = key === name && dir === way;
      return html`<button type="button" class="chip${on ? ' is-active' : ''}" data-act="song-history-sort" data-key="${name}" data-dir="${way}" aria-pressed="${on}">${label}</button>`;
    })}</div>
    ${view.historyCategory ? html`<p class="guide-filter-on">${view.historyCategory} songs only
      <button type="button" class="link" data-act="song-history-category" data-category="">Show all</button></p>` : ''}
    ${never ? html`<p class="hint">${plural(never, 'song has', 'songs have')} never been sung${key === 'last' ? ', so they come last' : ''}.</p>` : ''}
    <table class="hist-table">
      <thead><tr>${header('number', '#', 'hist-num')}<th scope="col">Song</th>${header('times', 'Sung', 'hist-times')}${header('last', 'Last', 'hist-last')}</tr></thead>
      <tbody>${shown.map(song => {
        const stats = statsFor(song.id);
        return html`<tr class="song-row-data${stats.timesSung ? '' : ' is-unsung'}"><td class="num">${songNumber(song)}</td>
          <td class="title"><span class="dot" style="background: ${categoryColor(song.category)}" aria-hidden="true"></span><span>${song.title}</span></td>
          <td class="times"><span class="hist-spark" style="--w: ${(stats.timesSung / most).toFixed(3)}" aria-hidden="true"></span><span>${stats.timesSung}×</span></td>
          <td class="time">${relativeDay(stats.lastSung)}</td></tr>`;
      })}</tbody>
    </table>
    ${sorted.length > TABLE_ROWS ? html`<button type="button" class="link hist-more" data-act="song-history-all">${view.historyAll ? 'Show fewer' : 'Show all ' + sorted.length}</button>` : ''}
  </section>`;
}

export function history() {
  const all = singings();
  const sungBefore = planner.songs.filter(song => statsFor(song.id).timesSung > 0).length;
  const services = new Set(all.map(item => item.service)).size;
  const total = planner.songs.reduce((sum, song) => sum + statsFor(song.id).timesSung, 0);
  const share = planner.songs.length ? Math.round(sungBefore / planner.songs.length * 100) : 0;
  const backfill = view.backfill;
  return html`
    ${statsStrip([
      { value: planner.songs.length, label: 'Songs' },
      { value: share, unit: '%', label: 'Sung' },
      { value: planner.songs.length - sungBefore, label: 'Never sung' },
      { value: total, label: 'Times sung' },
      { value: services, label: 'Services' }
    ], { label: 'Song numbers' })}
    ${monthChart(all)}
    ${categoryChart()}
    ${songTable()}
    <section class="card"><h3 class="card-subtitle">${tile('download')}Download</h3>
      <p class="hint">Every date each song was sung, as a spreadsheet file.</p>
      <button type="button" class="ghost small" data-act="song-download">Download history (CSV)</button></section>
    ${canManageSongs() && !draftOnly ? html`<section class="card"><h3 class="card-subtitle">${tile('plus')}Add a past date</h3>
      <p class="hint">Record a song that was sung before this app was used. You can remove it later: on Home, tap that song’s sung count.</p>
      ${backfill ? html`<form class="inline-form" data-act="song-past-save">
          <select name="song" aria-label="Song" required><option value="">Choose a song</option>
            ${planner.songs.map(song => html`<option value="${song.id}"${song.id === backfill.songId ? ' selected' : ''}>${song.number} · ${song.title}</option>`)}</select>
          <input type="date" name="date" max="${todayISO()}" aria-label="Date sung" required>
          <button type="submit" class="primary small">Save</button>
          <button type="button" class="link" data-act="song-past-cancel">Cancel</button>
        </form>`
        : html`<button type="button" class="ghost small" data-act="song-past-date" data-id="">Add a past date</button>`}
    </section>` : ''}`;
}

/* ---- Runsheet: today's service, full screen ---- */

function runsheet() {
  const setlist = planner.setlists[view.runsheet];
  const service = data.services.find(item => serviceId(item) === view.runsheet);
  if (!setlist && !service) { view.runsheet = null; return home(); }
  const date = (service || setlist).date;
  return html`<section class="runsheet">
    ${draftOnly ? callout('Song choices here stay in this preview as drafts. Reloading clears them.', { role: 'status' }) : ''}
    <div class="runsheet-head"><h2>${(setlist && setlist.worshipType) || service.worship} · ${(setlist && setlist.serviceLabel) || service.service}</h2>
      <button type="button" class="ghost small" data-act="song-runsheet-close">Close</button></div>
    <p class="hint">${longDate(date)}</p>
    <div class="card">${serviceSheet(setlist, service)}</div>
  </section>`;
}

export function frame(body) {
  if (view.runsheet) return runsheet();
  return html`${header()}${draftOnly ? callout('Song choices here stay in this preview as drafts. Reloading clears them.', { role: 'status' }) : ''}${sections()}<div class="planner-body">${body}</div>`;
}
