/* Swaps in Manage, Requests, for the department picked: each swap waiting
   in a department this leader answers for. One the teammate accepted can be
   approved, which exchanges the duties (resolveDutyAttention); any waiting
   swap can be declined. The member and the teammate are told either way. */
import { html } from '../html.js';
import { defineActions } from '../actions.js';
import { data, nameOf } from '../store.js';
import { renderSoon } from '../render.js';
import { notice } from './banners.js';
import { problem } from '../firebase.js';
import { decideSwap } from '../services/swaps.js';
import { canResolveRequest } from '../services/access.js';
import { isWaiting } from '../lib/swaps.js';
import { shortDate, shortStamp } from '../lib/dates.js';
import { dutyName } from '../config/duties.js';
import { moment } from './moments.js';

const busy = new Set();

function waiting(department) {
  return data.swaps.filter(swap => canResolveRequest(swap) && isWaiting(swap, data.services) &&
    (department === 'All' || swap.department === department)).sort((a, b) => a.createdAt - b.createdAt);
}

function row(swap) {
  const ready = swap.status === 'accepted';
  const working = busy.has(swap.id);
  return html`<article class="card request swap-card" data-swap="${swap.id}">
    <div class="card-title-row"><h3 class="card-subtitle">Swap · ${nameOf(swap.name)} and ${nameOf(swap.partnerName)}</h3>
      <span class="swap-status" data-status="${swap.status}">${ready ? 'Ready to approve' : 'Waiting for ' + nameOf(swap.partnerName)}</span></div>
    <ul class="swap-sides">
      <li>${nameOf(swap.partnerName)} takes <strong>${dutyName(swap.duty)}</strong> · ${shortDate(swap.date)} · ${swap.service}</li>
      ${swap.returnDuty ? html`<li>${nameOf(swap.name)} takes <strong>${dutyName(swap.returnDuty)}</strong> · ${shortDate(swap.returnDate)} · ${swap.returnService}</li>` : ''}
    </ul>
    <p class="hint small">Asked ${shortStamp(swap.createdAt)}${ready ? '' : '. You can approve once ' + nameOf(swap.partnerName) + ' accepts.'}</p>
    ${swap.note ? html`<blockquote class="note">${swap.note}</blockquote>` : ''}
    <div class="button-row">
      <button type="button" class="swap-primary" data-act="swap-approve" data-id="${swap.id}"${ready && !working ? '' : ' disabled'}>${working ? 'Saving…' : 'Approve swap'}</button>
      <button type="button" class="swap-secondary" data-act="swap-refuse" data-id="${swap.id}"${working ? ' disabled' : ''}>Decline</button>
    </div>
  </article>`;
}

/* The swap rows for Manage, Requests, or nothing. */
export function swapRows(department) {
  const list = waiting(department);
  return list.length ? html`<h3 class="swap-rows-title">Swaps</h3>${list.map(row)}` : '';
}

async function decide(el, decision) {
  const swap = data.swaps.find(item => item.id === el.dataset.id);
  if (!swap || busy.has(swap.id)) return;
  busy.add(swap.id);
  renderSoon();
  try {
    await decideSwap(swap, decision);
    notice(decision === 'approved'
      ? 'Swap approved. ' + nameOf(swap.partnerName) + ' has ' + dutyName(swap.duty) + (swap.returnDuty ? ' and ' + nameOf(swap.name) + ' has ' + dutyName(swap.returnDuty) : '') + ' now.'
      : 'Swap declined. The duties stay as they were.');
    if (decision === 'approved') moment('swap-done');
  } catch (error) {
    notice('That was not saved: ' + problem(error), true);
  } finally {
    busy.delete(swap.id);
    renderSoon();
  }
}

const resolvable = el => canResolveRequest(data.swaps.find(item => item.id === el.dataset.id));

defineActions({
  'swap-approve': { allowed: resolvable, run: el => decide(el, 'approved') },
  'swap-refuse': {
    allowed: resolvable,
    run: el => { if (confirm('Decline this swap? Both members keep their duties.')) return decide(el, 'declined'); }
  }
});
