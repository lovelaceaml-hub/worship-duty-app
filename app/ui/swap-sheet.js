/* The member's swap picker, a bottom sheet over My Duties: pick a teammate
   who can take the duty (the server lists them, by the planner's rule),
   then optionally one of their duties to take in return, add a note and
   send. It is a modal <dialog> on the page body, drawn by this module
   alone, so live redraws of My Duties leave it as it is. */
import { html } from '../html.js';
import { defineActions } from '../actions.js';
import { data, ui, feature, nameOf, onMemberChange } from '../store.js';
import { problem } from '../firebase.js';
import { findPartners, sendSwap, sentSwapFor } from '../services/swaps.js';
import { openRequestFor } from '../lib/requests.js';
import { serviceId, serviceClock, isUpcoming } from '../lib/services.js';
import { shortDate } from '../lib/dates.js';
import { dutyName } from '../config/duties.js';

let sheet = null;
let state = null; // { service, duty, partners, error, uid, back, note, busy }

const backKey = item => item.serviceId + '|' + item.duty;
const when = item => shortDate(item.date) + ' · ' + item.service;

/* The Swap button on a duty in My Duties. */
export function swapButton(item, className = 'request-pill') {
  if (!feature('swaps') || !isUpcoming(item.service) || sentSwapFor(item.service, item.duty) ||
      openRequestFor(data.requests, data.services, serviceId(item.service), item.duty, ui.me)) return '';
  return html`<button type="button" class="${className} swap-pill" data-act="swap-open" data-service="${serviceId(item.service)}" data-duty="${item.duty}"
    aria-haspopup="dialog" aria-label="Swap ${dutyName(item.duty)}, ${shortDate(item.service.date)}, ${serviceClock(item.service)} with a teammate">Swap</button>`;
}

function partnerList() {
  if (state.error) return html`<p class="card-note is-warning">${state.error}</p>
    <button type="button" class="swap-secondary" data-act="swap-retry">Try again</button>`;
  if (!state.partners) return html`<p class="hint swap-loading" role="status">Finding teammates who can take it…</p>`;
  if (!state.partners.length) return html`<p class="hint">No one else in your department can take this duty then. Ask your leader for a change instead.</p>`;
  return html`<div class="swap-chips" role="group" aria-label="Teammates">${state.partners.map(partner => html`<button type="button" class="swap-chip"
    data-act="swap-partner" data-key="${partner.memberUid}" aria-pressed="${state.uid === partner.memberUid}">${nameOf(partner.memberName)}</button>`)}</div>`;
}

function returnList(partner) {
  if (!partner) return '';
  const first = partner.memberName.split(' ').slice(-1)[0];
  return html`<fieldset class="swap-step">
    <legend>Take one of ${nameOf(partner.memberName)}'s duties in return?</legend>
    <div class="swap-chips" role="group">
      ${partner.oneWay ? html`<button type="button" class="swap-chip" data-act="swap-back" data-key="" aria-pressed="${state.back === ''}">No, just hand it over</button>` : ''}
      ${partner.returns.map(item => html`<button type="button" class="swap-chip" data-act="swap-back" data-key="${backKey(item)}"
        aria-pressed="${state.back === backKey(item)}">${dutyName(item.duty)} · ${when(item)}</button>`)}
    </div>
    ${partner.oneWay ? '' : html`<p class="hint small">${first} already serves in that service, so this works only as a trade.</p>`}
  </fieldset>`;
}

function markup() {
  const partner = state.partners && state.partners.find(item => item.memberUid === state.uid);
  const back = partner && state.back ? partner.returns.find(item => backKey(item) === state.back) : null;
  const ready = partner && (back || (partner.oneWay && state.back === ''));
  return html`<form class="swap-sheet-body" data-act="swap-send">
    <div class="swap-grabber" aria-hidden="true"></div>
    <header class="swap-sheet-head">
      <div><h2 id="swap-title">Swap ${dutyName(state.duty)}</h2>
        <p class="hint">${shortDate(state.service.date)} · ${state.service.service} · ${serviceClock(state.service)}</p></div>
      <button type="button" class="swap-close" data-act="swap-close" aria-label="Close">×</button>
    </header>
    <fieldset class="swap-step"><legend>Who can take it?</legend>${partnerList()}</fieldset>
    ${returnList(partner)}
    ${partner ? html`<label class="field-label" for="swap-note">A note for ${nameOf(partner.memberName)} (optional)</label>
      <textarea id="swap-note" data-input="swap-note" rows="2" maxlength="500">${state.note}</textarea>` : ''}
    <p class="hint small">${nameOf(partner ? partner.memberName : 'Your teammate')} accepts first, then your leader approves. You stay on this duty until then.</p>
    <button type="submit" class="swap-primary"${ready && !state.busy ? '' : ' disabled'}>${state.busy ? 'Sending…'
      : partner ? (back ? 'Ask ' + nameOf(partner.memberName) + ' to trade' : 'Ask ' + nameOf(partner.memberName) + ' to take it') : 'Choose a teammate'}</button>
  </form>`;
}

/* Draw the sheet, and give focus to `focus`: a selector, or the button
   pressed (it is drawn again, so its new copy gets it). */
function paint(focus = '') {
  if (!sheet || !state) return;
  sheet.innerHTML = String(markup());
  const target = typeof focus === 'string' ? (focus && sheet.querySelector(focus))
    : [...sheet.querySelectorAll('button')].find(button => button.dataset.act === focus.dataset.act && (button.dataset.key || '') === (focus.dataset.key || ''));
  if (target) target.focus();
}

function load() {
  state.partners = null;
  state.error = '';
  const asked = state;
  findPartners(state.service, state.duty).then(partners => {
    if (state !== asked) return;
    state.partners = partners;
    // One teammate only: choose them.
    if (partners.length === 1) state.uid = partners[0].memberUid;
    if (partners.length === 1 && !partners[0].oneWay && partners[0].returns.length === 1) state.back = backKey(partners[0].returns[0]);
    paint(sheet.contains(document.activeElement) ? '' : '.swap-close');
  }, error => {
    if (state !== asked) return;
    state.error = problem(error, 'The list of teammates did not load.');
    paint();
  });
}

function open(service, duty, from) {
  if (!sheet) {
    sheet = document.createElement('dialog');
    sheet.className = 'swap-sheet';
    sheet.setAttribute('aria-labelledby', 'swap-title');
    sheet.addEventListener('close', () => {
      const back = state && state.from;
      state = null;
      sheet.innerHTML = '';
      if (back && document.contains(back)) back.focus();
    });
    // A tap on the dimmed page outside the sheet closes it.
    sheet.addEventListener('click', event => { if (event.target === sheet) sheet.close(); });
    document.body.append(sheet);
  }
  state = { service, duty, partners: null, error: '', uid: '', back: '', note: '', busy: false, from };
  paint();
  if (!sheet.open) sheet.showModal();
  load();
}

/* A member change (signing out, a session the server ended, View as) closes
   the picker: the last member's teammates and note go with it. */
onMemberChange(() => { if (sheet && sheet.open) sheet.close(); });

defineActions({
  'swap-open': {
    allowed: el => {
      const service = data.services.find(item => serviceId(item) === el.dataset.service);
      return !!service && (service.assignments || {})[el.dataset.duty] === ui.me;
    },
    run: el => open(data.services.find(item => serviceId(item) === el.dataset.service), el.dataset.duty, el)
  },
  'swap-close': () => { if (sheet) sheet.close(); },
  'swap-retry': () => { if (state) { load(); paint('.swap-close'); } },
  'swap-partner': el => {
    if (!state || state.busy) return;
    state.uid = el.dataset.key;
    const partner = state.partners.find(item => item.memberUid === state.uid);
    state.back = partner && !partner.oneWay && partner.returns.length === 1 ? backKey(partner.returns[0]) : '';
    paint(el);
  },
  'swap-back': el => {
    if (!state || state.busy) return;
    state.back = el.dataset.key;
    paint(el);
  },
  'swap-note': el => { if (state) state.note = el.value; },
  'swap-send': async () => {
    if (!state || state.busy) return;
    const partner = state.partners && state.partners.find(item => item.memberUid === state.uid);
    if (!partner) return;
    const back = state.back ? partner.returns.find(item => backKey(item) === state.back) : null;
    if (!back && !partner.oneWay) return;
    const sending = state;
    sending.busy = true;
    paint();
    const sent = await sendSwap(sending.service, sending.duty, partner, back, sending.note);
    if (state !== sending) return;
    sending.busy = false;
    if (sent) sheet.close(); else paint();
  }
});
