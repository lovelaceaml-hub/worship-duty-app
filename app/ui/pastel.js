/* A member's pastel (lib/pastel.js) as markup: data-pastel="mint" on an
   element gives it --pc, the color's soft fill (styles/ux-pastel.css). The
   member's own pick from Settings is kept on this device under
   wds-my-color, a map of member to color, and wins over the one from the
   name. Others still see the one from the name. */
import { ui, readJSON, writeJSON } from '../store.js';
import { PASTELS, pastelOf } from '../lib/pastel.js';

const KEY = 'wds-my-color';

export function chosenPastel(name) {
  const map = readJSON(KEY, {}) || {};
  return PASTELS.includes(map[name]) ? map[name] : '';
}

export function memberPastel(name) {
  return (name && name === ui.me && chosenPastel(name)) || pastelOf(name);
}

export function choosePastel(name, color) {
  const map = readJSON(KEY, {}) || {};
  if (PASTELS.includes(color) && color !== pastelOf(name)) map[name] = color;
  else delete map[name];
  writeJSON(KEY, map);
}
