/* Little's inline hints: one short suggestion where the member is working,
   with one action, instead of waiting for the chat. Every hint comes from
   the app's own rules on real data: Fill (lib/fill.js) for an empty duty,
   the replacement suggestions (lib/workload.js) for a double duty or someone
   who asked off.
   Nothing here reads the store or draws; ui/little-hint.js gathers the
   context and draws the row. Each hint:
     { id, tone, text, label, act: { kind, ...data } }
   `id` is what a dismissal remembers on the device, so it names the exact
   suggestion (a different person or day is a new hint). `tone` picks the
   sheep: x (red), warning (yellow), check (green), bell (orange), info
   (blue). Hints come in order of importance; the row shows the first one
   not dismissed.

   hintsFor('manage-service', { service, assignments, duties, usual,
     rosterFor, rosterReady, stats, history, mode, defaults, nameOf, canonical })
     One service in the month plan. `assignments` are its duties as the
     planner shows them; `duties` the ones this leader can change there;
     `usual` the ones it usually has filled.
   (My Duty and the Presider tab have no hint: its guided home already says when no
   songs are picked yet.) */
import { fill } from '../lib/fill.js';
import { suggestReplacements } from '../lib/workload.js';
import { whyNot } from '../lib/availability.js';
import { openDoubleDuties } from '../lib/conflicts.js';
import { serviceId } from '../lib/services.js';
import { dutyName } from '../config/duties.js';

const DAY_MS = 864e5;
/* "Usually takes it": held this duty at least twice in the 8 weeks before. */
const USUAL_WEEKS = 8, USUAL_TIMES = 2;

const plain = name => name;

/* ---- Manage: one service ---- */

/* The best replacement for `duty` at the service as shown, leaving out `name`. */
function replacement(ctx, duty, name) {
  const service = Object.assign({}, ctx.service, { assignments: ctx.assignments });
  return suggestReplacements(service, duty, ctx.rosterFor(duty) || [], ctx.stats || {}, { exclude: name, limit: 1 })[0] || null;
}

const assign = (id, duty, profile, extra = {}) => Object.assign({ kind: 'assign', service: id, duty, uid: profile.memberUid, name: profile.memberName }, extra);

/* Someone on a duty who marked the day off, or told their leader they can
   no longer make it: replace them with the best suggestion. */
function askedOff(ctx, id, nameOf) {
  const out = [];
  ctx.duties.forEach(duty => {
    const holder = ctx.assignments[duty];
    if (!holder || !ctx.rosterReady(duty)) return;
    const profile = (ctx.rosterFor(duty) || []).find(item => item.memberName === holder);
    const marker = ((ctx.service.needsReplacement || {})[duty]) || null;
    const flagged = !!(marker && marker.memberName && (ctx.canonical || plain)(marker.memberName) === holder);
    if (!flagged && !(profile && whyNot(profile, ctx.service, duty) === 'target-unavailable')) return;
    const next = replacement(ctx, duty, holder);
    if (!next) return;
    out.push({
      id: ['asked', id, duty, holder, next.memberName].join('|'), tone: 'x',
      text: nameOf(holder) + ' asked off this day. Replace with ' + nameOf(next.memberName) + '?',
      label: 'Replace', act: assign(id, duty, next, { flagged })
    });
  });
  return out;
}

/* Someone with two duties that may not go together (and no leader marked
   OK): move the later one, of those this leader can change, to the best
   suggestion. */
function doubled(ctx, id, nameOf) {
  const out = [];
  openDoubleDuties(Object.assign({}, ctx.service, { assignments: ctx.assignments })).forEach(({ name, duties }) => {
    const duty = duties.slice().reverse().find(item => ctx.duties.includes(item) && ctx.rosterReady(item));
    const next = duty && replacement(ctx, duty, name);
    if (!next) return;
    out.push({
      id: ['double', id, name, duty, next.memberName].join('|'), tone: 'warning',
      text: nameOf(name) + ' has two duties in this service. Swap ' + dutyName(duty) + ' to ' + nameOf(next.memberName) + '?',
      label: 'Swap', act: assign(id, duty, next)
    });
  });
  return out;
}

/* How often `name` held `duty` in the weeks before the service. */
function heldLately(history, service, duty, name) {
  const from = new Date(Date.parse(service.date + 'T12:00:00Z') - USUAL_WEEKS * 7 * DAY_MS).toISOString().slice(0, 10);
  return (history || []).filter(other => other && other.date >= from && other.date < service.date && (other.assignments || {})[duty] === name).length;
}

/* The first empty duty the service usually has, with Fill's own pick. */
function empty(ctx, id, nameOf) {
  const open = ctx.duties.filter(duty => ctx.usual.includes(duty) && !ctx.assignments[duty] && ctx.rosterReady(duty));
  if (!open.length) return [];
  const service = Object.assign({}, ctx.service, { assignments: ctx.assignments });
  const mode = ctx.mode === 'random' ? 'auto' : (ctx.mode || 'pattern');
  const { proposals } = fill([service], open, duty => ctx.rosterFor(duty) || [], ctx.stats || {},
    { mode, history: ctx.history || [], defaults: ctx.defaults || {} });
  const pick = proposals[0];
  if (!pick) return [];
  const usually = heldLately(ctx.history, ctx.service, pick.duty, pick.memberName) >= USUAL_TIMES;
  return [{
    id: ['empty', id, pick.duty, pick.memberName].join('|'), tone: 'check',
    text: nameOf(pick.memberName) + (usually ? ' is free and usually takes ' : ' is free for ') + dutyName(pick.duty) + '. Give it to them?',
    label: 'Give it', act: assign(id, pick.duty, { memberUid: pick.memberUid, memberName: pick.memberName })
  }];
}

function manageService(ctx) {
  if (!ctx || !ctx.service || !(ctx.duties || []).length) return [];
  const id = serviceId(ctx.service);
  const nameOf = ctx.nameOf || plain;
  const full = Object.assign({ usual: [], assignments: ctx.service.assignments || {}, rosterReady: () => true }, ctx);
  return askedOff(full, id, nameOf).concat(doubled(full, id, nameOf), empty(full, id, nameOf));
}

const VIEWS = { 'manage-service': manageService };

export function hintsFor(view, context) {
  const rule = VIEWS[view];
  return rule ? rule(context) : [];
}
