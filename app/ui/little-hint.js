/* Little's inline hints, drawn where the member is working: a 22px sheep in
   the hint's color, one sentence, one action and a ×. The rules are in
   services/hints.js; this file gathers what they read from the store, draws
   the row and answers its buttons. A dismissed hint is remembered on this
   device by its id; a hint acted on stays away for the rest of the visit.

   Screens call it with one line:
     littleHint('manage-service', { service, context })  a month plan service
     littleHint('duties')                                 My Duties
     littleHint('presider')                               the Presider tab */
import { html } from '../html.js';
import { defineActions } from '../actions.js';
import { data, ui, session, feature, nameOf, canonical, readJSON, writeJSON, readText } from '../store.js';
import { render as redraw, goTo } from '../render.js';
import { notice } from './banners.js';
import { isCurrent } from './components.js';
import { draftOnly } from '../preview.js';
import { hintsFor } from '../services/hints.js';
import { SHEEP } from '../services/alerts.js';
import { departmentOf } from '../config/duties.js';
import { isUpcoming, dutiesOf, serviceId } from '../lib/services.js';
import { todayISO, pacificNow } from '../lib/dates.js';
import { whyNot } from '../lib/availability.js';
import { workload } from '../lib/workload.js';
import { reasonText } from '../lib/reasons.js';
import { canEditDuty } from '../services/access.js';
import { roster, rosterLoaded, profileOf, departments, loadOwnProfiles } from '../services/rosters.js';
import { proposalCount, proposalsIn, saveDuty } from '../services/planner.js';
import { replaceDuty } from '../services/requests.js';
import { viewingAs } from '../services/view-as.js';
import { getSetlist } from '../presider/data.js';
import { departmentsShown, currentScope, serviceById } from '../screens/manage/scope.js';
import { planned, dutyDefaults, atService } from '../screens/manage/plan-cell.js';

const DISMISSED = 'wds-little-hints-dismissed';
const KEEP = 200; // the newest dismissals kept on the device

/* The hints drawn last, by id, so a button finds its hint. */
const shown = new Map();
/* Hints acted on during this visit, and the ones already drawn (only a new
   one fades in: every redraw replaces the markup). */
const acted = new Set();
const seen = new Set();

const dismissed = () => new Set(readJSON(DISMISSED, []));
const hidden = id => acted.has(id) || dismissed().has(id);

/* Workload is the same for every service row in one drawing. */
let load = { services: null, today: '', stats: {} };
function stats() {
  const today = todayISO();
  if (load.services !== data.services || load.today !== today) load = { services: data.services, today, stats: workload(data.services, data.members, today) };
  return load.stats;
}

function manageContext({ service, context }) {
  if (!service || !context || !isUpcoming(service) || proposalCount() || ui.plan.busy || ui.plan.filling) return null;
  const departmentNamed = duty => departmentOf(duty).name;
  const duties = departmentsShown().flatMap(department => department.duties).filter(duty => atService(service, duty) && canEditDuty(duty));
  return {
    service, duties,
    assignments: planned(service, context),
    usual: context.usual(service),
    rosterFor: duty => roster(departmentNamed(duty)),
    rosterReady: duty => rosterLoaded(departmentNamed(duty)) && roster(departmentNamed(duty)).length > 0,
    stats: stats(), history: data.services,
    mode: ui.plan.fillMode || readText('wds-fill-mode', 'pattern'),
    defaults: dutyDefaults(), nameOf, canonical
  };
}

function dutiesContext() {
  if (!ui.me) return null;
  const own = !viewingAs() && !draftOnly && session.status === 'verified' ? departments.own : null;
  if (!viewingAs() && !draftOnly && session.status === 'verified' && !departments.own && !departments.ownError) loadOwnProfiles();
  return { me: ui.me, services: data.services.filter(service => isCurrent(service)), today: todayISO(), own };
}

function presiderContext() {
  if (!ui.me || !feature('songPicker')) return null;
  // The service the planner is opening on counts as picked: the member is there.
  const picked = id => id === ui.songService || ((getSetlist(id) || {}).songs || []).length > 0;
  return { me: ui.me, services: data.services, now: pacificNow().wall, picked };
}

const CONTEXTS = { 'manage-service': manageContext, duties: dutiesContext, presider: presiderContext };
/* How many hints a place shows at once: a service row stays quiet with one. */
const LIMIT = { 'manage-service': 1, duties: 2, presider: 1 };

function row(hint) {
  shown.set(hint.id, hint);
  const fresh = !seen.has(hint.id);
  seen.add(hint.id);
  const go = hint.act.kind === 'availability'
    ? html`<button type="button" class="little-hint-go" data-act="account" data-view="availability">${hint.label}</button>`
    : html`<button type="button" class="little-hint-go" data-act="little-hint-go" data-hint="${hint.id}">${hint.label}</button>`;
  return html`<div class="little-hint is-${hint.tone}${fresh ? ' is-new' : ''}" data-hint="${hint.id}" role="note" aria-label="Little suggests">
    <img class="little-hint-sheep" src="${SHEEP[hint.tone] || SHEEP.none}" width="22" height="22" alt="" aria-hidden="true">
    <p class="little-hint-text">${hint.text}</p>
    ${go}
    <button type="button" class="little-hint-x" data-act="little-hint-dismiss" data-hint="${hint.id}" aria-label="Dismiss this hint">×</button>
  </div>`;
}

/* The hint row (or rows) for one place, or nothing. */
export function littleHint(view, options = {}) {
  const gather = CONTEXTS[view];
  const context = gather && gather(options);
  if (!context) return '';
  const hints = hintsFor(view, context).filter(hint => !hidden(hint.id)).slice(0, LIMIT[view] || 1);
  return hints.length ? html`<div class="little-hints" data-view="${view}">${hints.map(row)}</div>` : '';
}

/* ---- actions ---- */

/* Fade the row out, then take it away (the next drawing leaves it out too). */
function leave(id) {
  document.querySelectorAll('.little-hint').forEach(el => {
    if (el.dataset.hint !== id) return;
    el.classList.add('is-leaving');
    const done = () => { const group = el.parentElement; el.remove(); if (group && !group.children.length) group.remove(); };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) setTimeout(done, 160);
    else setTimeout(done, 320);
  });
}

/* The same path as choosing a name in the month plan: the one rule for who
   can take a duty, then saveDuty. A duty flagged for replacement goes
   through the server's replacement, as in a service's details. */
async function assign(act) {
  const service = serviceById(act.service);
  if (!service) { redraw(); return; }
  if (!isUpcoming(service)) { notice(reasonText('service-started'), true); redraw(); return; }
  const profile = profileOf(departmentOf(act.duty).name, act.uid);
  if (!profile) { notice(nameOf(act.name) + ' is no longer on the department list.', true); redraw(); return; }
  const why = whyNot(profile, service, act.duty, planned(service, { proposals: proposalsIn(currentScope()) }));
  if (why) { notice(nameOf(profile.memberName) + ' cannot take it there: ' + reasonText(why), true); redraw(); return; }
  if (act.flagged) {
    await replaceDuty(service, act.duty, profile.memberUid);
    notice('Replacement saved.');
    return;
  }
  await saveDuty(service, act.duty, profile);
}

function openDay(date) {
  // My Duties rows open in place, keyed "service:duty" (screens/my-duties.js).
  const keys = dutiesOf(ui.me, data.services.filter(service => service.date === date)).map(item => serviceId(item.service) + ':' + item.duty);
  keys.forEach(key => { ui.expanded['duty:' + key] = true; });
  redraw();
  const head = keys.length && document.querySelector('#view [data-act="duty-row"][data-key="' + CSS.escape(keys[0]) + '"]');
  const row = head && head.closest('.duty-item');
  if (row) row.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

defineActions({
  'little-hint-go': {
    allowed: el => {
      const hint = shown.get(el.dataset.hint);
      if (!hint) return false;
      return hint.act.kind === 'assign' ? canEditDuty(hint.act.duty) : true;
    },
    run: el => {
      const hint = shown.get(el.dataset.hint);
      acted.add(hint.id);
      leave(hint.id);
      if (hint.act.kind === 'assign') return assign(hint.act);
      if (hint.act.kind === 'day') return openDay(hint.act.date);
      if (hint.act.kind === 'songs') return goTo('songs', { service: hint.act.service });
      return undefined;
    }
  },
  'little-hint-dismiss': {
    public: true,
    run: el => {
      const id = el.dataset.hint;
      const list = readJSON(DISMISSED, []).filter(item => item !== id);
      list.push(id);
      writeJSON(DISMISSED, list.slice(-KEEP));
      leave(id);
    }
  }
});
