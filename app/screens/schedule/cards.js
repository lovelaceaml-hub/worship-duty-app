/* A service as a Schedule card: open, with every duty shown; a service
   already held as a folded grey row; and the songs planned for a service.
   The song line shows only when the service has a real song list and the
   song titles are known. */
import { html, raw } from '../../html.js';
import { ui, nameOf } from '../../store.js';
import { renderSoon } from '../../render.js';
import { serviceId, serviceClock, dutiesOf } from '../../lib/services.js';
import { shortDate } from '../../lib/dates.js';
import { dutyName } from '../../config/duties.js';
import { getSetlist, isConfirmed, isDraftSetlist } from '../../presider/data.js';
import { planner } from '../../presider/state.js';
import { songNumber } from '../../presider/catalog.js';
import { nowTag } from '../../ui/components.js';
import { dutiesShown } from './index.js';
import { icon } from '../../ui/icons.js';

export const NOTE_ICON = raw('<svg class="sch-note" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M6 12.5V3.5l7-1.5v9"/><circle cx="4" cy="12.5" r="2"/><circle cx="11" cy="11" r="2"/></svg>');
const OPEN = icon('chevron-right', { className: 'sch-open' });
const PAST_CHEVRON = icon('chevron-right', { className: 'sch-chevron' });

/* Song titles: the song planner's list once it is loaded, else the song
   seed, fetched once the first time a shown service has songs. */
let seedLoading = false;
function songById(id) {
  const loaded = planner.songById[id];
  if (loaded) return loaded;
  const seed = window.SONG_SEED && window.SONG_SEED.songs;
  if (seed) return seed.find(song => song.id === id) || null;
  if (!seedLoading) {
    seedLoading = true;
    const script = Object.assign(document.createElement('script'), { src: 'song-seed.js?v=DEV' });
    script.onload = () => renderSoon();
    script.onerror = () => { seedLoading = false; };
    document.head.appendChild(script);
  }
  return null;
}

/* The songs planned for a service: { titles, confirmed }, or null when it has
   no song list or the titles are not known yet. */
export function songsFor(service) {
  const id = serviceId(service);
  const setlist = getSetlist(id);
  const ids = (setlist && setlist.songs) || [];
  if (!ids.length) return null;
  const songs = ids.map(songById);
  if (songs.some(song => !song)) return null;
  return {
    titles: songs.map(song => songNumber(song) + ' ' + song.title),
    confirmed: isConfirmed(setlist) && !isDraftSetlist(id)
  };
}

/* Duty and name rows, the member's own marked: a tint, an ink bar and
   "You" in bold. */
function dutyRows(service) {
  const duties = dutiesShown(service);
  if (!duties.length) return html`<p class="sch-card-empty">Not planned yet.</p>`;
  return html`<dl class="sch-rows">${duties.map(duty => {
    const mine = service.assignments[duty] === ui.me;
    return html`<div${mine ? raw(' class="is-mine"') : ''}><dt>${dutyName(duty)}</dt><dd>${mine ? html`<b>You</b>` : nameOf(service.assignments[duty])}</dd></div>`;
  })}</dl>`;
}

/* A service to come: its date, service and time (opening its page), the
   songs, then every duty, open. The next service is marked data-next. */
export function serviceCard(service, index, next = false) {
  const id = serviceId(service);
  const songs = songsFor(service);
  const mine = dutiesOf(ui.me, [service]).length > 0;
  return html`<article class="sch-card${mine ? ' is-mine' : ''}" data-service="${id}" data-date="${service.date}" data-vt="service-${id}" style="--i:${index}"${next ? raw(' data-next') : ''}>
    <button type="button" class="sch-card-head" data-act="schedule-service" data-service="${id}">
      <h3 class="sch-card-title">${shortDate(service.date)} · ${service.service}${nowTag(service)}</h3><span class="sch-card-time">${serviceClock(service)}${OPEN}</span>
    </button>
    ${songs ? html`<p class="sch-song">${NOTE_ICON}<span>${songs.titles.join(' · ')}</span></p>` : ''}
    ${dutyRows(service)}
  </article>`;
}

/* A service already held: one grey row (date, service, time and ›) that
   opens in place to show its duties and a link to its page. */
export function pastRow(service) {
  const id = serviceId(service);
  const open = !!ui.expanded['past:' + id];
  const mine = dutiesOf(ui.me, [service]).length > 0;
  const body = 'sch-past-' + id.replace(/[^a-z0-9]+/gi, '-');
  return html`<div class="sch-past-item${open ? ' is-open' : ''}${mine ? ' is-mine' : ''}" data-service="${id}" data-date="${service.date}">
    <button type="button" class="sch-past-row" data-act="schedule-past" data-service="${id}" aria-expanded="${open}" aria-controls="${body}">
      <span class="sch-past-date">${shortDate(service.date)}</span><span class="sch-past-name">${service.service}${mine ? html`<span class="sch-past-you">You served</span>` : ''}</span>
      <span class="sch-past-time">${serviceClock(service)}</span>${PAST_CHEVRON}
    </button>
    ${open ? html`<div class="sch-past-body" id="${body}">
      ${dutyRows(service)}
      <button type="button" class="sch-details" data-act="schedule-service" data-service="${id}">Service details<span aria-hidden="true">›</span></button>
    </div>` : ''}
  </div>`;
}
