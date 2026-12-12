/* Song lyrics for the Presider's Pick search (Anthony, 2026-12-12: only the
   presider's song-plan search needs them). assets/lyrics/search.json is
   built by scripts/lyrics.mjs and loads once, the first time a presider
   searches; until then the search matches numbers and titles only. */
let lyrics = null;
let loading = null;

export function loadLyrics(onReady) {
  if (lyrics || loading) return;
  loading = fetch('assets/lyrics/search.json?v=DEV')
    .then(response => response.ok ? response.json() : {})
    .catch(() => ({}))
    .then(found => { lyrics = found; loading = null; if (onReady) onReady(); });
}

const flat = text => text.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();

/* A few words around the first place the lyrics match, or '' when they do not. */
export function lyricMatch(id, query) {
  const text = lyrics && lyrics[id];
  const q = flat(query);
  if (!text || q.length < 3) return '';
  const at = text.indexOf(q);
  if (at < 0) return '';
  const start = Math.max(0, text.lastIndexOf(' ', Math.max(0, at - 18)) + 1);
  const end = Math.min(text.length, at + q.length + 24);
  return (start > 0 ? '…' : '') + text.slice(start, end).trim() + (end < text.length ? '…' : '');
}
