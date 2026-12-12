/* Builds assets/lyrics/search.json, the lyrics the Presider's song search
   matches on, from data/accompaniment-lyrics.json (Anthony's WAPLE
   accompaniment lyrics, from his Drive, 2026-12-10). Run it again after
   replacing that file: node scripts/lyrics.mjs
   Out: { "<song id as in song-seed.js>": "<lyrics, lower case, one line>" }. */
import fs from 'node:fs/promises';

const source = JSON.parse(await fs.readFile(new URL('../data/accompaniment-lyrics.json', import.meta.url), 'utf8'));
const id = raw => /^Appx\.?\s*(\d+)$/i.test(raw) ? 'appx-' + Number(raw.replace(/\D/g, '')) : raw;
const flat = text => text.toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
const out = {};
for (const song of source.songs) if (song.lyrics) out[id(song.id)] = flat(song.lyrics);
await fs.writeFile(new URL('../assets/lyrics/search.json', import.meta.url), JSON.stringify(out));
console.log('Wrote lyrics for ' + Object.keys(out).length + ' songs.');
