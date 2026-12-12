/* Asks to cover a duty, without the screen or the server: the ask's id, as
   functions/cover.js makes it, and its state in a few words for a leader's
   row. app/services/cover.js and app/ui/cover-*.js use these. */

/* "Ask the next best" asks at most this many, in order (functions/cover.js MAX_QUEUE). */
export const NEXT_BEST = 5;

/* coverAsks/{serviceId}__{duty}, one per duty. */
export const askIdFor = (svcId, duty) => svcId + '__' + String(duty).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/* "Asked S. Naomi, waiting", "S. Naomi accepted", "S. Naomi declined"... or
   '' for an ask stopped or overtaken. `nameFor` turns a stored name into
   the one shown. */
export function askLine(ask, nameFor = name => name) {
  if (!ask) return '';
  const tried = Array.isArray(ask.tried) ? ask.tried : [];
  const last = tried[tried.length - 1] || {};
  const name = nameFor(last.name || ask.askedName);
  if (ask.status === 'asking') {
    const more = Array.isArray(ask.queue) ? ask.queue.length : 0;
    return 'Asked ' + nameFor(ask.askedName) + ', waiting' + (more ? ' · ' + more + ' more after' : '');
  }
  if (ask.status === 'accepted') return name + ' accepted';
  if (ask.status === 'declined') return tried.length > 1 ? name + ' declined, no one else to ask' : name + ' declined';
  if (ask.status === 'expired') return name + ' did not answer';
  return '';
}

/* Whether `ask` waits for the answer of the member signed in as `uid`. */
export function waitsFor(ask, uid, now = Date.now()) {
  return !!ask && !!uid && ask.status === 'asking' && ask.askedUid === uid && Number(ask.expiresAt || 0) > now;
}
