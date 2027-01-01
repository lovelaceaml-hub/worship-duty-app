'use strict';

/* What Little can look up for a question, beyond the month it is given: any
   date, anyone's record, who can take a duty, what is open, rosters and
   availability, requests and songs.

   Each lookup only reads. What it returns follows what the signed-in member
   may see in the app, decided here from their role and never from the
   question or from the model:
   - everyone: the schedule (a member of a separate department only alone
     sees its duties), songs, and their own record, profile and requests;
   - a department's leader: its rosters, availability, totals, open duties
     and requests, as in Manage; an administrator, every department's;
   - a member asking who can take their own duty gets names only while Swaps
     is on (Manage, Features), when My Duty shows the same.
   Members are codes (assistant-people.js). Notes other people wrote on a
   request are never returned.

   Nothing here knows the model or Firebase callables, so the module can move
   to another app with its data readers. */
const authz = require('./department-auth.js');
const permissions = require('./permissions.js');
const { PRAYER_DUTIES, USHER_DUTIES } = require('./permissions-data.js');
const { swapOptions, whyNot } = require('./swaps.js');
const { canonicalAssignments, dutyName } = require('./names.js');
const { switchOn } = require('./app-docs.js');
const { addDays, hasStarted, isCalendarDate, startClock } = require('./time.js');
const { dutyByLabel, serviceKey, key, clean } = require('./planner-table.js');

const MAX_LINES = 60;
const MAX_TEXT = 14_000;  // characters one lookup may return
const MAX_QUESTION_TEXT = 45_000; // and all the lookups of one question
const MAX_DAYS = 800;
const MAX_REQUESTS = 500;
const MAX_SLOTS = 4;
const MAX_PEOPLE = 12;
const SEEN_BY_ALL = Object.values(permissions.DEPARTMENT_DUTIES).flat().length;
const BUSY_DAYS = 56;     // "the last 8 weeks", as in Manage
const LAST_SERVED_DAYS = 365;

const LABELS = {
  find_services: 'the schedule', member_record: 'serving records', serving_totals: 'serving totals', find_replacements: 'who can take the duty',
  open_duties: 'open duties', department_members: 'department members and availability', requests: 'requests', songs: 'songs'
};

const field = description => ({ type: 'string', description });
const DATE = 'YYYY-MM-DD, or empty';
const PERSON = 'MEMBER_# code, or the name as typed; "me" for the signed-in member; empty for anyone';
const DEPARTMENT = 'Exact department name, or empty for all the member may see';
const tool = (name, description, properties) => ({ type: 'function', name, description, strict: true,
  parameters: { type: 'object', additionalProperties: false, required: Object.keys(properties), properties } });

const TOOLS = Object.freeze([
  tool('find_services', 'Services and who serves, on any date past or coming. Use it for who served or serves, when someone last or next serves, and what a day holds. With person, only that member’s duties are listed.', {
    from: field(DATE + ' (empty: today)'), to: field(DATE + ' (empty: 60 days after from)'), person: field(PERSON),
    duty: field('Duty name, or empty'), department: field(DEPARTMENT), service: field('Morning, Afternoon, Evening or another label, or empty'),
    worship: field('Sabbath Day, Third Day or a feast name, or empty'), order: { type: 'string', enum: ['earliest', 'latest'], description: 'latest lists the newest first' }
  }),
  tool('member_record', 'How often one member serves: totals by duty, the last 4 and 8 weeks, what is coming, last and next date.', {
    person: field(PERSON + ' (empty: me)'), from: field(DATE + ' (empty: a year ago)'), to: field(DATE + ' (empty: today)')
  }),
  tool('serving_totals', 'Compares members of the departments the asker leads: who serves most, least, or has waited longest.', {
    department: field(DEPARTMENT), duty: field('Duty name, or empty for every duty'), from: field(DATE + ' (empty: 8 weeks ago)'), to: field(DATE + ' (empty: today)'),
    order: { type: 'string', enum: ['most', 'least', 'longest_ago'] }
  }),
  tool('find_replacements', 'Who can take a duty at a service, best first, by the app’s own rules (can take the duty, available, not already serving). Use it whenever someone asks who can replace, cover, fill in for or swap with a member, or who can fill an empty duty.', {
    person: field(PERSON + '. Whose duty it is; use "me" for "replace me"'), date: field(DATE + ' (empty: their next duty)'),
    service: field('Service label, or empty for every service that day'), duty: field('Duty name, or empty for every duty they hold')
  }),
  tool('open_duties', 'Usual duties still empty, duties that need a replacement, and members with two duties at once, in the departments the asker leads.', {
    from: field(DATE + ' (empty: today)'), to: field(DATE + ' (empty: 28 days after from)'), department: field(DEPARTMENT)
  }),
  tool('department_members', 'Who is in a department, the duties each can take, whether they can be scheduled and when they are available. For "me": the member’s own departments, duties and availability.', {
    department: field(DEPARTMENT), person: field(PERSON)
  }),
  tool('requests', 'Change requests, swaps and asks to cover that the member may see, with their status.', {
    state: { type: 'string', enum: ['open', 'all'] }, department: field(DEPARTMENT)
  }),
  tool('songs', 'With song: every date it was sung and where it is planned. Without: the songs of each service between two dates, past or coming.', {
    song: field('Song number or words of its title, or empty'), from: field(DATE), to: field(DATE), service: field('Service label, or empty')
  })
]);

const weekday = iso => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short' }).format(new Date(iso + 'T12:00:00Z'));
/* "2026-07-18 Sat Morning 09:00" */
const serviceLine = service => [service.date, weekday(service.date), service.worship && service.worship !== 'Sabbath Day' ? service.worship : '',
  service.service, startClock(service)].filter(Boolean).join(' ');
const inOrder = (a, b) => a.date.localeCompare(b.date) || startClock(a).localeCompare(startClock(b));
const plain = value => clean(value).replace(/\s+/g, ' ').toLowerCase();

/* Whether a service has a duty at all, as app/lib/worship.js hasDuty. */
function hasDuty(service, duty) {
  const worship = plain(service.worship) || 'sabbath day';
  const feast = !['sabbath day', 'third day', 'prayer week', 'preaching week'].includes(worship);
  if (duty === 'Prayer of Thanks') return plain(service.service) === 'morning' && (worship === 'sabbath day' || feast);
  if (duty === 'Closing Prayer') return worship === 'sabbath day' || worship === 'third day';
  return true;
}

const REASONS = {
  'target-inactive': 'inactive', 'target-ineligible': 'does not take this duty', 'target-not-schedulable': 'not set to be scheduled',
  'target-unavailable': 'not available then', 'already-serving': 'already serves in that service', 'invalid-target-profile': 'profile needs correction'
};

/* context: { db, actor, config, settings, people, visible (Set of duties),
   now, songs: { list(), find(list, text) } } */
function createLookups({ db, actor, config, settings, people, visible, now, today, songs }) {
  const { token, canonical } = people;
  const me = canonical(actor.memberName);
  const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
  const admin = permissions.isAdmin(actor, config);
  const led = permissions.DEPARTMENTS.filter(department => permissions.canManageDepartment(actor, department, config));
  const okPairs = permissions.okPairsOf(settings);
  const showsPast = switchOn(settings, 'pastServices') || led.length > 0;
  const swapsOn = switchOn(settings, 'swaps', false);
  const slots = [];        // the duties whose candidates a leader was given
  const failures = new Map();
  const loaded = new Map();
  let spent = 0;
  // A read that failed is not kept, so the lookup can be tried again.
  const once = (id, read) => {
    if (!loaded.has(id)) loaded.set(id, read().catch(error => { loaded.delete(id); throw error; }));
    return loaded.get(id);
  };
  const masked = text => people.hide(text);
  const lineOf = service => masked(serviceLine(service));

  /* ---- reading ---- */

  const services = (from, to) => once('schedule|' + from + '|' + to, async () =>
    (await db.collection('schedule').where('date', '>=', from).where('date', '<=', to).get()).docs
      .map(doc => ({ ...doc.data(), id: doc.id })).filter(service => isCalendarDate(service.date))
      .map(service => ({ ...service, assignments: canonicalAssignments(service.assignments, name => canonical(name)) })).sort(inOrder));
  const roster = department => once('roster|' + department, async () =>
    (await db.collection('departments').doc(department).collection('members').get()).docs
      .map(doc => authz.profileForScheduling({ memberUid: doc.id, departmentId: department, ...doc.data() })).filter(Boolean)
      .map(profile => ({ ...profile, memberName: canonical(profile.memberName || profile.member) })).filter(profile => profile.memberName));
  const ownProfiles = () => once('own', async () => (await Promise.all(permissions.DEPARTMENTS.map(async department => {
    const doc = await db.collection('departments').doc(department).collection('members').doc(actor.uid).get();
    return doc.exists ? authz.profileForScheduling({ memberUid: actor.uid, departmentId: department, ...doc.data() }) : null;
  }))).filter(Boolean));

  /* ---- arguments ---- */

  class Ask extends Error {}   // something the model can put right or say
  const date = (value, fallback) => {
    const text = clean(value);
    if (!text) return fallback;
    if (!isCalendarDate(text)) throw new Ask('Give dates as YYYY-MM-DD.');
    return text;
  };
  const span = (from, to) => {
    if (to < from) throw new Ask('The to date is before the from date.');
    const last = addDays(from, MAX_DAYS);
    return to > last ? last : to;
  };
  const dutyOf = value => {
    if (!clean(value)) return '';
    const duty = dutyByLabel.get(key(value));
    if (!duty) throw new Ask('There is no duty with that name.');
    return duty;
  };
  const departmentOf = value => {
    const text = clean(value);
    if (!text) return '';
    const department = permissions.DEPARTMENTS.find(name => plain(name) === plain(text));
    if (!department) throw new Ask('There is no department with that name. They are: ' + permissions.DEPARTMENTS.join(', ') + '.');
    return department;
  };
  const personOf = value => {
    const text = clean(value);
    if (!text) return '';
    if (/^(?:me|myself|i|my)$/i.test(text)) return me;
    const found = people.find(text);
    if (found.length === 1) return found[0];
    throw new Ask(found.length ? 'More than one member has that name: ' + found.map(token).join(', ') + '. Ask which one is meant.'
      : 'No member was found with that name. Ask for the name as it is on the schedule.');
  };
  /* The departments a leader's lookup covers, or why there are none. */
  const ledFor = (department, what) => {
    const covered = department ? led.filter(name => name === department) : led;
    return covered.length ? covered : { notAllowed: what + (led.length ? ' only for the departments this member leads: ' + led.join(', ') + '.'
      : ' only for department leaders and administrators. This member can ask their leader.') };
  };
  const mayProfile = async name => {
    if (same(name, me) || admin) return true;
    for (const department of led) if ((await roster(department)).some(profile => same(profile.memberName, name))) return true;
    return false;
  };
  const short = (lines, limit = MAX_TEXT) => {
    const kept = [];
    let size = 0;
    for (const line of lines) {
      size += line.length + 1;
      if (kept.length >= MAX_LINES || size > limit) break;
      kept.push(line);
    }
    return { total: lines.length, ...(kept.length < lines.length ? { onlyFirst: kept.length } : {}), lines: kept };
  };

  /* ---- counting ---- */

  /* name (lower case) -> what they held, each { service, duty }. */
  function held(list, wanted = () => true) {
    const out = new Map();
    list.forEach(service => Object.entries(service.assignments).forEach(([duty, name]) => {
      if (!name || !wanted(duty)) return;
      const id = name.toLowerCase();
      if (!out.has(id)) out.set(id, []);
      out.get(id).push({ service, duty });
    }));
    return out;
  }
  function totals(items = []) {
    const past = items.filter(item => hasStarted(item.service, now)), coming = items.filter(item => !hasStarted(item.service, now));
    const since = days => past.filter(item => item.service.date >= addDays(today, -days)).length;
    return { past4Weeks: since(28), past8Weeks: since(BUSY_DAYS), comingUp: coming.length,
      lastServed: past.length ? past.at(-1).service.date : '', nextDuty: coming.length ? coming[0].service.date : '' };
  }
  const around = () => services(addDays(today, -LAST_SERVED_DAYS), addDays(today, LAST_SERVED_DAYS));

  /* ---- the lookups ---- */

  async function findServices(args) {
    let from = date(args.from, clean(args.to) && clean(args.to) < today ? addDays(date(args.to), -60) : today);
    if (!showsPast && from < today) from = today;
    const to = span(from, date(args.to, addDays(from, 60)));
    const person = personOf(args.person), duty = dutyOf(args.duty), department = departmentOf(args.department);
    if (duty && !visible.has(duty)) return { notAllowed: 'This member does not see that duty.' };
    const shown = name => visible.has(name) && (!duty || name === duty) && (!department || permissions.DEPARTMENT_DUTIES[department].includes(name));
    const label = clean(args.service), worship = plain(args.worship);
    let list = (await services(from, to)).filter(service => (!label || serviceKey(service.service) === serviceKey(label)) &&
      (!worship || (plain(service.worship) || 'sabbath day') === worship))
      .map(service => ({ service, duties: Object.entries(service.assignments).filter(([name, holder]) => holder && shown(name) && (!person || same(holder, person))) }));
    if (person) list = list.filter(item => item.duties.length);
    if (args.order === 'latest') list.reverse();
    return { from, to, ...short(list.map(({ service, duties }) => lineOf(service) + ' · ' +
      (duties.map(([name, holder]) => dutyName(name) + ' ' + token(holder)).join('; ') || (visible.size < SEEN_BY_ALL ? 'no duty this member can see' : 'no one assigned')))) };
  }

  async function memberRecord(args) {
    const name = personOf(args.person) || me;
    if (!await mayProfile(name)) {
      return { notAllowed: 'Totals about another member are only for the leaders of a department they are in. Their dates on the schedule can be found with find_services.' };
    }
    const from = date(args.from, addDays(today, -365)), to = span(from, date(args.to, today));
    const inRange = held(await services(from, to)).get(name.toLowerCase()) || [];
    const byDuty = {};
    inRange.forEach(({ duty }) => { byDuty[dutyName(duty)] = (byDuty[dutyName(duty)] || 0) + 1; });
    return { member: token(name), from, to, dutiesInRange: inRange.length, byDuty, ...totals(held(await around()).get(name.toLowerCase())) };
  }

  async function servingTotals(args) {
    const duty = dutyOf(args.duty);
    const covered = ledFor(duty ? permissions.departmentForDuty(duty) : departmentOf(args.department), 'Totals can be compared');
    if (covered.notAllowed) return covered;
    const from = date(args.from, addDays(today, -BUSY_DAYS)), to = span(from, date(args.to, today));
    const wanted = name => !duty || name === duty;
    const range = held(await services(from, to), wanted), all = held(await around(), wanted);
    const members = new Map();
    for (const department of covered) {
      (await roster(department)).filter(profile => profile.status === 'active' && (!duty || profile.eligibleDuties.includes(duty)))
        .forEach(profile => members.set(profile.memberName.toLowerCase(), profile.memberName));
    }
    const rows = Array.from(members, ([id, name]) => ({ name, count: (range.get(id) || []).length, ...totals(all.get(id)) }));
    const rank = { most: (a, b) => b.count - a.count, least: (a, b) => a.count - b.count, longest_ago: (a, b) => a.lastServed.localeCompare(b.lastServed) }[args.order] || (() => 0);
    rows.sort((a, b) => rank(a, b) || a.name.localeCompare(b.name));
    return { from, to, duty: duty ? dutyName(duty) : 'every duty in any department', departments: covered, activeMembers: rows.length,
      ...short(rows.map(row => token(row.name) + ' · ' + row.count + ' in range · ' + row.comingUp + ' coming up · last ' + (row.lastServed || 'none in a year') + ' · next ' + (row.nextDuty || 'none'))) };
  }

  /* Who can take `duty`, in the order Manage suggests them (app/lib/workload.js
     suggestReplacements): for an usher duty someone praying in that service,
     then the lightest recent load, then whoever served longest ago; someone
     set to Manual only comes last. */
  async function candidates(service, duty, department) {
    const holder = service.assignments[duty] || '';
    const manual = new Set(((settings.manualOnly || {})[department] || []).map(name => canonical(name).toLowerCase()));
    const load = held(await around());
    const free = [], left = {};
    const all = await roster(department);
    all.filter(profile => !same(profile.memberName, holder)).forEach(profile => {
      const name = profile.memberName;
      // The schedule holds names, so two people with one name cannot be told apart.
      if (all.filter(other => same(other.memberName, name)).length > 1) {
        const shared = left['two people have this name'] ||= [];
        if (!shared.includes(token(name))) shared.push(token(name));
        return;
      }
      const why = whyNot(profile, service, duty, { ...service.assignments, [duty]: name }, okPairs, canonical);
      if (why) { if (!['target-inactive', 'target-ineligible'].includes(why)) (left[REASONS[why] || why] = left[REASONS[why] || why] || []).push(token(name)); return; }
      const counted = totals(load.get(name.toLowerCase()));
      const here = Object.entries(service.assignments).filter(([other, who]) => other !== duty && same(who, name)).map(([other]) => other);
      const sameDay = (load.get(name.toLowerCase()) || []).filter(item => item.service.date === service.date && item.service.id !== service.id);
      free.push({ name, uid: profile.memberUid, manual: manual.has(name.toLowerCase()) ? 1 : 0,
        praying: USHER_DUTIES.includes(duty) && here.some(other => PRAYER_DUTIES.includes(other)) ? 0 : 1,
        busy: counted.past8Weeks + counted.comingUp, last: counted.lastServed, here, sameDay });
    });
    free.sort((a, b) => a.manual - b.manual || a.praying - b.praying || a.busy - b.busy || a.last.localeCompare(b.last) || a.name.localeCompare(b.name));
    return { free, left };
  }

  async function findReplacements(args) {
    const duty = dutyOf(args.duty);
    const named = personOf(args.person);
    const label = clean(args.service);
    const day = date(args.date, '');
    const coming = (await services(today, addDays(today, LAST_SERVED_DAYS))).filter(service => !hasStarted(service, now));
    const fits = service => !label || serviceKey(service.service) === serviceKey(label);
    const person = named || (duty ? '' : me);
    const holds = service => Object.entries(service.assignments).filter(([name, holder]) => visible.has(name) && (!duty || name === duty) && same(holder, person)).map(([name]) => name);
    let found;
    if (person) {
      const theirs = coming.filter(fits).flatMap(service => holds(service).map(name => ({ service, duty: name })));
      found = theirs.filter(item => (day ? item.service.date === day : item.service.date === theirs[0].service.date));
      if (!found.length) {
        return { noDuty: token(person) + ' has no ' + (duty ? dutyName(duty) + ' ' : '') + 'duty ' + (day ? 'on ' + day + ' ' + weekday(day) : 'coming up') + (label ? ' at ' + label : '') + '.',
          theirNextDuties: theirs.slice(0, 5).map(item => lineOf(item.service) + ' · ' + dutyName(item.duty)) };
      }
    } else {
      if (!visible.has(duty)) return { notAllowed: 'This member does not see that duty.' };
      if (!day) throw new Ask('Give the date of the service.');
      found = coming.filter(service => service.date === day && fits(service) && hasDuty(service, duty)).map(service => ({ service, duty }));
      if (!found.length) return { noService: 'No service still to come matches ' + day + (label ? ' ' + label : '') + '.' };
    }
    const out = [];
    for (const item of found.slice(0, MAX_SLOTS)) {
      const { service } = item;
      const holder = service.assignments[item.duty] || '';
      const department = permissions.departmentForDuty(item.duty);
      const slot = { service: lineOf(service), duty: dutyName(item.duty), now: holder ? token(holder) : 'empty' };
      const leads = led.includes(department);
      const own = same(holder, me);
      if (!leads && !(own && swapsOn)) {
        out.push({ ...slot, notAllowed: own ? 'Who is free is only shown to the department’s leaders while Swaps is off. Offer to send this member’s leader a change request for this duty.'
          : 'Who can take this duty is only shown to the ' + department + ' leaders.' });
        continue;
      }
      // A member who does not lead sees what Swap in My Duty offers, by its own rule, and nothing more about anyone.
      if (!leads) {
        const mine = (await ownProfiles()).find(profile => profile.departmentId === department);
        if (!mine) {
          out.push({ ...slot, notAllowed: 'This member is not in the ' + department + ' department. Offer to send its leader a change request.' });
          continue;
        }
        const partners = swapOptions({ departmentId: department, requester: { ...mine, memberName: me }, service: { id: service.id, data: service }, duty: item.duty,
          profiles: await roster(department), services: coming.map(other => ({ id: other.id, data: other })), okPairs, canonical, at: now });
        const trades = partners.filter(partner => !partner.oneWay).map(partner => token(partner.memberName) + ' · for ' +
          partner.returns.slice(0, 3).map(back => dutyName(back.duty) + ' on ' + back.date + ' ' + back.service).join(' or '));
        out.push({ ...slot, canTakeIt: Array.from(new Set(partners.filter(partner => partner.oneWay).map(partner => token(partner.memberName)))),
          ...(trades.length ? { onlyByTradingDuties: trades } : {}), next: 'The member can offer the duty, or a trade, with Swap in My Duty.' });
        continue;
      }
      const { free, left } = await candidates(service, item.duty, department);
      const words = candidate => [candidate.busy + ' duties in the last 8 weeks and coming up', candidate.last ? 'last served ' + candidate.last : 'has not served in a year',
        candidate.here.length ? 'also ' + candidate.here.map(dutyName).join(' and ') + ' in this service' : '',
        candidate.sameDay.length ? 'also serves that day: ' + candidate.sameDay.map(other => other.service.service + ' ' + dutyName(other.duty)).join(', ') : '',
        candidate.manual ? 'set to Manual only, so only by a leader’s own choice' : ''].filter(Boolean).join(' · ');
      slots.push({ serviceId: service.id, date: service.date, service: service.service, duty: item.duty, current: holder,
        people: free.slice(0, 5).map(candidate => ({ memberName: candidate.name, busy: candidate.busy, sameDay: candidate.sameDay.length > 0 })) });
      out.push({ ...slot, bestFirst: free.slice(0, MAX_PEOPLE).map(candidate => token(candidate.name) + ' · ' + words(candidate)),
        free: free.length, cannot: Object.fromEntries(Object.entries(left).map(([why, list]) => [why, list.slice(0, 20)])) });
    }
    return { duties: out, ...(found.length > MAX_SLOTS ? { notShown: found.length - MAX_SLOTS } : {}) };
  }

  async function openDuties(args) {
    const covered = ledFor(departmentOf(args.department), 'Open duties are listed');
    if (covered.notAllowed) return covered;
    const from = date(args.from, today) < today ? today : date(args.from, today), to = span(from, date(args.to, addDays(from, 28)));
    const own = covered.flatMap(department => permissions.DEPARTMENT_DUTIES[department]);
    // The usual duties of each kind of service, as app/lib/fill.js fillDuties.
    const kind = service => (service.worship || '') + '|' + (service.service || '');
    const usual = new Map();
    (await services(addDays(today, -365), addDays(today, -1))).forEach(service => Object.entries(service.assignments).forEach(([duty, name]) => {
      if (!name) return;
      if (!usual.has(kind(service))) usual.set(kind(service), new Set());
      usual.get(kind(service)).add(duty);
    }));
    const empty = [], replace = [], double = [];
    let count = 0;
    (await services(from, to)).filter(service => !hasStarted(service, now)).forEach(service => {
      const seen = usual.get(kind(service));
      const open = own.filter(duty => hasDuty(service, duty) && (!seen || seen.has(duty)) && !service.assignments[duty]);
      count += open.length;
      if (open.length) empty.push(lineOf(service) + ' · ' + open.map(dutyName).join(', '));
      own.forEach(duty => {
        const flag = (service.needsReplacement || {})[duty], holder = service.assignments[duty];
        if (flag && holder && same(canonical(flag.memberName), holder)) replace.push(lineOf(service) + ' · ' + dutyName(duty) + ' · ' + token(holder) + ' is not available');
      });
      const mine = new Map();
      Object.entries(service.assignments).forEach(([duty, name]) => { if (name) mine.set(name, (mine.get(name) || []).concat(duty)); });
      mine.forEach((duties, name) => {
        const marked = Object.entries(service.conflictOk || {}).find(([who]) => same(canonical(who), name))?.[1];
        const ok = Array.isArray(marked) && marked.length === duties.length && duties.every(duty => marked.includes(duty));
        if (!ok && duties.some(duty => own.includes(duty)) && !permissions.dutiesAllowedTogether(duties, okPairs)) {
          double.push(lineOf(service) + ' · ' + token(name) + ' has ' + duties.map(dutyName).join(' and '));
        }
      });
    });
    return { from, to, departments: covered, emptyDuties: count, empty: short(empty, MAX_TEXT / 2), needsReplacement: short(replace, MAX_TEXT / 4), doubleDuties: short(double, MAX_TEXT / 4) };
  }

  function availabilityWords(profile) {
    const weekly = Object.entries(profile.availability.recurring).filter(([, status]) => status === 'unavailable').map(([time]) => time);
    const days = Object.entries(profile.availability.exceptions).filter(([day]) => day >= today).sort(([a], [b]) => a.localeCompare(b)).slice(0, 15)
      .map(([day, times]) => day + ' ' + Object.entries(times).map(([time, status]) => (time === '*' ? 'all day' : time) + ' ' + status).join(', '));
    return [weekly.length ? 'never at ' + weekly.join(', ') : '', days.length ? 'days: ' + days.join('; ') : ''].filter(Boolean).join(' · ') || 'no days marked, so counted as available';
  }

  async function departmentMembers(args) {
    const department = departmentOf(args.department), person = personOf(args.person);
    if (same(person, me) && !led.includes(department)) { // their own profile, whoever leads it
      const own = (await ownProfiles()).filter(profile => !department || profile.departmentId === department);
      if (!own.length) return { noProfile: 'This member is not in ' + (department ? 'the ' + department : 'any') + ' department.' };
      return { member: token(me), departments: own.map(profile => profile.departmentId + ' · ' + profile.status + ' · can take ' + (profile.eligibleDuties.map(dutyName).join(', ') || 'no duty yet') +
        (profile.schedulable ? '' : ' · not set to be scheduled') + ' · ' + availabilityWords(profile)) };
    }
    const covered = ledFor(department, 'Members and availability are shown');
    if (covered.notAllowed) return covered;
    const lines = [], leaders = {};
    for (const name of covered) {
      const named = ((config.departmentLeaders || {})[name] || []).filter(leader => typeof leader === 'string');
      if (named.length) leaders[name] = named.map(token);
      const manual = ((settings.manualOnly || {})[name] || []).map(canonical);
      (await roster(name)).filter(profile => !person || same(profile.memberName, person)).sort((a, b) => a.status.localeCompare(b.status) || a.memberName.localeCompare(b.memberName))
        .forEach(profile => lines.push([name, token(profile.memberName), profile.status, 'can take ' + (profile.eligibleDuties.map(dutyName).join(', ') || 'no duty yet'),
          profile.schedulable ? '' : 'not set to be scheduled', manual.some(who => same(who, profile.memberName)) ? 'Manual only' : '', availabilityWords(profile)].filter(Boolean).join(' · ')));
    }
    return { ...(person ? {} : { leaders }), ...short(lines) };
  }

  async function requests(args) {
    const department = departmentOf(args.department);
    const covered = department ? led.filter(name => name === department) : led;
    const read = async (name, queries) => {
      const found = new Map();
      for (const query of queries) (await query(db.collection(name)).get()).docs.forEach(doc => found.set(doc.id, { ...doc.data(), id: doc.id }));
      return Array.from(found.values()).filter(item => !department || item.department === department).sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));
    };
    const open = args.state !== 'all';
    const ofLed = states => covered.length ? [ref => (open ? ref.where('department', 'in', covered).where('status', 'in', states) : ref.where('department', 'in', covered)).limit(MAX_REQUESTS)] : [];
    const list = await read('requests', [ref => ref.where('requesterUid', '==', actor.uid), ref => ref.where('partnerUid', '==', actor.uid), ...ofLed(['pending', 'accepted'])]);
    const asks = await read('coverAsks', [ref => ref.where('askedUid', '==', actor.uid), ...ofLed(['asking'])]);
    const byId = new Map((await services(addDays(today, -1), addDays(today, LAST_SERVED_DAYS))).map(service => [service.id, service]));
    // As app/lib/requests.js shownStatus: a request ends when the duty changed or the service began.
    const status = item => {
      if (!['pending', 'accepted'].includes(item.status)) return item.status;
      const service = byId.get(item.svcId) || { date: item.date, service: item.service };
      if (hasStarted(service, now)) return 'past';
      // An exchange needs both services ahead (app/lib/swaps.js swapStatus).
      if (item.returnDuty && hasStarted(byId.get(item.returnSvcId) || { date: item.returnDate, service: item.returnService }, now)) return 'past';
      if (service.assignments && !same(service.assignments[item.duty], canonical(item.name))) return 'completed';
      return item.type === 'swap' ? (item.status === 'accepted' ? 'waiting for the leader' : 'waiting for the teammate') : 'waiting for the leader';
    };
    const lines = list.map(item => ({ item, state: status(item) })).filter(({ state }) => args.state === 'all' || state.startsWith('waiting'))
      .map(({ item, state }) => [item.type === 'swap' ? 'swap' : 'change request', token(canonical(item.name)), dutyName(item.duty), item.date + ' ' + item.service,
        item.partnerName ? 'with ' + token(canonical(item.partnerName)) + (item.returnDuty ? ' for ' + dutyName(item.returnDuty) + ' ' + item.returnDate + ' ' + item.returnService : '') : '', state].filter(Boolean).join(' · '));
    const asked = asks.filter(item => args.state === 'all' || (item.status === 'asking' && Number(item.expiresAt || 0) > now))
      .map(item => ['ask to cover', dutyName(item.duty), item.date + ' ' + item.service, 'asked ' + token(canonical(item.askedName)), item.status === 'asking' ? 'waiting for an answer' : item.status].join(' · '));
    return { covers: covered.length ? 'the member’s own and ' + covered.join(', ') : 'the member’s own', ...short(lines.concat(asked)) };
  }

  async function findSongs(args) {
    const list = await songs.list();
    const titled = id => { const song = (list || []).find(item => item.id === id); return song ? song.number + ' ' + song.title : String(id); };
    const wanted = clean(args.song).slice(0, 120);
    const label = clean(args.service);
    if (wanted) {
      if (!list) return { unavailable: 'The song list could not be loaded right now.' };
      const exact = songs.find(list, wanted);
      const found = exact ? [exact] : list.filter(song => song.title.toLowerCase().includes(wanted.toLowerCase()));
      if (!found.length) return { notFound: 'No song has that number or title.' };
      if (found.length > 1) return { several: found.slice(0, 15).map(song => song.number + ' ' + song.title), total: found.length };
      const [song] = found;
      const stats = (await db.collection('songStats').doc(song.id).get()).data() || {};
      // A past use keeps the service's id, such as 2026-07-18_morning; one added later by hand has only its day.
      const unknown = '(service not recorded)';
      const atService = name => !label || name === unknown || serviceKey(name) === serviceKey(label);
      const heldAt = item => item.backfilled || !clean(item.service) ? unknown : clean(item.service).replace(/^\d{4}-\d\d-\d\d_/, '').replace(/-/g, ' ');
      const since = date(args.from, ''), until = date(args.to, '');
      const history = (Array.isArray(stats.history) ? stats.history : []).filter(item => isCalendarDate(clean(item?.date)) &&
        (!since || item.date >= since) && (!until || item.date <= until) && atService(heldAt(item))).map(item => clean(item.date + ' ' + heldAt(item))).sort().reverse();
      const planned = (await db.collection('setlists').where('date', '>=', today).get()).docs.map(doc => doc.data())
        .filter(item => [...(item.songs || []), item.glorySong, item.thanksSong].includes(song.id) && atService(item.serviceLabel)).map(item => item.date + ' ' + (item.serviceLabel || '')).sort();
      return { song: song.number + ' ' + song.title, category: song.category, timesSung: Number(stats.timesSung) || 0, lastSung: stats.lastSung || '',
        dates: history.slice(0, 40), ...(history.length > 40 ? { onlyNewestOf: history.length } : {}), ...(visible.has('Presider') ? { planned: planned.slice(0, 10) } : {}) };
    }
    if (!visible.has('Presider')) return { notAllowed: 'This member does not see the songs of a service.' };
    let from = date(args.from, today);
    if (!showsPast && from < today) from = today;
    const to = span(from, date(args.to, addDays(from, clean(args.from) ? 0 : 30)));
    const lists = new Map((await db.collection('setlists').where('date', '>=', from).where('date', '<=', to).get()).docs.map(doc => [doc.id, doc.data()]));
    return { from, to, ...short((await services(from, to)).filter(service => !label || serviceKey(service.service) === serviceKey(label)).map(service => {
      const set = lists.get(service.id) || {};
      return [lineOf(service), service.assignments.Presider ? 'Presider ' + token(service.assignments.Presider) : '', (set.songs || []).length ? 'songs ' + set.songs.map(titled).join(', ') : 'no song list',
        set.glorySong ? 'Glory ' + titled(set.glorySong) : '', set.thanksSong ? 'Thanks ' + titled(set.thanksSong) : '', service.choirSong ? 'Choir ' + masked(clean(service.choirSong).slice(0, 120)) : ''].filter(Boolean).join(' · ');
    })) };
  }

  const handlers = { find_services: findServices, member_record: memberRecord, serving_totals: servingTotals, find_replacements: findReplacements,
    open_duties: openDuties, department_members: departmentMembers, requests, songs: findSongs };

  /* One lookup, by the model's name and arguments. It never throws: what
     went wrong goes back as `problem`, and a lookup that failed is kept so
     the answer says so. */
  async function run(name, args) {
    if (!Object.hasOwn(handlers, name)) return { problem: 'There is no such lookup.' };
    const full = { problem: 'No more can be looked up for this question. Answer from what you have and say what you could not check.' };
    if (spent >= MAX_QUESTION_TEXT) return full;
    const id = name + JSON.stringify(args);
    try {
      const result = await handlers[name](args && typeof args === 'object' ? args : {});
      failures.delete(id);
      // Counted once the text is here: several lookups can run side by side.
      const size = JSON.stringify(result).length;
      if (spent && spent + size > MAX_QUESTION_TEXT) return full;
      spent += size;
      return result;
    } catch (error) {
      if (error instanceof Ask) return { problem: error.message };
      failures.set(id, { name, code: String(error?.code || error?.name || 'error') });
      return { problem: 'This could not be looked up right now. Say so, and do not guess.' };
    }
  }

  /* A change a leader asked for in words ("give it to S. Naomi"): the row the
     month plan reviews, or why it cannot be. Nothing is saved. */
  async function assignment({ date: day, service: label, duty: dutyLabel, person }) {
    const refuse = reason => ({ reason });
    try {
      const duty = dutyOf(dutyLabel), name = personOf(person);
      if (!duty || !name || !isCalendarDate(clean(day))) return refuse('Tell me the date, the duty and who should take it.');
      const department = permissions.departmentForDuty(duty);
      if (!led.includes(department)) return refuse('Only the ' + department + ' leaders can change that duty. I can send a change request for a duty of yours.');
      const found = (await services(clean(day), clean(day))).filter(service => !hasStarted(service, now) && hasDuty(service, duty) &&
        (!clean(label) || serviceKey(service.service) === serviceKey(label)));
      if (!found.length) return refuse('I could not find that service among the ones still to come.');
      if (found.length > 1) return refuse('Which service that day: ' + found.map(service => service.service).join(', ') + '?');
      const [service] = found;
      const current = service.assignments[duty] || '';
      if (same(current, name)) return refuse(name + ' already has ' + dutyName(duty) + ' there.');
      const matches = (await roster(department)).filter(profile => same(profile.memberName, name));
      if (matches.length > 1) return refuse('More than one ' + name + ' is on the ' + department + ' list, so please choose in the month plan.');
      if (!matches.length) return refuse(name + ' is not on the ' + department + ' list. Add them in Manage, Departments first.');
      const why = whyNot(matches[0], service, duty, { ...service.assignments, [duty]: name }, okPairs, canonical);
      if (why) return refuse(name + ' can’t take ' + dutyName(duty) + ' there: ' + (REASONS[why] || 'it did not pass the checks') + '.');
      return { row: { serviceId: service.id, duty, memberName: name, ...(current ? { current } : {}), date: service.date, service: service.service } };
    } catch (error) {
      if (error instanceof Ask) return refuse(error.message.replace(/MEMBER_\d+/g, code => people.show(code)));
      throw error;
    }
  }

  /* The member's own waiting request for a duty, to take back. */
  async function ownRequest({ date: day, service: label, duty: dutyLabel }) {
    const duty = dutyByLabel.get(key(dutyLabel));
    return (await db.collection('requests').where('requesterUid', '==', actor.uid).get()).docs.map(doc => ({ ...doc.data(), id: doc.id }))
      .find(item => item.type !== 'swap' && item.status === 'pending' && item.date === clean(day) && item.date >= today && (!duty || item.duty === duty) &&
        (!clean(label) || serviceKey(item.service) === serviceKey(label))) || null;
  }

  return { tools: TOOLS, run, assignment, ownRequest, slots: () => slots.slice(), failed: () => Array.from(new Set(Array.from(failures.values(), item => LABELS[item.name]))), problems: () => Array.from(failures.values()), led, swapsOn };
}

module.exports = { createLookups, serviceLine, TOOLS };
