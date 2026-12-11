/* A service as a Schedule card (Week, and the chosen day in Month), and the
   songs planned for it. The song line shows only when the service has a
   real song list and the song titles are known. */
import { html, plural, raw } from '../../html.js';
import { ui, nameOf } from '../../store.js';
import { renderSoon } from '../../render.js';
import { serviceId, serviceClock } from '../../lib/services.js';
import { shortDate } from '../../lib/dates.js';
import { dutyName, ALL_DUTIES, departmentNamed } from '../../config/duties.js';
import { getSetlist, isConfirmed, isDraftSetlist } from '../../presider/data.js';
import { planner } from '../../presider/state.js';
import { songNumber } from '../../presider/catalog.js';
import { nowTag } from '../../ui/components.js';
import { shownDepartment } from './index.js';

const COLLAPSED = 3;

export const NOTE_ICON = raw('<svg class="sch-note" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M6 12.5V3.5l7-1.5v9"/><circle cx="4" cy="12.5" r="2"/><circle cx="11" cy="11" r="2"/></svg>');
const CHEVRON = raw('<svg class="sch-chevron" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="m4 6 4 4 4-4"/></svg>');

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

/* The duties a card lists, in the department's order. */
function filledDuties(service) {
  const department = shownDepartment();
  const order = department === 'All' ? ALL_DUTIES : departmentNamed(department).duties;
  return order.filter(duty => service.assignments?.[duty]);
}

/* One service: its date, service and time, the songs, then duty and name
   rows. Closed, it lists the first two duties and the member's own (or the
   third); "N more duties" opens the rest in place. */
export function weekCard(service, index) {
  const id = serviceId(service);
  const key = 'week:' + id;
  const duties = filledDuties(service);
  const mine = duties.findIndex(duty => service.assignments[duty] === ui.me);
  const shown = new Set([0, 1, mine >= 2 ? mine : 2]);
  const more = Math.max(0, duties.length - COLLAPSED);
  const open = more > 0 && !!ui.expanded[key];
  const songs = songsFor(service);
  const closedLabel = plural(more, 'more duty', 'more duties');
  return html`<article class="sch-card${open ? ' is-open' : ''}" data-service="${id}" data-vt="service-${id}" style="--i:${index}">
    <button type="button" class="sch-card-head" data-act="schedule-service" data-service="${id}">
      <h3 class="sch-card-title">${shortDate(service.date)} · ${service.service}${nowTag(service)}</h3><span class="sch-card-time">${serviceClock(service)}</span>
    </button>
    ${songs ? html`<p class="sch-song">${NOTE_ICON}<span>${songs.titles.join(' · ')}</span></p>` : ''}
    ${duties.length ? html`<dl class="sch-rows">${duties.map((duty, at) => {
      const isMine = service.assignments[duty] === ui.me;
      const extra = !shown.has(at);
      return html`<div class="${[isMine ? 'is-mine' : '', extra ? 'is-extra' : ''].filter(Boolean).join(' ')}"${extra && !open ? raw(' hidden') : ''}>
        <dt>${dutyName(duty)}</dt><dd>${isMine ? 'You' : nameOf(service.assignments[duty])}</dd></div>`;
    })}</dl>` : html`<p class="sch-card-empty">Not planned yet.</p>`}
    ${more ? html`<button type="button" class="sch-more" data-act="schedule-expand" data-key="${key}" aria-expanded="${open}"
      data-closed="${closedLabel}"><span>${open ? 'Show less' : closedLabel}</span>${CHEVRON}</button>
    <button type="button" class="sch-details" data-act="schedule-service" data-service="${id}"${open ? '' : raw(' hidden')}>Service details<span aria-hidden="true">›</span></button>` : ''}
  </article>`;
}

/* Opens or closes a card in place, so its rows can rise without a redraw. */
export function toggleCard(button) {
  const key = button.dataset.key;
  const open = !ui.expanded[key];
  ui.expanded[key] = open;
  const card = button.closest('.sch-card');
  if (!card) return;
  card.classList.toggle('is-open', open);
  card.querySelectorAll('.sch-rows .is-extra, .sch-details').forEach(el => { el.hidden = !open; });
  button.setAttribute('aria-expanded', String(open));
  button.querySelector('span').textContent = open ? 'Show less' : button.dataset.closed;
}
