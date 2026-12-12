/* The Schedule tab's day card: the chosen day's date, a tab per service
   time (a sun or a moon, the time and the service), then the chosen
   service: its name and time (opening its page), the songs, and each
   department's duties with the member's own row marked. Also the songs
   planned for a service, which the service page shows too. The song line
   shows only when the service has a real song list and the titles are
   known. */
import { html, raw } from '../../html.js';
import { ui, nameOf, feature } from '../../store.js';
import { servicePastel } from '../../lib/pastel.js';
import { renderSoon } from '../../render.js';
import { serviceId, serviceClock, startTime } from '../../lib/services.js';
import { longDate } from '../../lib/dates.js';
import { dutyName } from '../../config/duties.js';
import { onlyDepartment } from '../../services/access.js';
import { getSetlist, isConfirmed, isDraftSetlist } from '../../presider/data.js';
import { planner } from '../../presider/state.js';
import { songNumber } from '../../presider/catalog.js';
import { nowTag, isCurrent } from '../../ui/components.js';
import { departmentDuties, editLink } from './index.js';
import { icon } from '../../ui/icons.js';

export const NOTE_ICON = raw('<svg class="sch-note" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M6 12.5V3.5l7-1.5v9"/><circle cx="4" cy="12.5" r="2"/><circle cx="11" cy="11" r="2"/></svg>');
const OPEN = icon('chevron-right', { className: 'sch-open' });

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

/* The song line: the planned songs, else the choir song where the member
   may see it. */
function songLine(service) {
  const songs = songsFor(service);
  const only = onlyDepartment();
  const text = songs ? songs.titles.join(' · ')
    : feature('choirSong') && service.choirSong && (!only || only === 'Worship') ? 'Choir · ' + service.choirSong : '';
  return text ? html`<p class="sch-song">${NOTE_ICON}<span>${text}</span></p>` : '';
}

/* Evening services (from 5 PM) get a moon, the rest a sun. */
function timeIcon(service) {
  const hour = Number(String(startTime(service) || '').split(':')[0]);
  return icon(/evening/i.test(service.service || '') || hour >= 17 ? 'moon' : 'sun', { className: 'sch-time-icon' });
}

function timeTabs(onDay, chosen) {
  if (onDay.length < 2) return '';
  return html`<div class="sch-times" role="group" aria-label="Service time">${onDay.map(service => {
    const id = serviceId(service);
    return html`<button type="button" class="sch-time${isCurrent(service) ? '' : ' is-held'}" data-act="schedule-time" data-service="${id}" aria-pressed="${service === chosen}">
      ${timeIcon(service)}<b>${serviceClock(service)}</b><span>${service.service}</span></button>`;
  })}</div>`;
}

/* Each department's duties, the member's own row marked: a tint, an ink
   bar and "You" in bold. */
function departmentRows(service) {
  const groups = departmentDuties(service);
  if (!groups.length) return html`<p class="sch-card-empty">Not planned yet.</p>`;
  return groups.map(({ department, duties }) => html`<section class="sch-dept" aria-label="${department.name}">
    <h4 class="sch-dept-name">${department.name}</h4>
    <dl class="sch-rows">${duties.map(duty => {
      const mine = service.assignments[duty] === ui.me;
      return html`<div${mine ? raw(' class="is-mine"') : ''}><dt>${dutyName(duty)}</dt><dd>${mine ? html`<b>${nameOf(service.assignments[duty])}</b>` : nameOf(service.assignments[duty])}</dd></div>`;
    })}</dl>
  </section>`);
}

/* The chosen service on the day card. The next service is marked
   data-next. */
function serviceBlock(service, next) {
  const id = serviceId(service);
  const title = service.worship && service.worship !== service.service ? service.worship : service.service;
  const kind = title === service.service ? '' : service.service;
  return html`<article class="sch-card${isCurrent(service) ? '' : ' is-held'}" data-pastel="${servicePastel(service, startTime(service))}" data-service="${id}" data-date="${service.date}" data-vt="service-${id}"${next ? raw(' data-next') : ''}>
    <button type="button" class="sch-card-head" data-act="schedule-service" data-service="${id}">
      <h4 class="sch-card-title"><b>${title}</b>${kind ? html`<span class="sch-card-kind"> · ${kind}</span>` : ''}${nowTag(service)}</h4>
      <span class="sch-card-time">${serviceClock(service)}</span>${OPEN}
    </button>
    ${songLine(service)}
    ${departmentRows(service)}
    ${editLink(service)}
  </article>`;
}

/* The day card under the calendar. */
export function dayCard(sel) {
  if (!sel.date) return '';
  return html`<section class="sch-daycard" data-date="${sel.date}"${sel.service ? html` data-pastel="${servicePastel(sel.service, startTime(sel.service))}"` : ''} aria-labelledby="sch-day-title">
    <h3 class="sch-daycard-title" id="sch-day-title" tabindex="-1">${longDate(sel.date)}</h3>
    <div class="sch-daycard-body">
      ${timeTabs(sel.onDay, sel.service)}
      ${sel.service ? serviceBlock(sel.service, sel.service === sel.next) : html`<p class="sch-none">No services on this day.</p>`}
    </div>
  </section>`;
}
