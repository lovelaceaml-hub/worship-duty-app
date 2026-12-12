/* My Duties, at the top: a leader asks the member to cover a duty. One card
   per ask, with Accept and Decline. Accepting gives the member the duty (the
   server checks they can take it then); declining lets the leader ask
   someone else. app/services/cover.js has the rest. */
import { html } from '../html.js';
import { defineActions } from '../actions.js';
import { canonical, nameOf } from '../store.js';
import { notice } from './banners.js';
import { problem } from '../firebase.js';
import { shortDate, shortStamp } from '../lib/dates.js';
import { incomingAsks, answerAsk, isBusy, askDuty } from '../services/cover.js';

function card(ask) {
  const working = isBusy(ask.id);
  const leader = nameOf(canonical(ask.createdByName)) || 'Your leader';
  const label = askDuty(ask) + ', ' + shortDate(ask.date) + ' ' + ask.service;
  return html`<article class="cover-card" data-ask="${ask.id}" aria-label="Asked to cover ${label}">
    <div class="cover-card-head"><span class="cover-pill">Can you cover?</span>
      <span class="cover-due">Answer by ${shortStamp(ask.expiresAt, { time: true })}</span></div>
    <h3 class="cover-title">${askDuty(ask)}</h3>
    <p class="cover-when">${shortDate(ask.date)} · ${[ask.worship, ask.service].filter(Boolean).join(' ')}</p>
    <p class="cover-note">${leader} asks if you can take this duty${ask.requesterName ? ' for ' + nameOf(canonical(ask.requesterName)) : ''}.</p>
    <div class="cover-actions">
      <button type="button" class="cover-accept" data-act="cover-accept" data-id="${ask.id}"${working ? ' disabled' : ''}>${working ? 'Saving…' : 'Accept'}</button>
      <button type="button" class="cover-decline" data-act="cover-decline" data-id="${ask.id}"${working ? ' disabled' : ''}>Decline</button>
    </div>
  </article>`;
}

/* The member's asks waiting for an answer, or ''. */
export function coverCards() {
  const list = incomingAsks();
  return list.length ? html`<section class="cover-cards" aria-label="Asked to cover">${list.map(card)}</section>` : '';
}

const mine = el => incomingAsks().find(ask => ask.id === el.dataset.id) || null;

async function answer(el, decision) {
  const ask = mine(el);
  if (!ask) return;
  try {
    const result = await answerAsk(ask, decision);
    if (!result) return;
    notice(decision === 'accept' ? 'Thank you. ' + askDuty(ask) + ' on ' + shortDate(ask.date) + ' is yours now.'
      : 'Declined. Your leader can ask someone else.');
  } catch (error) {
    notice('That was not saved: ' + problem(error), true);
  }
}

defineActions({
  'cover-accept': { allowed: el => !!mine(el) || 'That ask is no longer waiting.', run: el => answer(el, 'accept') },
  'cover-decline': { allowed: el => !!mine(el) || 'That ask is no longer waiting.', run: el => answer(el, 'decline') }
});
