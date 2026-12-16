'use strict';

/* Member names. A stored name may be an older spelling: app/nameMap maps old
   spellings to the current one (Manage, Data, Fix a member's name keeps it),
   and BUILT_IN_NAME_MAP holds the spellings fixed before that existed. It is
   the same list as app/lib/names.js (a test keeps the two equal).
   canonicalName() is the one way the server compares and addresses members:
   sign-in, alerts, the calendar feed, the nightly job, the Sheet import and
   every "already serving" check. */

const BUILT_IN_NAME_MAP = Object.freeze({
  'B. Ansel L': 'B. Ansel', 'D. Crispin K': 'D. Crispin', 'D. Crispin Fenwick': 'D. Crispin',
  'B. Jarvis D': 'B. Jarvis', 'B. Jethro S': 'B. Jethro', 'S. Maren B': 'S. Maren',
  'S. Minerva Dunmore': 'S. Minerva S', 'M.Cedric': 'M. Cedric', 'B. Gil': 'B. Gilbert',
  'D. Clio': 'M. Clio', 'B,Jarvis': 'B. Jarvis', 'BJethro': 'B. Jethro',
  'S. Merielle': 'S. Meriel', 'S. Minerva C.': 'S. Minerva C', 'S. Minerva S.': 'S. Minerva S'
});

const tidy = value => String(value == null ? '' : value).replace(/\s+/g, ' ').trim();

/* The current spelling of a name: app/nameMap first, then the built-in list,
   again and again until the name stops changing, so a member renamed twice
   is still found under their first spelling. A spelling a rename chose (a
   value in app/nameMap) stays as it is, even when the built-in list would
   change it back, so renaming "S. Minerva S" to "S. Minerva Dunmore" holds.
   A loop stops at the last new name. app/lib/names.js does the same. */
function canonicalName(raw, nameMap = {}) {
  let value = tidy(raw);
  const seen = new Set([value]);
  const map = nameMap && typeof nameMap === 'object' ? nameMap : {};
  const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const chosen = new Set(Object.values(map).map(tidy));
  for (;;) {
    const mapped = has(map, value) ? map[value] : !chosen.has(value) && has(BUILT_IN_NAME_MAP, value) ? BUILT_IN_NAME_MAP[value] : '';
    const next = tidy(mapped);
    if (!next || next === value || seen.has(next)) return value;
    seen.add(next);
    value = next;
  }
}

/* A name typed into the Sheet, cleaned the way the Sheet's own script cleans
   it for its Raw Data tab (control characters and extra spaces removed, the
   title initial written "B. "), then put in its current spelling. */
function cleanName(raw, nameMap = {}) {
  let value = String(raw == null ? '' : raw).replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!value) return '';
  value = value.replace(/^([BDSEM])[.\s]+\s*/i, (_match, title) => title.toUpperCase() + '. ');
  return canonicalName(value, nameMap);
}

/* A service's assignments with every name in its current spelling. `canonical`
   maps one stored name, e.g. name => canonicalName(name, nameMap). */
function canonicalAssignments(assignments, canonical) {
  const out = {};
  Object.keys(assignments || {}).forEach(duty => { out[duty] = canonical(assignments[duty]); });
  return out;
}

/* Whether a name can be a member's sign-in name (an accounts document id). */
function usableMemberName(name) {
  const value = tidy(name);
  return !!value && value.length <= 80 && !value.includes('/') && value !== '.' && value !== '..';
}

const memberNameKey = name => tidy(name).normalize('NFC').toLowerCase();

/* Names shown for duties whose stored name is older; the same map as
   DUTY_NAMES in app/config/duties.js. */
const DUTY_NAMES = Object.freeze({ Sermon: 'Opening Prayer', 'Prayer of Thanks': 'Thanks Prayer' });

function dutyName(duty) {
  return DUTY_NAMES[duty] || duty;
}

module.exports = { BUILT_IN_NAME_MAP, canonicalName, canonicalAssignments, cleanName, usableMemberName, memberNameKey, DUTY_NAMES, dutyName };
