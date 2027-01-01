'use strict';

/* Member names never go to the model: each is a code, MEMBER_1 and so on,
   for one question. This keeps the codes, puts them into what the member
   wrote, and finds the member a code or a typed name means. */
const { canonicalName } = require('./names');

const tidy = value => String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
const wordsOf = text => tidy(text).toLowerCase().split(/[\s.]+/).filter(Boolean);
const escape = word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// First names that are also everyday words. Alone they stay as written, so
// "Will I serve?" is never read as a member; a full name is still hidden.
const EVERYDAY = new Set(('will can may mark grant chase drew pat rich art bill frank rose dawn june april august summer autumn faith hope joy grace glory love ' +
  'charity angel christian victor miles sunny daisy lily ivy ruby amber crystal melody carol harmony heaven eden zion destiny trinity justice ' +
  'january february march july september october november december sunday monday tuesday wednesday thursday friday saturday').split(' '));

function createPeople(nameMap = {}) {
  const names = [];           // current spelling, in the order met
  const numbers = new Map();  // current spelling, lower case -> its number
  const canonical = name => canonicalName(name, nameMap);

  /* The code for a name, in any spelling the church has used for it. */
  function token(raw) {
    const name = canonical(raw);
    const id = name.toLowerCase();
    if (!numbers.has(id)) {
      names.push(name);
      numbers.set(id, names.length);
    }
    return 'MEMBER_' + numbers.get(id);
  }

  /* alias (lower-case words) -> codes: "s leah kim", "leah kim" and "leah". */
  function aliases() {
    const out = new Map();
    const add = (words, code) => {
      const alias = words.join(' ');
      if (alias.length < 2) return;
      if (!out.has(alias)) out.set(alias, new Set());
      out.get(alias).add(code);
    };
    const all = names.map(name => [name, token(name)])
      .concat(Object.keys(nameMap).filter(former => numbers.has(canonical(former).toLowerCase())).map(former => [former, token(former)]));
    const full = new Set(all.map(([name]) => wordsOf(name).join(' ')));
    all.forEach(([name, code]) => {
      const words = wordsOf(name);
      add(words, code);
      const untitled = words.length > 1 && words[0].length === 1 ? words.slice(1) : words;
      [untitled, untitled.slice(0, 1)].forEach(part => { if (!full.has(part.join(' '))) add(part, code); });
    });
    return out;
  }

  /* What a member typed, with names as codes. A first name alone counts only
     with a capital letter, and not at all with `firstNames` off (a song title
     may hold one). */
  function hide(text, { firstNames = true } = {}) {
    const known = aliases();
    if (!known.size) return String(text);
    const patterns = Array.from(known.keys()).sort((a, b) => b.length - a.length).map(alias => alias.split(' ').map(escape).join('[\\s.]+'));
    return String(text).replace(new RegExp('(?<![\\p{L}\\p{N}])(?:' + patterns.join('|') + ')(?![\\p{L}\\p{N}])', 'giu'), found => {
      const words = wordsOf(found);
      if (words.length === 1 && (!firstNames || EVERYDAY.has(words[0]) || !/^\p{Lu}/u.test(found))) return found;
      return Array.from(known.get(words.join(' ')) || [found]).join(' or ');
    });
  }

  const show = text => String(text || '').replace(/MEMBER_(\d+)/g, (_, number) => names[Number(number) - 1] || 'a member');

  /* The members a code or a typed name may mean. */
  function find(value) {
    const text = tidy(value);
    const codes = text.match(/MEMBER_\d+/g);
    if (codes) return Array.from(new Set(codes)).map(code => names[Number(code.slice(7)) - 1]).filter(Boolean);
    return Array.from(aliases().get(wordsOf(text).join(' ')) || [], code => names[Number(code.slice(7)) - 1]);
  }

  return { token, hide, show, find, canonical };
}

module.exports = { createPeople };
