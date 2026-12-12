/* The planner's sections. */
import { lyricMatch } from './lyrics.js';
import { html, plural, raw } from '../html.js';
import { data, nameOf } from '../store.js';
import { draftOnly } from '../preview.js';
import { planner, view, SECTIONS, SECTION_NAMES, SORTS, RECENT_DAYS } from './state.js';
import { canEdit, canManageSongs } from './access.js';
import { myServices, current, isConfirmed, changedSinceConfirmed, totalTime, countedSongs } from './data.js';
import { serviceCard, serviceSheet, kindOf, missingSongs, confirmedCheck, songStatus, signalText } from './cards.js';
import { filteredSongs, pages, categories, categoryColor, songNumber, songLine, minutes, statsFor } from './catalog.js';
import { serviceId, serviceClock, byStart } from '../lib/services.js';
import { shortDate, longDate, dayBadge, todayISO, daysSince, relativeDay, weekdayShort } from '../lib/dates.js';
import { SERVICE_LABELS, WORSHIP_TYPES } from '../config/duties.js';
import { sheepLoading } from '../ui/sheep-art.js';
import { dotsPager } from '../ui/dots-pager.js';
import { numberedSteps, callout, shimmerCard } from '../ui/pieces.js';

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
  plus: '<path d="M12 5v14M5 12h14"/>'
};
function tile(name) {
  return html`<span class="icon-tile" aria-hidden="true"><svg viewBox="0 0 24 24">${raw(ICONS[name])}</svg></span>`;
}

const TITLES = { home: 'Songs', library: 'Library', services: 'Services', history: 'History' };

/* The Presider service Home plans: the one the member chose below, else
   their next one. */
function guided() {
  const mine = myServices();
  return mine.find(service => serviceId(service) === view.guide) || mine[0] || null;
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
  const service = view.section === 'home' ? guided() : null;
  // Home plans one service, so it is the title: "Sat morning", then its date.
  if (service) {
    // Runsheet sits beside the title, so the head is two rows, not three.
    return html`<div class="guide-title-row"><h2 class="planner-title">${weekdayShort(service.date)} ${String(service.service).toLowerCase()}</h2>
        <button type="button" class="link guide-runsheet" data-act="song-runsheet" data-id="${serviceId(service)}">Runsheet</button></div>
      <p class="planner-head guide-date"><span>${longDate(service.date)} · ${service.worship} · ${serviceClock(service)}</span></p>
      ${servicePager(service)}`;
  }
  // As on the department board: a title, then one quiet summary line.
  const role = editorOnly() ? 'Song editor' : 'Presider';
  // The summary line shows on Home only; the other sections just have a title.
  return html`<h2 class="planner-title">${TITLES[view.section] || 'Songs'}</h2>
  ${view.section === 'home' ? html`<p class="planner-head"><span class="planner-role">${role}</span></p>` : ''}`;
}

function sections() {
  return html`<nav class="planner-sections edge-fade" aria-label="Presider sections" data-subnav>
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
    .sort((a, b) => b.date.localeCompare(a.date));
}

function serviceFor(setlist) { return data.services.find(service => serviceId(service) === setlist.id) || null; }

function pastBlock(list) {
  if (!list.length) return '';
  return html`<div class="center"><button type="button" class="link" data-act="song-toggle-past">${view.showPast ? 'Hide past services' : 'Show ' + list.length + ' past services'}</button></div>
    ${view.showPast ? list.map(setlist => serviceCard(serviceFor(setlist), setlist)) : ''}`;
}

/* ---- Home: Pick, Confirm and Share for one Presider service ---- */

const STEPS = [['pick', 'Pick'], ['confirm', 'Confirm'], ['share', 'Share']];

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

/* Pick, Confirm and Share as numbered boxes on a line (ui/pieces.js): the
   step in progress holds its panel, a step done says what was done, and
   a step to come says what it is for. */
const AHEAD = { confirm: 'Check the order and the time, then confirm.', share: 'Copy the list for Signal in one tap.' };

function steps(step, setlist, panel) {
  const at = STEPS.findIndex(([name]) => name === step);
  const done = name => name === 'pick'
    ? html`<p class="guide-done">${plural((setlist.songs || []).length, 'song')} chosen</p>`
    : html`<p class="guide-done">${isConfirmed(setlist) ? 'Confirmed' : 'Reviewed'}</p>`;
  return numberedSteps(STEPS.map(([name, label], index) => ({
    key: name,
    title: label,
    body: index === at ? html`<div class="guide-panel">${panel}</div>` : index < at ? done(name) : html`<p class="guide-ahead">${AHEAD[name]}</p>`
  })), at, { label: 'Steps', className: 'guide-steps' });
}

/* One Glory, Thanks or Choir row: its label, the song, and Pick / Change /
   Choosing. A choir song is text on the service, such as "#311 I Repent of My Sin". */
function slotLine(slot, setlist, service) {
  const text = slot === 'choir' ? (service && service.choirSong) || '' : songLine(setlist[slot + 'Song']);
  const active = view.slot === slot;
  const fixed = slot === 'choir' && (draftOnly || !service);
  return html`<div class="guide-slot${active ? ' is-active' : ''}">
    <span class="guide-slot-text"><span class="guide-label">${SLOT_NAMES[slot]} song</span>
      <span class="guide-song${text ? '' : ' is-empty'}">${text || 'Not chosen'}</span></span>
    ${fixed ? '' : html`<button type="button" class="guide-pick" data-act="song-slot" data-slot="${slot}" aria-pressed="${active}"
      aria-label="${(active ? 'Choosing the ' : text ? 'Change the ' : 'Pick the ') + SLOT_NAMES[slot] + ' song'}">${active ? 'Choosing' : text ? 'Change' : 'Pick'}</button>`}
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
  if (!history.length) return html`<p class="age-detail is-empty">Never sung.</p>`;
  return html`<ul class="age-detail">${history.map(entry => {
    const list = planner.setlists[entry.service];
    const label = String(entry.service || '').split('_')[1] || '';
    const where = list ? list.serviceLabel || list.worshipType || '' : label.charAt(0).toUpperCase() + label.slice(1);
    const day = entry.date ? new Date(entry.date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: entry.date.slice(0, 4) === todayISO().slice(0, 4) ? undefined : '2-digit' }) : '';
    return html`<li><span>${day}</span><span>${where}</span><span>${entry.by ? nameOf(entry.by) : ''}</span></li>`;
  })}</ul>`;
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
  if (view.pick.trim()) return '';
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

/* The whole song list, or the songs that match "Number or title", for
   the slot being chosen. */
function results(setlist) {
  const query = view.pick.trim().toLowerCase();
  const byNumber = query ? planner.songs.filter(song => songNumber(song).toLowerCase().startsWith(query) || String(song.number).toLowerCase().startsWith(query)) : planner.songs;
  const byTitle = query ? planner.songs.filter(song => !byNumber.includes(song) && song.title.toLowerCase().includes(query)) : [];
  // Then songs whose lyrics have the words, with those words shown.
  const lines = {};
  const byLyrics = query.length >= 3 ? planner.songs.filter(song => !byNumber.includes(song) && !byTitle.includes(song) && (lines[song.id] = lyricMatch(song.id, query))) : [];
  const found = byNumber.concat(byTitle, byLyrics);
  if (!found.length) return html`<p class="hint guide-hint">No songs match.</p>`;
  const target = view.slot ? SLOT_NAMES[view.slot] + ' song' : 'preparation song';
  return found.map(song => {
    const used = song.id === setlist.glorySong ? 'Glory' : song.id === setlist.thanksSong ? 'Thanks' : (setlist.songs || []).includes(song.id) ? 'Preparation' : '';
    // A short tag, so the title keeps its room (round 7).
    const tag = used ? html`<span class="sr-only">Used for </span>${used === 'Preparation' ? 'Prep' : used}` : '';
    return html`<div class="guide-hit"><button type="button" class="guide-result" data-act="song-add" data-id="${song.id}" data-list="${setlist.id}"><span class="sr-only">${(view.slot ? 'Use' : 'Add') + ' as the ' + target + ': '}</span><span class="num">${songNumber(song)}</span>
      <span class="title">${song.title}${lines[song.id] ? html`<span class="guide-lyric">${lines[song.id]}</span>` : ''}</span>${tag ? html`<span class="guide-tag">${tag}</span>` : ''}</button>
      ${ageDot(song, true)}${view.ageOpen === song.id ? ageDetail(song) : ''}</div>`;
  });
}

function pickStep(setlist, service) {
  const kind = kindOf(setlist, service);
  const prep = (setlist.songs || []).map((id, index) => ({ id, index })).filter(item => item.id !== setlist.glorySong && item.id !== setlist.thanksSong);
  const choosing = !view.slot;
  return html`<section class="card guide-slots">
      <div class="guide-slot${choosing ? ' is-active' : ''}">
        <span class="guide-slot-text"><span class="guide-label">Preparation songs</span>
          ${prep.length ? '' : html`<span class="guide-song is-empty">None yet</span>`}</span>
        <button type="button" class="guide-pick" data-act="song-slot-cancel" aria-pressed="${choosing}"
          aria-label="${choosing ? 'Choosing preparation songs' : 'Pick preparation songs'}">${choosing ? 'Choosing' : prep.length ? 'Add' : 'Pick'}</button>
        ${prep.length ? html`<ol class="guide-prep">${prep.map(item => {
          const song = planner.songById[item.id];
          return html`<li><span class="num">${song ? songNumber(song) : ''}</span><span class="guide-song">${song ? song.title : item.id}</span>
            <button type="button" class="icon-button" data-act="song-remove" data-index="${item.index}" data-list="${setlist.id}" aria-label="Remove ${song ? song.title : item.id}">&times;</button></li>`;
        })}</ol>` : ''}
      </div>
      ${slotLine('glory', setlist, service)}
      ${kind.thanks || setlist.thanksSong ? slotLine('thanks', setlist, service) : ''}
      ${kind.choir ? slotLine('choir', setlist, service) : ''}
    </section>
    <input type="search" class="guide-search" data-input="song-pick-search" value="${view.pick}" placeholder="Number, title or lyrics"
      aria-label="Find a ${view.slot ? SLOT_NAMES[view.slot] + ' song' : 'preparation song'}" autocomplete="off">
    ${jumpSlider()}
    <div class="guide-results">${results(setlist)}</div>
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
  return html`<section class="guide-upcoming"><h3 class="section-heading">Upcoming as presider</h3>
    <div class="card guide-rows">${myServices().map(service => {
      const id = serviceId(service);
      const here = id === currentId;
      return html`<button type="button" class="guide-row${here ? ' is-current' : ''}" data-act="song-guide" data-id="${id}"${here ? html` aria-current="true"` : ''}>
        <span class="guide-when">${shortDate(service.date)} · ${service.service}<span class="guide-clock">${serviceClock(service)}</span></span>
        <span class="guide-status">${songStatus(planner.setlists[id])[1]}</span></button>`;
    })}</div></section>`;
}

/* No Presider duty coming up: say so, and keep the Library a tap away. */
function noDuty() {
  return shimmerCard({
    icon: 'calendar',
    title: 'No Presider duty coming up',
    body: 'When you are scheduled to preside, you pick, confirm and share your songs here. The Library is open any time.',
    action: html`<button type="button" class="primary" data-act="song-section" data-section="library">Open the Library</button>
    ${canManageSongs() ? html`<button type="button" class="ghost" data-act="song-section" data-section="services">Songs for every service</button>` : ''}`,
    className: 'guide-empty'
  });
}

export function home() {
  const service = guided();
  const loading = !data.services.length || !planner.loaded.setlists;
  if (!service) return loading ? sheepLoading('Loading the schedule…') : noDuty();
  const id = serviceId(service);
  const setlist = planner.setlists[id];
  if (!setlist) return html`<p class="empty">Opening your song list…</p>${upcomingRows(id)}`;
  if (!canEdit(setlist)) {
    return html`<section class="card"><p class="hint">These songs were counted as sung after the service, so they stay as they are.</p>
      ${serviceSheet(setlist, service)}</section>${upcomingRows(id)}`;
  }
  const step = stepOf(setlist);
  return html`<div class="guide${view.stepEnter ? ' is-entering' : ''}" data-step="${step}">
      ${steps(step, setlist, step === 'pick' ? pickStep(setlist, service) : step === 'confirm' ? confirmStep(setlist, service) : shareStep(setlist))}
    </div>
    ${upcomingRows(id)}`;
}

/* ---- Library: the song list being built, then the songs ---- */

/* How the Library works, until a list is open or the tip is hidden. */
function help() {
  if (view.helpHidden || view.setlist) return '';
  const text = draftOnly
    ? 'Choose your service and add songs from the list below. Your choices stay as a draft in this preview and clear when you reload.'
    : 'Choose your service, add songs from the list below, then confirm them. Confirmed songs are counted as sung after the service.';
  return html`<div class="banner"><span>${text}</span>
    <button type="button" class="banner-close" data-act="song-help-hide" aria-label="Hide these tips">&times;</button></div>`;
}

function servicePicker() {
  const mine = myServices();
  return html`<section class="card">
    <h3 class="card-subtitle">${tile('calendar')}Your service</h3>
    ${mine.length ? html`<select data-change="song-pick-service" aria-label="Choose your service">
        <option value="">Choose your service</option>
        ${mine.map(service => html`<option value="${serviceId(service)}">${shortDate(service.date)} · ${service.worship} · ${service.service}</option>`)}
      </select>` : html`<p class="hint">You have no Presider duty coming up.</p>`}
    ${canManageSongs() ? (view.otherDate
      ? html`<form class="inline-form" data-act="song-other-date">
          <input type="date" name="date" value="${todayISO()}" aria-label="Date" required>
          <select name="worship" aria-label="Worship">${WORSHIP_TYPES.map(type => html`<option>${type}</option>`)}</select>
          <select name="label" aria-label="Service">${SERVICE_LABELS.map(label => html`<option${label === 'Morning' ? ' selected' : ''}>${label}</option>`)}</select>
          <button type="submit" class="primary">Start</button>
        </form>`
      : html`<button type="button" class="link" data-act="song-other-open">Plan another date</button>`) : ''}
  </section>`;
}

const SLOT_NAMES = { glory: 'Glory', thanks: 'Thanks', choir: 'Choir' };

/* The Glory, Thanks or Choir song as a row under the preparation songs, with
   a tag to choose it from the list. A choir song is text on the service,
   such as "358 Children of Jerusalem". */
function slotRow(slot, song, text = '') {
  const selecting = view.slot === slot;
  const [, number, title] = song ? [, songNumber(song), song.title] : /^#?([A-Z]?\d+)\s+(.+)$/.exec(text) || [, '', text];
  return html`<li class="set-row is-slot${selecting ? ' is-selecting' : ''}">
    ${number ? html`<span class="num">${number}</span>` : html`<span></span>`}
    <span class="title${title ? '' : ' is-empty'}">${title || SLOT_NAMES[slot] + ' song not chosen'}</span>
    <span class="time">${song ? minutes(song.durationSec) : ''}</span>
    <button type="button" class="slot-tag" data-act="song-slot" data-slot="${slot}" aria-pressed="${selecting}"
      aria-label="${(title ? 'Change the ' : 'Choose the ') + SLOT_NAMES[slot] + ' song'}">${title ? 'Change' : 'Choose'}</button>
    ${title ? html`<button type="button" class="icon-button" data-act="song-slot-clear" data-slot="${slot}" aria-label="Remove the ${SLOT_NAMES[slot]} song">&times;</button>` : ''}
  </li>`;
}

function builder(setlist) {
  const service = serviceFor(setlist);
  if (!canEdit(setlist)) {
    return html`<section class="card"><h3 class="card-subtitle">${setlist.worshipType} <span class="service-label">${setlist.serviceLabel}</span></h3>
      <p class="hint">${setlist.status === 'sung' ? 'These songs were counted as sung after the service, so they stay as they are.'
        : 'View only. The assigned Presider, a song editor or an administrator can change these songs.'}</p>
      ${serviceSheet(setlist, service)}
      <button type="button" class="link" data-act="song-close-list">Choose another service</button></section>`;
  }
  const songs = setlist.songs || [];
  const main = songs.map((id, index) => ({ id, index })).filter(item => item.id !== setlist.glorySong && item.id !== setlist.thanksSong);
  const kind = kindOf(setlist, service);
  const thanks = kind.thanks || !!setlist.thanksSong;
  const sung = setlist.status === 'sung';
  return html`<section class="card builder">
    <div class="svc-head"><h3 class="svc-title">${setlist.worshipType} <span class="service-label">${setlist.serviceLabel}</span></h3>
      <span class="hint">${shortDate(setlist.date)}${dayBadge(setlist.date) ? ' · ' + dayBadge(setlist.date) : ''}</span></div>
    <button type="button" class="link" data-act="song-close-list">Choose another service</button>
    <div class="total"><span>Total time</span><strong>${minutes(totalTime(setlist))}</strong><span>${plural(countedSongs(setlist).length, 'song')} (${thanks ? 'Glory and Thanks songs' : 'Glory song'} not counted)</span></div>
    <ol class="set-list">${main.map((item, position) => {
      const song = planner.songById[item.id];
      if (!song) return '';
      return html`<li class="set-row"><span class="num">${songNumber(song)}</span><span class="title">${song.title}</span><span class="time">${minutes(song.durationSec)}</span>
        <span class="move">
          <button type="button" class="icon-button" data-act="song-move" data-from="${item.index}" data-to="${position > 0 ? main[position - 1].index : -1}" aria-label="Move up"${position > 0 ? '' : ' disabled'}>↑</button>
          <button type="button" class="icon-button" data-act="song-move" data-from="${item.index}" data-to="${position < main.length - 1 ? main[position + 1].index : -1}" aria-label="Move down"${position < main.length - 1 ? '' : ' disabled'}>↓</button>
        </span>
        <button type="button" class="icon-button" data-act="song-remove" data-index="${item.index}" aria-label="Remove ${song.title}">&times;</button></li>`;
    })}
      ${slotRow('glory', planner.songById[setlist.glorySong])}
      ${thanks ? slotRow('thanks', planner.songById[setlist.thanksSong]) : ''}
      ${kind.choir && service ? (draftOnly ? html`<li class="set-row is-slot"><span></span><span class="title">Choir song · ${service.choirSong || 'Not set'}</span><span></span></li>` : slotRow('choir', null, service.choirSong)) : ''}
    </ol>
    ${main.length ? '' : html`<p class="hint">No preparation songs yet. Tap + next to a song below.</p>`}
    ${draftOnly ? callout('Draft only. These song changes are not published.', { role: 'status' }) : sung ? '' : isConfirmed(setlist)
      ? html`<p class="confirm is-done">${confirmedCheck(setlist.id)}Songs confirmed${setlist.confirmedBy ? ' by ' + nameOf(setlist.confirmedBy) : ''}. Change them any time and confirm again.</p>`
      : songs.length ? html`<div class="confirm${changedSinceConfirmed(setlist) ? ' is-changed' : ''}">
          <p>${changedSinceConfirmed(setlist) ? 'You changed the songs after confirming. Confirm again so others see the final list.' : 'Ready? Confirm so the list shows as done.'}
            ${missingSongs(setlist, service).length ? html`<strong class="confirm-missing">${missingSongs(setlist, service).join(' ')}</strong>` : ''}</p>
          <button type="button" class="primary" data-act="song-confirm" data-id="${setlist.id}">${changedSinceConfirmed(setlist) ? 'Confirm again' : 'Confirm songs'}</button></div>` : ''}
  </section>`;
}

/* Shown at the top while a Glory, Thanks or Choir song is being chosen. */
function selecting() {
  if (!view.slot) return '';
  return html`<div class="banner selecting" role="status"><span><strong>Selecting ${SLOT_NAMES[view.slot]} song</strong>. Tap + next to a song below.</span>
    <button type="button" class="banner-close" data-act="song-slot-cancel" aria-label="Stop choosing the ${SLOT_NAMES[view.slot]} song">&times;</button></div>`;
}

function songRow(song, setlist) {
  const stats = statsFor(song.id);
  const open = view.openSong === song.id;
  const inList = setlist ? (setlist.songs || []).filter(id => id === song.id).length : 0;
  const recent = daysSince(stats.lastSung) <= RECENT_DAYS;
  const canAdd = setlist && canEdit(setlist);
  const manage = canManageSongs();
  return html`<div class="song${open ? ' is-open' : ''}">
    <button type="button" class="song-row" data-act="song-open" data-id="${song.id}" aria-expanded="${open}">
      <span class="num">${songNumber(song)}</span><span class="dot" style="background: ${categoryColor(song.category)}" title="${song.category}"></span>
      <span class="title">${song.title}</span><span class="time">${minutes(song.durationSec)}</span>${ageDot(song)}
    </button>
    ${canAdd ? html`<button type="button" class="add${inList ? ' is-in' : ''}${recent ? ' is-recent' : ''}" data-act="song-add" data-id="${song.id}"
      aria-label="${view.slot ? 'Use ' + song.title : 'Add ' + song.title}">+${inList ? html`<span class="add-count">${inList}</span>` : ''}</button>` : ''}
    ${open ? html`<div class="song-detail">
      <p class="hint">${song.category}${recent ? ' · sung ' + relativeDay(stats.lastSung) : ''}</p>
      ${stats.history && stats.history.length ? html`<ul class="plain-list">${stats.history.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '')).map(entry => {
        const list = planner.setlists[entry.service];
        return html`<li><span>${shortDate(entry.date)}</span> ${list ? list.worshipType + ' ' + list.serviceLabel : entry.backfilled ? 'Added by hand' : entry.service}
          ${manage ? html`<button type="button" class="link danger small" data-act="song-history-remove" data-id="${song.id}" data-service="${entry.service}">Remove</button>` : ''}</li>`;
      })}</ul>` : html`<p class="hint">Not sung yet.</p>`}
      ${!setlist ? html`<p class="hint">Choose your service above to add songs.</p>` : ''}
      ${manage ? html`<button type="button" class="ghost small" data-act="song-past-date" data-id="${song.id}">Add a past date</button>` : ''}
    </div>` : ''}
  </div>`;
}

export function library() {
  const setlist = view.setlist ? planner.setlists[view.setlist] : null;
  const list = filteredSongs();
  const groups = pages(list);
  view.page = Math.max(0, Math.min(view.page, groups.length - 1));
  const last = Math.min(view.page + view.more, groups.length - 1);
  const shown = groups.slice(view.page, last + 1).flatMap(group => group.songs);
  return html`<div class="library">
    ${setlist ? selecting() : ''}
    <div class="library-set">${help()}${setlist ? builder(setlist) : servicePicker()}</div>
    <section class="library-songs" aria-label="Songs">
      <div class="song-controls">
        <input type="search" data-input="song-search" value="${view.search}" placeholder="Search by title or number" aria-label="Search songs" autocomplete="off">
        <div class="chips scroll-x edge-fade" role="group" aria-label="Category">${['All', 'Appendix'].concat(categories()).map(category => html`<button type="button"
          class="chip${view.category === category ? ' is-active' : ''}" data-act="song-category" data-category="${category}" aria-pressed="${view.category === category}">${category}</button>`)}</div>
        <label class="sort"><span>Sort</span><select data-change="song-sort">${SORTS.map(([value, label]) => html`<option value="${value}"${view.sort === value ? ' selected' : ''}>${label}</option>`)}</select>
          <span class="hint">${list.length} songs</span></label>
      </div>
      ${groups.length > 1 ? html`<div class="pager">
        <button type="button" class="icon-button" data-act="song-page" data-page="${view.page - 1}"${view.page <= 0 ? ' disabled' : ''} aria-label="Previous group">‹</button>
        <span>${groups.slice(view.page, last + 1).map(group => group.label).join(', ')}</span>
        <button type="button" class="icon-button" data-act="song-page" data-page="${last + 1}"${last >= groups.length - 1 ? ' disabled' : ''} aria-label="Next group">›</button>
      </div>` : ''}
      <div class="song-list">${shown.length ? shown.map(song => songRow(song, setlist)) : sheepNotice('No songs match.')}</div>
      ${last < groups.length - 1 ? html`<div class="center"><button type="button" class="ghost small" data-act="song-more">Show the next ${groups[last + 1].songs.length} songs</button></div>` : ''}
    </section>
  </div>`;
}

/* ---- Services ---- */

export function services() {
  const items = allCurrent();
  return html`<h3 class="section-heading">Coming up</h3>
    ${items.length ? items.map(item => serviceCard(item.service, item.setlist)) : sheepNotice('No services coming up.')}
    ${pastBlock(pastLists())}`;
}

/* ---- History ---- */

export function history() {
  const byNumber = (a, b) => String(a.number).localeCompare(String(b.number), undefined, { numeric: true });
  const least = planner.songs.slice().sort((a, b) => statsFor(a.id).timesSung - statsFor(b.id).timesSung || byNumber(a, b)).slice(0, 15);
  // Songs never sung already lead "Sung least"; this list is of songs sung before.
  const sungBefore = planner.songs.filter(song => statsFor(song.id).timesSung > 0);
  const longest = sungBefore.slice().sort((a, b) => daysSince(statsFor(b.id).lastSung) - daysSince(statsFor(a.id).lastSung) || byNumber(a, b)).slice(0, 15);
  const neverSung = planner.songs.length - sungBefore.length;
  const row = song => html`<div class="song-row is-static"><span class="num">${songNumber(song)}</span>
    <span class="dot" style="background: ${categoryColor(song.category)}"></span><span class="title">${song.title}</span>
    <span class="times">${statsFor(song.id).timesSung}×</span><span class="time">${relativeDay(statsFor(song.id).lastSung)}</span></div>`;
  const byCategory = categories().map(category => {
    const inCategory = planner.songs.filter(song => song.category === category);
    const sung = inCategory.filter(song => statsFor(song.id).timesSung > 0).length;
    return { category, sung, total: inCategory.length };
  });
  const backfill = view.backfill;
  return html`
    <section class="card"><h3 class="card-subtitle">${tile('low')}Sung least</h3>${least.map(row)}</section>
    <section class="card"><h3 class="card-subtitle">${tile('clock')}Not sung for the longest</h3>
      ${neverSung ? html`<p class="hint">Of songs sung before. ${plural(neverSung, 'song has', 'songs have')} never been sung.</p>` : ''}
      ${longest.length ? longest.map(row) : html`<p class="hint">No song has been sung yet.</p>`}</section>
    <section class="card"><h3 class="card-subtitle">${tile('chart')}Songs sung, by category</h3>
      ${byCategory.map(item => html`<div class="bar-row"><span>${item.category}</span>
        <span class="bar"><span style="width: ${item.total ? Math.round(item.sung / item.total * 100) : 0}%"></span></span>
        <span class="hint">${item.sung} of ${item.total}</span></div>`)}</section>
    <section class="card"><h3 class="card-subtitle">${tile('download')}Download</h3>
      <p class="hint">Every date each song was sung, as a spreadsheet file.</p>
      <button type="button" class="ghost small" data-act="song-download">Download history (CSV)</button></section>
    ${canManageSongs() && !draftOnly ? html`<section class="card"><h3 class="card-subtitle">${tile('plus')}Add a past date</h3>
      <p class="hint">Record a song that was sung before this app was used. You can remove it later from that song in the Library.</p>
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
