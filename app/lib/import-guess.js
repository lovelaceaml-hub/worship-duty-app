/* Little's best match for what a schedule file writes loosely: a duty without
   its number or under another heading, a name with a small mistake, a short
   name or only a first name, a date or service written another way. The
   answer is always a guess for the leader to check in Little's review: this
   file reads and saves nothing, and whoever calls it says which duties and
   people may be used. What has no reasonable match stays "not added". */
import { ALL_DUTIES, DEFAULT_TIMES, DUTY_NAMES, departmentOf } from '../config/duties.js';

const plain = text => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const words = text => plain(text).replace(/['’]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);

/* Whether two words differ by one slip (two in a long word): a letter wrong,
   missing, added, or two swapped. Short words must be the same. */
export function nearly(a, b) {
  const short = Math.min(a.length, b.length);
  const allowed = short >= 8 ? 2 : short >= 4 ? 1 : 0;
  if (Math.abs(a.length - b.length) > allowed) return a === b;
  let before = [], last = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    before = last;
    last = row;
  }
  return last[b.length] <= allowed;
}

/* ---- duties ---- */

const numbered = base => ALL_DUTIES.filter(duty => duty.startsWith(base + ' #'));
/* What a heading may call a duty, or a set of duties that are filled in order. */
const CALLED = [
  [['Presider'], ['presider', 'presiding', 'mc', 'emcee']],
  [['Sermon'], ['opening prayer', 'opening', 'sermon', 'preacher', 'speaker']],
  [['Prayer of Thanks'], ['thanks prayer', 'prayer of thanks', 'thanksgiving prayer', 'thanks', 'thanksgiving']],
  [['Closing Prayer'], ['closing prayer', 'closing', 'ending prayer']],
  [['Usher Door'], ['usher door', 'door', 'entrance']],
  [['Usher Front'], ['usher front', 'front']],
  [['Usher Back'], ['usher back', 'back']],
  [['Usher Door', 'Usher Front', 'Usher Back'], ['usher sisters', 'usher']],
  [numbered('Usher'), ['usher brothers', 'usher']],
  [['Lobby Security'], ['lobby security', 'security']],
  [numbered('Lobby Desk'), ['lobby desk', 'lobby', 'front desk', 'desk', 'reception']],
  [numbered('Translation'), ['translation', 'translator', 'translating', 'interpreter', 'interpretation']],
  [numbered('Media Booth'), ['media booth', 'media', 'booth', 'sound', 'av']],
  [numbered('Parking'), ['parking', 'car park', 'park']],
  [numbered('Offering'), ['offering', 'offertory']],
  [numbered('Small Sanctuary'), ['small sanctuary', 'small']],
  [numbered('Main Sanctuary'), ['main sanctuary', 'main']],
  [numbered('Small Sanctuary').concat(numbered('Main Sanctuary')), ['children teacher', 'guidance teacher', 'teacher', 'children', 'sanctuary']]
];
const COUNT = { __proto__: null, one: 1, first: 1, two: 2, second: 2, three: 3, third: 3, four: 4, fourth: 4, five: 5, fifth: 5, six: 6, sixth: 6 };
const FILLER = new Set(['team', 'member', 'volunteer', 'duty', 'the', 'for', 'of', 'lot', 'no', 'number', 'person', 'staff', 'attendant', 'helper']);
/* Words that say a column holds something other than who serves. */
const NOT_A_DUTY = new Set(['song', 'choir', 'hymn', 'title', 'selection', 'note', 'scripture', 'verse', 'topic', 'text', 'theme', 'phone', 'email', 'total', 'time', 'date', 'day', 'service', 'comment', 'remark']);
/* Alone these name a duty; inside a longer heading they say too little. */
const WEAK = new Set(['opening', 'closing', 'thank', 'thanksgiving', 'door', 'entrance', 'front', 'back', 'desk', 'sound', 'small', 'main', 'speaker', 'children', 'sanctuary', 'park']);
const single = word => word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word;

function readLabel(text) {
  const all = words(plain(text).replace(/([a-z])(\d)/g, '$1 $2').replace(/(\d)(?:st|nd|rd|th)\b/g, '$1'));
  const number = all.map(word => COUNT[word] || (/^\d{1,2}$/.test(word) ? Number(word) : 0)).find(Boolean) || 0;
  return { number, parts: all.map(single).filter(word => !COUNT[word] && !/^\d+$/.test(word) && !FILLER.has(word)) };
}
const NAMES = CALLED.flatMap(([duties, names]) => names.map(name => ({ duties, parts: readLabel(name).parts })));
const exactLabel = text => plain(text).replace(/\s*#\s*/g, ' ').replace(/\s+/g, ' ').trim();
const dutyNamed = text => ALL_DUTIES.find(duty => [duty, DUTY_NAMES[duty] || duty].some(name => exactLabel(name) === exactLabel(text))) || '';
const has = (parts, word, same) => parts.some(part => same(part, word));

/* The places a heading may mean among `allowed`: [{ duties, exact }], several
   when it fits more than one department ("Ushers"). `duties` are in the order
   to fill them; one alone when the heading names it. */
export function guessDuties(text, allowed) {
  const exact = dutyNamed(text);
  if (exact) return allowed.includes(exact) ? [{ duties: [exact], exact: true }] : [];
  const { number, parts } = readLabel(text);
  if (!parts.length || parts.some(word => NOT_A_DUTY.has(word))) return [];
  const known = NAMES.map(name => ({ ...name, duties: name.duties.filter(duty => allowed.includes(duty)) })).filter(name => name.duties.length);
  const equal = (a, b) => a === b;
  const whole = same => known.filter(name => name.parts.length === parts.length && name.parts.every(word => has(parts, word, same)) && parts.every(word => has(name.parts, word, same)));
  const inside = () => {
    const found = known.filter(name => name.parts.every(word => has(parts, word, nearly)) && !(name.parts.length === 1 && WEAK.has(name.parts[0])));
    const longest = Math.max(0, ...found.map(name => name.parts.length));
    return found.filter(name => name.parts.length === longest);
  };
  const found = [() => whole(equal), () => whole(nearly), inside].reduce((list, next) => list.length ? list : next(), []);
  const places = found.map(({ duties }) => {
    const named = number ? duties.filter(duty => duty.endsWith(' #' + number)) : [];
    return { duties: named.length === 1 ? named : duties, exact: false, named: named.length === 1 };
  });
  const sure = places.some(place => place.named) ? places.filter(place => place.named) : places;
  return sure.filter((place, index) => sure.findIndex(other => other.duties.join() === place.duties.join()) === index)
    .map(({ duties }) => ({ duties, exact: false }));
}

/* ---- services ---- */

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const named = (list, word) => word.length < 3 ? -1 : list.findIndex(full => full.startsWith(word) || (word.length > 4 && nearly(word, full)));

/* A written date as { date, year: the year was wrong, weekday }, read for the
   plan's `month`, or null. A date that names another month is no guess. */
export function looseDate(text, month) {
  // "2nd Sabbath" and "week 2" count services, not days of the month.
  if (/\bweeks?\b|\b(?:1st|2nd|3rd|4th|5th|first|second|third|fourth|fifth|last)\s+(?:sabbath|sun|mon|tue|wed|thu|fri|sat)/.test(plain(text))) return null;
  const [year, wanted] = month.split('-').map(Number);
  const clean = plain(text).replace(/\b(?:third|3rd|sabbath)\s+day\b/g, ' ').replace(/(\d)(?:st|nd|rd|th)\b/g, '$1');
  const all = words(clean);
  const weekday = all.map(word => named(WEEKDAYS, word === 'tues' ? 'tue' : word === 'thurs' ? 'thu' : word)).find(index => index >= 0) ?? -1;
  const months = all.filter(word => /^[a-z]/.test(word) && named(WEEKDAYS, word) < 0).map(word => named(MONTHS, word === 'sept' ? 'sep' : word) + 1).filter(Boolean);
  let numbers = all.filter(word => /^\d+$/.test(word)).map(Number);
  let written = 0;
  const yearAt = numbers.findIndex(number => number >= 2000 && number < 2100);
  if (yearAt >= 0) { written = numbers[yearAt]; numbers = numbers.filter((_, index) => index !== yearAt); }
  else if (numbers.length === 3 || (months.length && numbers.length === 2)) written = 2000 + numbers.pop();
  if (months.length > 1 || (months.length && months[0] !== wanted)) return null;
  // "18/7" is a day first only because 18 is no month; "5/1" is May. A lone
  // number is a day beside a month or weekday, as "18th", or alone in its cell.
  const pair = numbers.length === 2 ? (numbers[0] === wanted ? numbers[1] : numbers[0] > 12 && numbers[1] === wanted && yearAt !== 0 ? numbers[0] : 0) : 0;
  const alone = numbers.length === 1 && (months.length || (!written && (weekday >= 0 || all.length === 1 || /\d(?:st|nd|rd|th)\b/.test(plain(text))))) ? numbers[0] : 0;
  const day = months.length ? alone : pair || alone;
  const wrongYear = !!written && written !== year;
  if (!day || day > new Date(Date.UTC(year, wanted, 0)).getUTCDate() || (wrongYear && Math.abs(written - year) > 1)) return null;
  return { date: month + '-' + String(day).padStart(2, '0'), wrongYear, weekday };
}

/* The part of the day a label means: 'Morning', ..., 'Other' for a time no
   service usually starts at, or ''. */
export function loosePeriod(text) {
  text = plain(text).replace(/\b([ap])\.\s?m\b\.?/g, '$1m');
  const all = words(text);
  if (all.includes('early')) return 'Early Morning';
  const letter = { __proto__: null, m: 'Morning', am: 'Morning', a: 'Afternoon', noon: 'Afternoon', e: 'Evening', eve: 'Evening', night: 'Evening' };
  // A word says it first; a clock time ("10:00", "7:30 PM") only without one.
  const time = /\b(\d{1,2})(?::(\d\d))?\s*([ap])?\.?m?\b/.exec(text), clock = !!time && !!(time[2] || time[3]);
  for (const word of all) {
    if (letter[word] && (!clock || word.length > 2)) return letter[word];
    const found = ['Morning', 'Afternoon', 'Evening', 'Commemoration'].find(name => nearly(word, name.toLowerCase()) || (word.length > 4 && name.toLowerCase().startsWith(word)));
    if (found) return found;
  }
  if (clock) {
    // Without AM or PM, either half of the day a service usually starts in.
    const halves = time[3] ? [time[3] === 'p' ? 12 : 0] : Number(time[1]) >= 12 ? [12] : [0, 12];
    const minutes = halves.map(half => (Number(time[1]) % 12 + half) * 60 + Number(time[2] || 0));
    const near = Object.entries(DEFAULT_TIMES).find(([, at]) => minutes.some(value => Math.abs(Number(at.slice(0, 2)) * 60 + Number(at.slice(3)) - value) <= 60));
    return near ? near[0] : 'Other';
  }
  return '';
}

const nextDay = (date, days) => new Date(Date.parse(date + 'T00:00:00Z') + days * 86_400_000).toISOString().slice(0, 10);

/* The one service a date and label may mean, or null. A day without a service
   may be one day off; a label that names another time of day is no match. */
export function guessService(dateText, label, services, month) {
  const read = looseDate(dateText, month);
  if (!read) return null;
  const period = loosePeriod(label) || (words(label).length ? '' : loosePeriod(String(dateText).replace(/[\d/.:-]+/g, ' ')));
  const on = date => {
    const day = services.filter(service => service.date === date);
    const fits = period ? day.filter(service => service.service === period) : [];
    if (fits.length === 1) return fits;
    return day.length === 1 && (!period || day[0].service === 'Commemoration') ? day : [];
  };
  if (services.some(service => service.date === read.date)) return on(read.date)[0] || null;
  if (read.wrongYear) return null;
  const near = [nextDay(read.date, -1), nextDay(read.date, 1)]
    .filter(date => date.startsWith(month) && (read.weekday < 0 || new Date(date + 'T00:00:00Z').getUTCDay() === read.weekday)).flatMap(on);
  return near.length === 1 ? near[0] : null;
}

/* ---- people ---- */

const TITLES = { __proto__: null, b: 'b', bro: 'b', brother: 'b', s: 's', sis: 's', sister: 's', d: 'd', deacon: 'd', deaconess: 'd', dcn: 'd', dcns: 'd',
  e: 'e', elder: 'e', m: 'm', missionary: 'm', p: 'p', pastor: 'p', ptr: 'p' };
/* Common short names, by the long one. Any other short name is found when the
   long name starts with it. */
const SHORT = { __proto__: null, abigail: 'abby gail', alexander: 'alex xander', andrew: 'andy drew', anthony: 'tony', charles: 'charlie chuck', christina: 'tina', christopher: 'kit',
  deborah: 'debbie', edward: 'eddie ted ned', elizabeth: 'liz beth betty lizzie eliza', eugene: 'gene', francis: 'frank', gabriel: 'gabe', henry: 'hank harry', james: 'jim jimmy jamie',
  jennifer: 'jenny', john: 'johnny jack', joseph: 'joey', katherine: 'kate kathy katie', lawrence: 'larry', margaret: 'maggie meg peggy', michael: 'mike mikey', nicholas: 'nick', patricia: 'patty trish', rebecca: 'becky',
  richard: 'rick dick rich', robert: 'bob bobby rob', stephen: 'steve', steven: 'steve', theodore: 'ted', theresa: 'terry tess', timothy: 'timmy', victoria: 'vicky tori', william: 'bill billy will' };
const shortOf = (long, short) => (SHORT[long] || '').split(' ').includes(short);

/* What a cell says when nobody is chosen yet. */
const NOBODY = new Set(['open', 'none', 'same', 'any', 'anyone', 'vacant', 'empty', 'need', 'needed', 'nobody', 'tbd', 'tba', 'na', 'n', 'a', 'off', 'cancelled', 'canceled', 'closed', 'available', 'volunteer', 'yes', 'no', 'ok', 'x', 'as', 'above', 'not']);
function readName(text) {
  let parts = words(text), title = '';
  if (parts.length > 1 && TITLES[parts[0]]) { title = TITLES[parts[0]]; parts = parts.slice(1); }
  return { title, parts };
}
const likeness = (a, b) => a === b ? 4
  : a.length === 1 || b.length === 1 ? (a[0] === b[0] ? 1 : 0)
  : shortOf(a, b) || shortOf(b, a) || (a.length > 2 && b.startsWith(a)) || (b.length > 2 && a.startsWith(b)) ? 3
  : nearly(a, b) ? 2 : 0;

/* The profiles a written name may mean, the best match only; several when they
   fit equally well ("Adam" with two Adams). `whole` leaves no written word over. */
export const guessPeople = (text, profiles, options) => matchPeople(text, profiles, options).people;

/* The same, with `weak` when only a slip in a very short name fits: "Mark" may
   be Mary written wrong, or someone else. */
function matchPeople(text, profiles, { whole = false } = {}) {
  const file = readName(text);
  if (!file.parts.length || file.parts.every(part => NOBODY.has(part))) return { people: [], weak: false };
  const scored = profiles.map(profile => {
    const stored = readName(profile.memberName);
    const free = stored.parts.map((_, index) => index);
    if (file.title + stored.title === 'bs' || file.title + stored.title === 'sb') return { profile, score: 0 };
    let score = 0, best = 0, missed = 0, long = false;
    file.parts.forEach((part, at) => {
      const pick = free.map(index => ({ index, like: likeness(part, stored.parts[index]) })).sort((a, b) => b.like - a.like || a.index - b.index)[0];
      if (!pick?.like) { missed++; return; }
      free.splice(free.indexOf(pick.index), 1);
      best = Math.max(best, pick.like);
      if (pick.like > 2 || (pick.like === 2 && Math.min(part.length, stored.parts[pick.index].length) > 4)) long = true;
      score += pick.like + (at === 0 && pick.index === 0 ? 1 : 0);
    });
    // A word of the file nobody has is fine only beside a whole stored name.
    if (best < 2 || (missed && (whole || free.length))) return { profile, score: 0 };
    return { profile, weak: !long, score: score - missed + (file.title && stored.title ? (file.title === stored.title ? 2 : -2) : 0) };
  }).filter(item => item.score >= 2);
  const top = Math.max(0, ...scored.map(item => item.score));
  const people = scored.filter(item => item.score === top);
  return { people: people.map(item => item.profile), weak: people.some(item => item.weak) };
}

/* "S. Grace / B. Adam", "Grace and Adam" or one name on each line. "Grace or
   Adam" stays one: either may take one place. */
export const splitNames = text => String(text || '').split(/[\n\r,;/&+|]+|\s+and\s+/i).map(part => part.trim()).filter(part => /\p{L}/u.test(part));

/* ---- rows ---- */

const GUESSABLE = new Set(['date-unreadable', 'service-unmatched', 'outside-month', 'duty-unmatched', 'member-unmatched', 'member-unreadable']);
const written = row => ({
  date: row.source?.date || row.sourceDate || '', service: row.source?.service || row.sourceService || '',
  duty: row.source?.duty || row.sourceDuty || '', name: row.source?.memberName || row.sourceName || ''
});

/* The departments whose rosters are needed to guess at these rows. */
export const guessDepartments = (issues, allowed) => Array.from(new Set(issues.filter(row => GUESSABLE.has(row.reason))
  .flatMap(row => guessDuties(written(row).duty, allowed)).map(place => departmentOf(place.duties[0]).name)));

/* Guesses for the rows that could not be added.
     issues    the rows, with `reason` and, where known, `serviceId` and `duty`
     services  every service of the month; `month` is YYYY-MM
     idOf      a service's id
     open      (service, duty) whether this leader may change that duty now
     people    department -> its profiles; `same` compares two member names
     why       (profile, service, duty, held) why the person cannot take it, or ''
     held      service id -> its duties with the file's other rows in place;
               the guesses are added to it
     claimed   places ('id|duty') the file itself fills, which stay as they are
   Returns { rows, left }: `left` are the issues still not added. Each row has
   `guess`: what the file `said`, and `unsure`: 'several' when others
   fit as well, 'close' when the name is only nearly the same. */
export function guessRows(issues, { services, month, idOf, open, people, same, why, held, claimed }) {
  const left = [], wants = [], rows = [];
  for (const issue of issues) {
    const said = written(issue);
    const service = !GUESSABLE.has(issue.reason) || !said.name ? null
      : issue.serviceId ? services.find(item => idOf(item) === issue.serviceId) : guessService(said.date, said.service, services, month);
    const allowed = service ? ALL_DUTIES.filter(duty => open(service, duty)) : [];
    const places = !allowed.length ? [] : issue.duty ? (allowed.includes(issue.duty) ? [{ duties: [issue.duty], exact: true }] : []) : guessDuties(said.duty, allowed);
    const find = (name, options) => places.map(place => {
      const roster = people(departmentOf(place.duties[0]).name);
      const exact = roster.filter(profile => same(profile.memberName, name));
      if (exact.length === 1) return { place, exact: true, people: exact, weak: false };
      const either = name.split(/\s+or\s+/i).map(one => matchPeople(one, roster, options));
      return { place, exact: false, people: Array.from(new Set(either.flatMap(match => match.people))), weak: either.some(match => match.weak) };
    }).filter(match => match.people.length);
    if (!places.length) { left.push(allowed.length && !issue.duty ? { ...issue, reason: 'duty-unmatched' } : issue); continue; }
    // "Hart, Adam" is one person; "Grace, Adam" and "Grace / Adam" are two.
    const split = splitNames(said.name);
    const parts = split.length < 2 || (!/[\n\r;/&+|]|\s(?:and|or)\s/i.test(said.name) && find(said.name, { whole: true }).length) ? [said.name] : split;
    const missed = [];
    parts.forEach((name, index) => {
      let found = find(name);
      // "Ushers" is two departments: the one this person can serve in.
      if (found.length > 1) found = found.filter(match => match.people.some(profile => match.place.duties.some(duty => !why(profile, service, duty))));
      if (found.length !== 1) { missed.push(name); return; }
      const [match] = found;
      const [first] = match.place.duties;
      const beside = index && match.place.duties.length === 1 && first.includes(' #')
        ? allowed.filter(duty => duty !== first && duty.split(' #')[0] === first.split(' #')[0]) : [];
      const where = issue.serviceId ? [] : [said.date, said.service];
      wants.push({ issue, order: wants.length, service, people: match.people, weak: match.weak, duties: match.place.duties.concat(beside), shown: name,
        said: where.concat(match.place.exact ? '' : said.duty, match.exact && parts.length === 1 ? '' : said.name).filter(Boolean) });
    });
    if (missed.length) left.push(missed.length === parts.length ? { ...issue, reason: 'member-unmatched' } : { ...issue, reason: 'member-unmatched', source: { ...said, memberName: missed.join(', ') } });
  }
  const at = want => {
    const id = idOf(want.service);
    if (!held.has(id)) held.set(id, { ...want.service.assignments });
    return { id, duties: held.get(id) };
  };
  const drop = (want, reason) => left.push({ ...want.issue, status: reason === 'already-assigned' ? reason : 'needs-review', reason, source: { ...written(want.issue), memberName: want.shown } });
  // Whoever already has one of the places keeps it, before anyone is placed.
  const waiting = wants.filter(want => {
    const { id, duties } = at(want);
    const has = want.duties.find(duty => duties[duty] && want.people.some(profile => same(profile.memberName, duties[duty])));
    if (!has) return true;
    claimed.add(id + '|' + has);
    drop(want, 'already-assigned');
    return false;
  });
  // A name only one person fits is placed before one that fits several.
  waiting.sort((a, b) => (a.people.length > 1) - (b.people.length > 1) || a.weak - b.weak || a.order - b.order);
  for (const want of waiting) {
    const { id, duties } = at(want);
    const free = want.duties.filter(duty => !claimed.has(id + '|' + duty));
    const inOrder = free.filter(duty => !duties[duty]).concat(free.filter(duty => duties[duty]));
    const duty = inOrder.find(item => want.people.some(profile => !why(profile, want.service, item, duties)));
    if (!duty) {
      drop(want, !free.length ? 'already-filled' : want.people.length === 1 ? why(want.people[0], want.service, inOrder[0], duties) : 'ambiguous-member');
      continue;
    }
    const able = want.people.filter(profile => !why(profile, want.service, duty, duties));
    const current = want.service.assignments?.[duty] || '';
    duties[duty] = able[0].memberName;
    claimed.add(id + '|' + duty);
    const said = written(want.issue);
    rows.push({ serviceId: id, duty, memberName: able[0].memberName, memberUid: able[0].memberUid, current, status: 'ready',
      source: { date: said.date, service: said.service, duty: said.duty, memberName: said.name },
      guess: { said: Array.from(new Set(want.said)), unsure: able.length > 1 ? 'several' : want.weak ? 'close' : '' }, order: want.order });
  }
  rows.sort((a, b) => a.order - b.order);
  return { rows, left };
}
