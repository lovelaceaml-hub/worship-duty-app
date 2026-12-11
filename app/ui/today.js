/* The Today card at the top of My Duties, on a day the member serves.
   Before and during their services it counts down to the next one, lists
   their duties that day with times, who serves with them (their department
   in that service), the confirmed songs, and two quick actions. After their
   last service ends it says thank you, and the next day it is gone.

   A service lasts as long as the schedule says, when it says (`minutes`,
   or an `endTime` "HH:MM"); otherwise it counts as in progress for the
   three hours the rest of the app uses (lib/services.js isInProgress), and
   the card names only its start. Times are Pacific, as everywhere else.
   The countdown moves on each minute, and only while the page is visible. */
import { html, raw } from '../html.js';
import { data, ui, feature, canonical, session, nameOf } from '../store.js';
import { renderSoon } from '../render.js';
import { DEPARTMENTS, dutyName } from '../config/duties.js';
import { dutiesOf, serviceId, serviceClock, startsAt, isUpcoming } from '../lib/services.js';
import { pacificNow, wallTime, clockTime } from '../lib/dates.js';
import { openRequestFor } from '../lib/requests.js';
import { getSetlist, isConfirmed, isDraftSetlist } from '../presider/data.js';
import { songLine } from '../presider/catalog.js';
import { isCurrent } from './components.js';
import { icon } from './icons.js';

const IN_PROGRESS_MS = 3 * 60 * 60 * 1000;

/* When a service ends, and whether the schedule said so. */
function endOf(service) {
  const start = startsAt(service);
  const minutes = Number(service.minutes);
  if (Number.isFinite(minutes) && minutes > 0) return { at: start + minutes * 60000, known: true };
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(service.endTime || '')) {
    const at = wallTime(service.date, service.endTime);
    if (at > start) return { at, known: true };
  }
  return { at: start + IN_PROGRESS_MS, known: false };
}

/* "1 h 20 min", "45 min", "2 h". */
function untilText(ms) {
  const total = Math.max(1, Math.round(ms / 60000));
  const hours = Math.floor(total / 60), minutes = total % 60;
  if (!hours) return minutes + ' min';
  return hours + ' h' + (minutes ? ' ' + minutes + ' min' : '');
}

/* The member's day: their duties and services today, the one the card
   points at (the next not yet over), and which phase it is in. */
function today(member = ui.me, now = pacificNow()) {
  if (!member) return null;
  const duties = dutiesOf(member, data.services.filter(service => service.date === now.today));
  if (!duties.length) return null;
  const services = [];
  duties.forEach(item => { if (!services.includes(item.service)) services.push(item.service); });
  const next = services.find(service => endOf(service).at > now.wall) || null;
  const phase = !next ? 'done' : startsAt(next) > now.wall ? 'before' : 'now';
  return { duties, services, next, phase, wall: now.wall };
}

function countdown(day) {
  const { next, phase, wall } = day;
  if (phase === 'before') return { head: 'Starts in ' + untilText(startsAt(next) - wall), sub: next.service + ' service at ' + serviceClock(next) };
  const end = endOf(next);
  return { head: 'Now', sub: next.service + ' service, ' + (end.known ? 'until ' + clockTime(new Date(end.at).toISOString().slice(11, 16)) : 'started at ' + serviceClock(next)) };
}

/* Everyone else in the member's departments at that service. */
function team(service) {
  const assignments = service.assignments || {};
  const mine = DEPARTMENTS.filter(department => department.duties.some(duty => assignments[duty] === ui.me));
  return mine.map(department => {
    const others = department.duties.filter(duty => assignments[duty] && assignments[duty] !== ui.me)
      .map(duty => ({ duty, name: assignments[duty] }));
    return others.length ? { department, others } : null;
  }).filter(Boolean);
}

/* The song catalog is only on the page once the song planner has opened.
   The card loads it when it has confirmed songs to name. */
let seed = null;
function seedLine(id) {
  const song = ((window.SONG_SEED && window.SONG_SEED.songs) || []).find(item => item.id === id);
  if (song) return (song.number || '') + ' ' + song.title;
  if (!seed && !window.SONG_SEED) {
    seed = document.createElement('script');
    seed.src = new URL('../../song-seed.js?v=DEV', import.meta.url).href;
    seed.onload = () => renderSoon();
    seed.onerror = () => { seed = null; };
    document.head.appendChild(seed);
  }
  return '';
}

function songs(service) {
  const id = serviceId(service);
  const setlist = getSetlist(id);
  if (!setlist || !isConfirmed(setlist) || isDraftSetlist(id)) return [];
  return (setlist.songs || []).map(song => songLine(song) || seedLine(song)).filter(Boolean);
}

/* The member's first duty at that service they could still ask about. */
function changeKey(service) {
  if (!feature('changeRequests') || !isUpcoming(service)) return '';
  const id = serviceId(service);
  const item = dutiesOf(ui.me, [service]).find(entry => {
    if (openRequestFor(data.requests, data.services, id, entry.duty, ui.me)) return false;
    const flag = (service.needsReplacement || {})[entry.duty];
    return !(flag && (canonical(flag.memberName) === ui.me || (!!flag.memberUid && flag.memberUid === session.user?.uid)));
  });
  return item ? id + ':' + item.duty : '';
}

/* Whether the member has asked about a duty at that service. */
function asked(service) {
  const id = serviceId(service);
  return dutiesOf(ui.me, [service]).some(entry => openRequestFor(data.requests, data.services, id, entry.duty, ui.me));
}

const CHECK = String(icon('check'));

function thanks(day) {
  return html`<section class="card today-card is-done" data-today-card data-today="done" aria-labelledby="today-title">
    <span class="today-check" aria-hidden="true">${raw(CHECK)}</span>
    <div class="today-thanks">
      <h2 id="today-title" class="today-thanks-title">Thank you for serving today</h2>
      <p class="hint">${day.duties.map(item => dutyName(item.duty)).join(', ')}</p>
    </div>
  </section>`;
}

/* The card, or '' on a day the member does not serve. */
export function todayCard() {
  const day = today();
  arm();
  if (!day) return '';
  if (day.phase === 'done') return thanks(day);
  const { next } = day;
  const { head, sub } = countdown(day);
  const people = team(next);
  const list = songs(next);
  const key = changeKey(next);
  return html`<section class="card today-card" data-today-card data-today="${day.phase}" data-today-service="${serviceId(next)}" aria-labelledby="today-title">
    <p class="today-eyebrow"><span class="today-dot" aria-hidden="true"></span>Today${next.worship ? ' · ' + next.worship : ''}</p>
    <h2 id="today-title" class="today-countdown" data-today-countdown>${head}</h2>
    <p class="today-sub" data-today-sub>${sub}</p>
    <ol class="today-duties" aria-label="Your duties today">
      ${day.duties.map(item => html`<li class="${item.service === next ? 'is-next' : endOf(item.service).at <= day.wall ? 'is-over' : ''}">
        <span class="today-time">${serviceClock(item.service)}</span>
        <span class="today-duty">${dutyName(item.duty)}</span>
        <span class="today-service">${item.service.service}</span>
      </li>`)}
    </ol>
    ${asked(next) ? html`<p class="duty-state today-asked">Asked. You stay on this duty until your leader answers.</p>` : ''}
    ${people.length ? html`<div class="today-block">
      <h3 class="today-label">Serving with you</h3>
      ${people.map(({ department, others }) => html`<p class="today-team" style="--dept: ${department.color}">
        <span class="today-team-name">${department.name}</span>
        <span class="today-team-people">${others.map(entry => nameOf(entry.name)).join(', ')}</span>
      </p>`)}
    </div>` : ''}
    ${list.length ? html`<div class="today-block">
      <h3 class="today-label">Songs</h3>
      <ol class="today-songs">${list.map(line => html`<li>${line}</li>`)}</ol>
    </div>` : ''}
    <div class="today-actions">
      ${isCurrent(next) ? html`<button type="button" class="primary" data-act="duty-change-service" data-service="${serviceId(next)}">Open service</button>` : ''}
      ${key ? html`<button type="button" class="ghost today-cant" data-act="request-open" data-key="${key}">Can't make it</button>` : ''}
    </div>
  </section>`;
}

/* ---- the minute clock ---- */

let timer = 0;

function arm() {
  clearTimeout(timer);
  timer = 0;
  if (document.hidden) return;
  // The card is drawn after this returns; look for it once it is there.
  timer = setTimeout(() => {
    if (!document.querySelector('[data-today]')) { timer = 0; return; }
    timer = setTimeout(tick, 60000 - (Date.now() % 60000) + 50);
  }, 0);
}

function tick() {
  timer = 0;
  const card = document.querySelector('[data-today]');
  if (!card || document.hidden) return;
  const day = today();
  if (!day || day.phase !== card.dataset.today || (day.next && serviceId(day.next) !== card.dataset.todayService)) {
    renderSoon();
    return;
  }
  if (day.phase !== 'done') {
    const { head, sub } = countdown(day);
    const headEl = card.querySelector('[data-today-countdown]'), subEl = card.querySelector('[data-today-sub]');
    if (headEl && headEl.textContent !== head) headEl.textContent = head;
    if (subEl && subEl.textContent !== sub) subEl.textContent = sub;
  }
  timer = setTimeout(tick, 60000 - (Date.now() % 60000) + 50);
}

document.addEventListener('visibilitychange', () => {
  clearTimeout(timer);
  timer = 0;
  if (!document.hidden) tick();
});

