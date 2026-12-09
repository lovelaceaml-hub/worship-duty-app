'use strict';

// Keep the server recorder independent of the browser song library.
function recompute(history) {
  const timesSung = history.length;
  let lastSung = null;
  history.forEach(h => { if (h.date && (!lastSung || h.date > lastSung)) lastSung = h.date; });
  return { timesSung, lastSung };
}

/* Apply a setlist being marked sung. Returns { changed: {songId: statsDoc} },
   idempotent per service: a song that already carries an entry for this
   service is skipped. */
function applySung(statsMap, setlist, opts = {}) {
  const by = opts.by || '';
  const markedAt = opts.markedAt || Date.now();
  const source = opts.source || 'automatic';
  const date = setlist.date;
  const service = setlist.id;
  const changed = {};
  (setlist.songs || []).forEach(songId => {
    const prev = statsMap[songId];
    const history = prev && Array.isArray(prev.history) ? prev.history.slice() : [];
    if (history.some(h => h.service === service)) return;
    history.push({ date, service, by, markedAt, source });
    const c = recompute(history);
    changed[songId] = { songId, timesSung: c.timesSung, lastSung: c.lastSung, history };
  });
  return { changed };
}

module.exports = { applySung };
