'use strict';

/* Each member's Little Assistant conversation, kept on the server in
   assistantChats/{uid}/turns/{id} (server-only; the member reads it through
   the plannerAssistant callable). The last three days go with every
   question; older turns are an archive searched only when a question refers
   back to an earlier conversation. */

const RECENT_DAYS = 3;
const MAX_RECENT = 30;
const ARCHIVE_SCAN = 400;
const ARCHIVE_MATCHES = 8;
const DAY = 86_400_000;

const turns = (db, uid) => db.collection('assistantChats').doc(uid).collection('turns');

/* `names`: the members named in the turn, so the next question can send it
   with codes in their place. */
async function saveTurn(db, uid, { at, question = '', answer = '', kind = 'answer', names = [] }) {
  const id = String(at).padStart(15, '0') + '-' + Math.random().toString(36).slice(2, 8);
  await turns(db, uid).doc(id).set({ at, question: String(question).slice(0, 500), answer: String(answer).slice(0, 2400), kind, ...(names.length ? { names } : {}) });
}

async function recentTurns(db, uid, timestamp, limit = MAX_RECENT) {
  const snapshot = await turns(db, uid).where('at', '>=', timestamp - RECENT_DAYS * DAY).orderBy('at', 'desc').limit(limit).get();
  return snapshot.docs.map(doc => doc.data()).reverse();
}

const STOP = new Set(['the', 'and', 'for', 'you', 'what', 'when', 'did', 'about', 'with', 'that', 'this', 'was', 'were', 'are', 'can',
  'have', 'had', 'our', 'your', 'tell', 'told', 'said', 'asked', 'earlier', 'before', 'last', 'time', 'remember', 'talked', 'conversation']);
const terms = text => new Set(String(text || '').toLowerCase().match(/[a-z0-9#]{3,}/g)?.filter(word => !STOP.has(word)) || []);
const REFERS_BACK = /\b(?:earlier|before|last (?:time|week|month)|previous(?:ly)?|remember|we (?:talked|discussed|spoke)|you (?:said|told|suggested|recommended)|i (?:asked|told you|said)|our (?:chat|conversation)|ago|back in|archive|history)\b/i;

/* Older turns that share the most words with the question, in time order. */
async function archiveMatches(db, uid, timestamp, question) {
  if (!REFERS_BACK.test(question)) return [];
  const wanted = terms(question);
  const snapshot = await turns(db, uid).where('at', '<', timestamp - RECENT_DAYS * DAY).orderBy('at', 'desc').limit(ARCHIVE_SCAN).get();
  const scored = snapshot.docs.map(doc => doc.data()).map(turn => {
    const words = terms(turn.question + ' ' + turn.answer);
    let score = 0;
    wanted.forEach(word => { if (words.has(word)) score++; });
    return { turn, score };
  });
  const best = scored.filter(item => item.score > 0).sort((a, b) => b.score - a.score || b.turn.at - a.turn.at).slice(0, ARCHIVE_MATCHES);
  // With no shared words ("what did we talk about last week?"), the latest few.
  const chosen = best.length ? best.map(item => item.turn) : scored.slice(0, 4).map(item => item.turn);
  return chosen.sort((a, b) => a.at - b.at);
}

const stamp = at => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short', month: 'short',
  day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(at));

/* "[Wed, Dec 9, 2026, 3:14 PM] Member: … | Assistant: …" */
function turnLine(turn, mask = text => text) {
  return '[' + stamp(turn.at) + '] ' + [turn.question ? 'Member: ' + mask(turn.question) : '',
    turn.answer ? 'Assistant: ' + mask(String(turn.answer).slice(0, 700)) : ''].filter(Boolean).join(' | ');
}

module.exports = { saveTurn, recentTurns, archiveMatches, turnLine, stamp, RECENT_DAYS };
