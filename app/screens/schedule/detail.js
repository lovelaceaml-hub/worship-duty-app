/* One service on its own page: its date and time, the songs when a song
   list exists, the member's own duty with "Can't make it" (the change
   request on My Duties), then each department's duties. */
import { html, plural, raw } from '../../html.js';
import { data, ui, session, feature, canonical, nameOf } from '../../store.js';
import { DEPARTMENTS, dutyName } from '../../config/duties.js';
import { dutiesOf, serviceId, serviceClock, isUpcoming } from '../../lib/services.js';
import { shortDate } from '../../lib/dates.js';
import { hasDuty } from '../../lib/worship.js';
import { doubleDuties, isMarkedOk } from '../../lib/conflicts.js';
import { openRequestFor } from '../../lib/requests.js';
import { nowTag } from '../../ui/components.js';
import { shownDepartment, editLink } from './index.js';
import { songsFor, NOTE_ICON } from './cards.js';

const BACK = raw('<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="m12 4-6 6 6 6"/></svg>');
const CALENDAR = raw('<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><rect x="3" y="4.5" width="14" height="12.5" rx="2.5"/><path d="M3 8.5h14M7 2.5v4M13 2.5v4"/></svg>');

function sentenceCase(name) {
  return name.charAt(0) + name.slice(1).toLowerCase();
}

/* A duty the member's leader was told about after they marked the day off. */
function flagged(service, duty) {
  const flag = (service.needsReplacement || {})[duty];
  if (!flag) return false;
  return canonical(flag.memberName) === ui.me || (!!flag.memberUid && !!session.user && flag.memberUid === session.user.uid);
}

/* What already happened to one of the member's duties here, if anything:
   a change asked, or their leader told after they marked the day off. */
function dutyNote(service, duty, several) {
  const which = several ? ' (' + dutyName(duty) + ')' : '';
  if (openRequestFor(data.requests, data.services, serviceId(service), duty, ui.me)) {
    return html`<p class="sch-yours-note">Change asked${which}. You stay on this duty until your leader answers.</p>`;
  }
  if (flagged(service, duty)) return html`<p class="sch-yours-note">Your leader was told you can't make it${which}.</p>`;
  return '';
}

/* One "Can't make it" for the service (the change request on My Duties).
   With more than one duty still to ask about, it first asks which. */
function cantMake(service, mine) {
  if (!feature('changeRequests') || !isUpcoming(service)) return '';
  const id = serviceId(service);
  const open = mine.filter(item => !openRequestFor(data.requests, data.services, id, item.duty, ui.me) && !flagged(service, item.duty));
  if (!open.length) return '';
  if (open.length === 1) {
    return html`<button type="button" class="sch-cant" data-act="schedule-cant-make" data-service="${id}" data-duty="${open[0].duty}">Can't make it</button>`;
  }
  const picking = ui.schedule.cantPick === id;
  return html`<button type="button" class="sch-cant" data-act="schedule-cant-pick" data-service="${id}" aria-expanded="${picking ? 'true' : 'false'}" aria-controls="sch-cant-which">Can't make it</button>
    ${picking ? html`<div class="sch-cant-which" id="sch-cant-which" role="group" aria-labelledby="sch-cant-which-label">
      <p class="sch-yours-note" id="sch-cant-which-label">Which duty?</p>
      ${open.map(item => html`<button type="button" class="sch-cant-duty" data-act="schedule-cant-make" data-service="${id}" data-duty="${item.duty}">${dutyName(item.duty)}</button>`)}
    </div>` : ''}`;
}

function yourDuty(service, mine) {
  if (!mine.length) return '';
  const several = mine.length > 1;
  return html`<section class="sch-yours" aria-label="${several ? 'Your duties' : 'Your duty'}">
    <p class="sch-yours-label">${several ? 'Your duties' : 'Your duty'}</p>
    <p class="sch-yours-duty">${mine.map(item => dutyName(item.duty)).join(' · ')}</p>
    ${mine.map(item => dutyNote(service, item.duty, several))}
    ${cantMake(service, mine)}
  </section>`;
}

function songCard(songs) {
  if (!songs) return '';
  return html`<section class="sch-songs" aria-label="Songs">
    <span class="sch-songs-tile">${NOTE_ICON}</span>
    <div class="sch-songs-text">
      <p class="sch-songs-label">${songs.titles.length > 1 ? 'Songs' : 'Song'}</p>
      ${songs.titles.map(title => html`<p class="sch-songs-title">${title}</p>`)}
    </div>
    ${songs.confirmed ? html`<span class="sch-chip">Confirmed</span>` : ''}
  </section>`;
}

function flagFor(service, conflicts, name) {
  const conflict = conflicts.find(item => item.name === name);
  if (!conflict) return '';
  const ok = isMarkedOk(service, conflict);
  const words = ok ? 'Two duties, marked OK by a leader' : 'Two duties in this service, needs a look';
  return html`<span class="flag${ok ? ' is-ok' : ''}" title="${words}"><span aria-hidden="true">${ok ? '✓' : '!'}</span><span class="sr-only">${words}</span></span>`;
}

/* The departments with duties here, each with the duties it shows. */
function groupsOf(service) {
  const only = shownDepartment();
  const assignments = service.assignments || {};
  return DEPARTMENTS.filter(department => only === 'All' || department.name === only)
    .map(department => ({ department, duties: department.duties.filter(duty => assignments[duty] || (feature('emptyDuties') && hasDuty(service, duty))) }))
    .filter(group => group.duties.length);
}

/* One card per department, named in sentence case. */
function groupCards(service, list) {
  const assignments = service.assignments || {};
  const conflicts = feature('conflictWarnings') ? doubleDuties(service) : [];
  return list.map(({ department, duties }) => html`<section class="sch-group" aria-label="${department.name}">
    <h3 class="sch-group-name">${sentenceCase(department.name)}</h3>
    <ul class="sch-group-rows">${duties.map(duty => {
      const name = assignments[duty];
      const mine = !!name && name === ui.me;
      return html`<li class="${mine ? 'is-mine' : ''}"><span class="sch-group-duty">${dutyName(duty)}</span>
        <span class="sch-person${name ? '' : ' is-empty'}">${mine ? html`<i aria-hidden="true"></i>You` : name ? nameOf(name) : 'Not filled'}${name ? flagFor(service, conflicts, name) : ''}</span></li>`;
    })}</ul>
  </section>`);
}

export function detailView(service) {
  const id = serviceId(service);
  const mine = dutiesOf(ui.me, [service]);
  const list = groupsOf(service);
  const count = list.reduce((sum, group) => sum + group.duties.length, 0);
  const calendar = mine.length && session.status === 'verified';
  const choir = feature('choirSong') && service.choirSong && ['All', 'Worship'].includes(shownDepartment());
  return html`<article class="sch-detail" data-service="${id}" aria-labelledby="schedule-detail-title">
    <div class="sch-detail-bar">
      <button type="button" class="sch-circle" data-act="schedule-back" data-service="${id}" aria-label="Back to the schedule">${BACK}</button>
      <span class="sch-detail-kind">Service</span>
      ${calendar ? html`<button type="button" class="sch-circle" data-act="calendar-subscribe" aria-label="Add my duties to my calendar">${CALENDAR}</button>` : html`<span class="sch-circle-space"></span>`}
    </div>
    <h2 class="sch-detail-title" id="schedule-detail-title" tabindex="-1" data-vt="service-${serviceId(service)}">${shortDate(service.date)} · ${service.service}${nowTag(service)}</h2>
    <p class="sch-detail-sub">${serviceClock(service)}${service.worship ? ' · ' + service.worship : ''} · ${plural(count, 'duty', 'duties')}</p>
    ${choir ? html`<p class="sch-detail-choir">Choir song · ${service.choirSong}</p>` : ''}
    ${songCard(songsFor(service))}
    ${yourDuty(service, mine)}
    ${list.length ? groupCards(service, list) : html`<p class="sch-empty">Not planned yet.</p>`}
    ${calendar ? html`<button type="button" class="sch-calendar" data-act="calendar-subscribe">${CALENDAR}Add to calendar</button>` : ''}
    ${editLink(service)}
  </article>`;
}
