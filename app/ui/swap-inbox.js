/* Swaps at the top of My Duties: each swap a teammate asked this member to
   take, with Accept and Decline, then the member's own swaps still waiting,
   with Cancel. The Swap button on each duty and its picker are in
   swap-sheet.js; My Duties imports both from here. */
import { html } from '../html.js';
import { defineActions } from '../actions.js';
import { data, feature, nameOf, onMemberChange } from '../store.js';
import { renderSoon } from '../render.js';
import { incomingSwaps, sentSwaps, answerSwap, cancelSwap } from '../services/swaps.js';
import { shortDate } from '../lib/dates.js';
import { dutyName } from '../config/duties.js';
import { swapButton } from './swap-sheet.js';

export { swapButton };

const busy = new Set(); // swap ids being answered or cancelled

onMemberChange(() => busy.clear());

const side = (duty, date, service) => html`<strong>${dutyName(duty)}</strong> · ${shortDate(date)} · ${service}`;

function incomingCard(swap) {
  const working = busy.has(swap.id);
  return html`<section class="card swap-card" data-swap="${swap.id}" aria-labelledby="swap-${swap.id}">
    <div class="swap-card-head"><span class="swap-badge" aria-hidden="true">⇄</span>
      <h3 id="swap-${swap.id}" class="card-subtitle">${nameOf(swap.name)} asks you to ${swap.returnDuty ? 'trade' : 'take a duty'}</h3></div>
    <ul class="swap-sides">
      <li><span class="swap-side-label">You take</span> ${side(swap.duty, swap.date, swap.service)}</li>
      ${swap.returnDuty ? html`<li><span class="swap-side-label">You give</span> ${side(swap.returnDuty, swap.returnDate, swap.returnService)}</li>` : ''}
    </ul>
    ${swap.note ? html`<blockquote class="note">${swap.note}</blockquote>` : ''}
    <p class="hint small">If you accept, your leader approves it next.</p>
    <div class="button-row">
      <button type="button" class="swap-primary" data-act="swap-accept" data-id="${swap.id}"${working ? ' disabled' : ''}>Accept</button>
      <button type="button" class="swap-secondary" data-act="swap-decline" data-id="${swap.id}"${working ? ' disabled' : ''}>Decline</button>
    </div>
  </section>`;
}

function sentRow(swap) {
  const waitingOn = swap.status === 'accepted' ? 'Waiting for your leader' : 'Waiting for ' + nameOf(swap.partnerName);
  return html`<li class="swap-row" data-swap="${swap.id}">
    <span class="swap-row-text">${side(swap.duty, swap.date, swap.service)} with ${nameOf(swap.partnerName)}${swap.returnDuty
      ? html`, for ${dutyName(swap.returnDuty)} · ${shortDate(swap.returnDate)}` : ''}</span>
    <span class="swap-status" data-status="${swap.status}">${waitingOn}</span>
    <button type="button" class="link" data-act="swap-cancel" data-id="${swap.id}"${busy.has(swap.id) ? ' disabled' : ''}>Cancel</button>
  </li>`;
}

/* The swaps for My Duties' top, or nothing. */
export function swapInbox(incoming = incomingSwaps(), sent = sentSwaps()) {
  if (!feature('swaps')) return '';
  return html`${incoming.map(incomingCard)}
    ${sent.length ? html`<section class="card swap-sent" aria-labelledby="swap-sent-title">
      <h3 id="swap-sent-title" class="card-subtitle">Your swaps</h3>
      <ul class="swap-list">${sent.map(sentRow)}</ul>
    </section>` : ''}`;
}

const find = el => data.swaps.find(swap => swap.id === el.dataset.id);

async function act(el, run) {
  const swap = find(el);
  if (!swap || busy.has(swap.id)) return;
  busy.add(swap.id);
  renderSoon();
  try { await run(swap); } finally {
    busy.delete(swap.id);
    renderSoon();
  }
}

const mine = el => !!incomingSwaps().find(swap => swap.id === el.dataset.id) || 'This swap is no longer waiting for you.';

defineActions({
  'swap-accept': { allowed: mine, run: el => act(el, swap => answerSwap(swap, true)) },
  'swap-decline': {
    allowed: mine,
    run: el => { if (confirm('Decline this swap? ' + nameOf(find(el).name) + ' keeps the duty.')) return act(el, swap => answerSwap(swap, false)); }
  },
  'swap-cancel': {
    allowed: el => !!sentSwaps().find(swap => swap.id === el.dataset.id) || 'This swap is no longer waiting.',
    run: el => { if (confirm('Cancel this swap? You stay on the duty.')) return act(el, cancelSwap); }
  }
});
