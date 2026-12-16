/* A service in the planner: who presides, who prays, how far the songs are,
   and what can be done with them. */
import { icon } from '../ui/icons.js';
import { html, plural } from '../html.js';
import { data, ui, nameOf } from '../store.js';
import { planner, view } from './state.js';
import { canEdit } from './access.js';
import { isDraftSetlist, isConfirmed, changedSinceConfirmed, totalTime } from './data.js';
import { draftOnly } from '../preview.js';
import { songNumber, songLine, minutes } from './catalog.js';
import { dutyName } from '../config/duties.js';
import { hasChoir, hasThanks } from '../lib/worship.js';
import { serviceId, serviceClock } from '../lib/services.js';
import { shortDate, dayBadge, todayISO } from '../lib/dates.js';

export function songStatus(setlist) {
  const count = setlist ? (setlist.songs || []).length : 0;
  if (setlist && setlist.status === 'sung') return ['sung', 'Sung'];
  if (!count) return ['none', 'No songs yet'];
  if (isConfirmed(setlist)) return ['confirmed', 'Confirmed'];
  if (changedSinceConfirmed(setlist)) return ['changed', 'Changed'];
  return ['picked', 'Songs picked'];
}

/* A green check, drawn with a short stroke animation right after the list
   is confirmed and still afterwards. */
export function confirmedCheck(id) {
  return html`<svg class="${view.justConfirmed === id ? 'song-check is-fresh' : 'song-check'}" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11"/><path d="M6.8 12.4l3.4 3.4 7-7.2"/></svg>`;
}

/* What a service has, by its worship name and label. */
export function kindOf(setlist, service) {
  const worship = (setlist && setlist.worshipType) || (service && service.worship) || '';
  const label = (setlist && setlist.serviceLabel) || (service && service.service) || '';
  return { choir: hasChoir(worship), thanks: hasThanks(worship, label) };
}

/* Opening Prayer, Thanks Prayer, Closing Prayer and Choir Song, for the
   services that have them, as [label, value] pairs. The card and the Signal
   copy both use this order. */
function roleLines(setlist, service) {
  const a = (service && service.assignments) || {};
  const kind = kindOf(setlist, service);
  const person = duty => [dutyName(duty), a[duty] ? nameOf(a[duty]) : ''];
  const lines = [person('Sermon')];
  if (kind.thanks || a['Prayer of Thanks']) lines.push(person('Prayer of Thanks'));
  if (kind.choir) lines.push(person('Closing Prayer'), ['Choir Song', (service && service.choirSong) || '']);
  return lines;
}

/* "Preparation Songs", then "Glory Song" and "Thanks Song", each with its
   song ids; empty sections are left out. The Glory and Thanks songs have a
   heading each, so a list with one of them never reads as complete. */
function songSections(setlist) {
  if (!setlist) return [];
  return [
    { title: 'Preparation Songs', ids: (setlist.songs || []).filter(id => id !== setlist.glorySong && id !== setlist.thanksSong) },
    { title: 'Glory Song', ids: [setlist.glorySong].filter(Boolean) },
    { title: 'Thanks Song', ids: [setlist.thanksSong].filter(Boolean) }
  ].filter(section => section.ids.length);
}

/* What a list still lacks before it is confirmed: "Glory song not chosen." */
export function missingSongs(setlist, service) {
  if (!setlist) return [];
  const missing = [];
  if (!setlist.glorySong) missing.push('Glory song not chosen.');
  if (kindOf(setlist, service).thanks && !setlist.thanksSong) missing.push('Thanks song not chosen.');
  return missing;
}

function roles(setlist, service) {
  return html`<div class="svc-roles">${roleLines(setlist, service).map(([label, value]) => html`<div class="svc-role"><span>${label}</span>
    ${value ? html`<strong>${value}</strong>` : html`<strong class="is-empty">Not set</strong>`}</div>`)}</div>`;
}

/* The songs of a service, in the card's format. */
function songList(setlist) {
  return html`<div class="order">${songSections(setlist).map(section => html`<h4 class="order-head">${section.title}</h4>
    ${section.ids.map(id => planner.songById[id]).filter(Boolean).map(song => html`<div class="order-step"><span class="num">${songNumber(song)}</span>
      <span class="step">${song.title}</span><span class="who">${minutes(song.durationSec)}</span></div>`)}`)}</div>`;
}

/* Who prays and what is sung, for the runsheet and a view-only list. */
export function serviceSheet(setlist, service) {
  return html`${service ? roles(setlist, service) : ''}${songList(setlist)}`;
}

/* The songs show once they are confirmed, until the presider hides them. */
function songsShown(id, setlist) {
  return id in view.songsShown ? view.songsShown[id] : isConfirmed(setlist);
}

/* The service card as a Signal message: who presides and prays, then each
   song list under its own heading. Each song line stays "* 003 Title". */
export function signalText(setlist) {
  const service = data.services.find(item => serviceId(item) === setlist.id) || null;
  const presider = (service ? (service.assignments || {}).Presider : setlist.presider) || '';
  const head = [setlist.worshipType + ' ' + setlist.serviceLabel + ' - ' + shortDate(setlist.date)]
    .concat([['Presider', presider ? nameOf(presider) : '']].concat(roleLines(setlist, service))
      .filter(([, value]) => value).map(([label, value]) => label + ': ' + value));
  const sections = songSections(setlist)
    .map(section => section.title + '\n\n' + section.ids.map(songLine).filter(Boolean).map(line => '* ' + line).join('\n'));
  return [head.join('\n')].concat(sections.length ? [sections.join('\n\n\n')] : []).join('\n\n');
}

/* One service, with or without a song list yet: the one thing the list
   needs next as a full-width button, and the rest as small chips. */
export function serviceCard(service, setlist) {
  const id = setlist ? setlist.id : serviceId(service);
  const date = service ? service.date : setlist.date;
  // A scheduled service shows its Presider duty; a list for another date, the name it was made with.
  const presider = (service ? (service.assignments || {}).Presider : setlist && setlist.presider) || '';
  const editable = canEdit(setlist || service);
  const songs = setlist ? setlist.songs || [] : [];
  const [statusClass, statusLabel] = songStatus(setlist);
  const sung = setlist && setlist.status === 'sung';
  const open = !!songs.length && songsShown(id, setlist);
  const today = date === todayISO();
  const badge = dayBadge(date);
  const worship = (setlist && setlist.worshipType) || (service && service.worship) || '';
  const label = (setlist && setlist.serviceLabel) || (service && service.service) || '';
  const needsConfirm = editable && setlist && !sung && songs.length && !isConfirmed(setlist) && !draftOnly;
  const runsheet = today || (service && (service.assignments || {}).Presider === ui.me);
  let main = '';
  if (editable && !sung) main = needsConfirm
    ? html`<button type="button" class="primary svc-main" data-act="song-confirm" data-id="${id}">${changedSinceConfirmed(setlist) ? 'Confirm again' : 'Confirm songs'}</button>`
    : html`<button type="button" class="primary svc-main" data-act="song-edit" data-id="${id}">${songs.length ? 'Edit songs' : 'Add songs'}</button>`;
  const canDelete = !draftOnly && editable && setlist && (songs.length || !service);
  const title = html`${worship} <span class="service-label">${label}</span>`;
  const management = needsConfirm || canDelete;
  const copy = !draftOnly && songs.length > 0;
  return html`<article class="card svc-card${presider === ui.me ? '' : ' is-other'}">
    <div class="svc-head">
      <h3 class="svc-title">${songs.length ? html`<button type="button" class="svc-toggle" data-act="song-toggle-songs" data-id="${id}" aria-expanded="${open}" title="${open ? 'Hide songs' : 'Show songs'}"><span>${title}</span>${icon('chevron-down')}</button>` : title}</h3>
      ${!editable && !sung ? html`<span class="tag">View only</span>` : ''}
      ${presider && presider !== ui.me ? html`<span class="presider"><span class="sr-only">Presider: </span>${nameOf(presider)}</span>` : ''}
      ${setlist && setlist.source === 'signal' ? html`<span class="tag">From Signal</span>` : ''}
      ${draftOnly && isDraftSetlist(id) ? html`<span class="tag">Draft</span>` : ''}
    </div>
    <p class="svc-meta"><span>${shortDate(date)}${badge ? ' · ' + badge : ''}${service ? ' · ' + serviceClock(service) : ''}</span>
      <span>${songs.length ? plural(songs.length, 'song') + ' · ' + minutes(totalTime(setlist)) + ' · ' : ''}<span class="song-state is-${statusClass}">${statusClass === 'confirmed' ? confirmedCheck(id) : ''}${statusLabel}</span></span></p>
    ${service ? roles(setlist, service) : ''}
    ${main || runsheet || management || copy ? html`<div class="svc-actions">
      ${main}
      ${runsheet ? html`<button type="button" class="ghost" data-act="song-runsheet" data-id="${id}">Runsheet</button>` : ''}
      ${copy ? html`<button type="button" class="tool-button" data-act="song-copy" data-id="${id}" title="Copy for Signal" aria-label="Copy for Signal">${icon('copy')}</button>` : ''}
      ${management ? html`<details class="svc-options" name="service-tools">
        <summary class="tool-button" title="More actions" aria-label="More actions">${icon('more')}</summary>
        <div class="svc-menu">
          ${needsConfirm ? html`<button type="button" class="ghost" data-act="song-edit" data-id="${id}">Edit songs</button>` : ''}
          ${canDelete ? html`<button type="button" class="ghost danger" data-act="song-delete" data-id="${id}">Delete</button>` : ''}
        </div>
      </details>` : ''}
    </div>` : ''}
    ${open ? songList(setlist) : ''}
  </article>`;
}
