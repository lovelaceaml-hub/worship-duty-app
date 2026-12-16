/* Pastel accents (styles/ux-pastel.css). Each member has a soft color of
   their own, picked from the name so everyone sees the same one; a member
   can choose another in Settings (kept on their device). Each service time
   has one too: morning peach, afternoon mint, evening lavender. */

export const PASTELS = ['peach', 'mint', 'lavender', 'sky', 'butter', 'rose', 'sage', 'lilac'];

/* The same name always gives the same color. */
export function pastelOf(name) {
  const text = String(name || '').trim().toLowerCase();
  if (!text) return '';
  let hash = 0;
  for (const char of text) hash = (hash * 31 + char.codePointAt(0)) >>> 0;
  return PASTELS[hash % PASTELS.length];
}

/* A service's color from its name, or its start time when the name says
   nothing ("Third Day" at 8 PM is an evening). */
export function servicePastel(service, time = service && service.time) {
  const label = String(service && service.service || '').toLowerCase();
  if (label.includes('morning')) return 'peach';
  if (label.includes('afternoon')) return 'mint';
  if (label.includes('evening') || label.includes('night')) return 'lavender';
  const hour = parseInt(String(time || '').split(':')[0], 10);
  if (Number.isNaN(hour)) return 'sky';
  return hour < 12 ? 'peach' : hour < 17 ? 'mint' : 'lavender';
}
