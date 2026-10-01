'use strict';

/* Member names typed into the Sheet are cleaned the way the Sheet's own
   script cleans them for its Raw Data tab: control characters and extra
   spaces removed, the title initial written "B. ", and known old spellings
   mapped to the current one. BUILT_IN_NAME_MAP is the same list as
   app/lib/names.js (a test keeps the two equal); app/nameMap then applies. */

const BUILT_IN_NAME_MAP = Object.freeze({
  'B. Ansel L': 'B. Ansel', 'D. Crispin K': 'D. Crispin', 'D. Crispin Fenwick': 'D. Crispin',
  'B. Jarvis D': 'B. Jarvis', 'B. Jethro S': 'B. Jethro', 'S. Maren B': 'S. Maren',
  'S. Minerva Dunmore': 'S. Minerva S', 'M.Cedric': 'M. Cedric', 'B. Gil': 'B. Gilbert',
  'D. Clio': 'M. Clio', 'B,Jarvis': 'B. Jarvis', 'BJethro': 'B. Jethro',
  'S. Merielle': 'S. Meriel', 'S. Minerva C.': 'S. Minerva C', 'S. Minerva S.': 'S. Minerva S'
});

function cleanName(raw, nameMap = {}) {
  let value = String(raw == null ? '' : raw).replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!value) return '';
  value = value.replace(/^([BDSEM])[.\s]+\s*/i, (_match, title) => title.toUpperCase() + '. ');
  value = BUILT_IN_NAME_MAP[value] || value;
  return (nameMap && nameMap[value]) || value;
}

/* Names shown for duties whose stored name is older; the same map as
   DUTY_NAMES in app/config/duties.js. */
const DUTY_NAMES = Object.freeze({ Sermon: 'Opening Prayer', 'Prayer of Thanks': 'Thanks Prayer' });

function dutyName(duty) {
  return DUTY_NAMES[duty] || duty;
}

module.exports = { BUILT_IN_NAME_MAP, cleanName, DUTY_NAMES, dutyName };
