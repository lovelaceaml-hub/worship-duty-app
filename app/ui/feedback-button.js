/* The round button that opens Little Assistant. It is also the notification
   light: its sheep is white and floats when nothing is new, and turns the
   color of the most important waiting item (see services/alerts.js), bobbing
   with a soft ring in that color. When something is waiting, a tap shows
   Little's card above the bar first: everything waiting, each with a button
   to where it is handled, and "Ask Little" for the chat. The white sheep
   opens the chat straight away. Both live outside #view so live redraws
   leave them alone. */
import { html, plural } from '../html.js';
import { defineActions } from '../actions.js';
import { SHEEP, allAlerts, followAlert } from '../services/alerts.js';

let button = null, card = null, openAssistant = null, waiting = [];

const closeIcon = html`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>`;

/* Little's list, shared with the chat's welcome (screens/manage/plan-assistant.js). */
export function alertItems(alerts) {
  return html`<ul class="little-items">${alerts.map((alert, at) => html`<li data-alert="${alert.kind}">
      <span class="little-dot" aria-hidden="true"></span>
      <span class="little-text"><small>${alert.label}</small>${alert.text}</span>
      <button type="button" class="${at ? 'little-go' : 'little-go is-first'}" data-act="little-follow" data-target="${alert.target}" aria-label="${alert.action}: ${alert.text}">${alert.action}</button>
    </li>`)}</ul>`;
}

function cardMarkup() {
  return html`<div class="little-head">
      <img src="${SHEEP[waiting[0].kind]}" alt="" width="32" height="32">
      <p><strong id="little-card-title">Little</strong><span>${plural(waiting.length, 'thing')} for you</span></p>
      <button type="button" class="little-close" data-act="little-close" aria-label="Close">${closeIcon}</button>
    </div>
    ${alertItems(waiting)}
    <button type="button" class="little-ask" data-act="little-ask">Ask Little</button>`;
}

const cardOpen = () => !!card && !card.hidden;

function showCard() {
  if (!card) {
    card = document.createElement('section');
    card.id = 'little-card';
    card.className = 'little-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-labelledby', 'little-card-title');
    card.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); hideCard(true); } });
    document.body.appendChild(card);
  }
  card.innerHTML = String(cardMarkup());
  card.hidden = false;
  button.setAttribute('aria-expanded', 'true');
  document.addEventListener('pointerdown', outside, true);
  card.querySelector('.little-go').focus({ preventScroll: true });
}

function hideCard(refocus = false) {
  if (!cardOpen()) return;
  card.hidden = true;
  button?.setAttribute('aria-expanded', 'false');
  document.removeEventListener('pointerdown', outside, true);
  if (refocus) button?.focus({ preventScroll: true });
}

function outside(event) {
  if (!card.contains(event.target) && !button.contains(event.target)) hideCard();
}

export function syncFeedbackButton(show, assistant = null, alert = { kind: 'none', text: '' }) {
  openAssistant = assistant;
  if (show && !button) {
    button = document.createElement('button');
    button.type = 'button';
    button.className = 'feedback-button assistant-launch';
    button.setAttribute('aria-haspopup', 'dialog');
    button.innerHTML = '<span class="assistant-launch-ring" aria-hidden="true"></span><img class="assistant-launch-sheep" alt="" width="58" height="58">';
    button.addEventListener('click', () => {
      if (cardOpen()) hideCard();
      else if (waiting.length) showCard();
      else openAssistant?.();
    });
    button.addEventListener('keydown', event => { if (event.key === 'Escape' && cardOpen()) { event.preventDefault(); hideCard(); } });
    document.body.appendChild(button);
  }
  if (!button) return;
  button.hidden = !show || !openAssistant;
  // The sheep shows the top item; the card lists them all.
  waiting = button.hidden ? [] : allAlerts();
  const kind = SHEEP[alert.kind] ? alert.kind : 'none';
  if (button.dataset.alert !== kind) {
    button.dataset.alert = kind;
    button.querySelector('img').src = SHEEP[kind];
  }
  if (waiting.length) {
    button.setAttribute('aria-controls', 'little-card');
    if (!cardOpen()) button.setAttribute('aria-expanded', 'false');
  } else {
    button.removeAttribute('aria-controls');
    button.removeAttribute('aria-expanded');
  }
  if (!waiting.length) hideCard();
  else if (cardOpen() && !card.contains(document.activeElement)) card.innerHTML = String(cardMarkup());
  // The name stays "Ask Little"; what is waiting is its description.
  if (button.getAttribute('aria-label') !== 'Ask Little') button.setAttribute('aria-label', 'Ask Little');
  if (alert.text) button.setAttribute('aria-description', alert.text); else button.removeAttribute('aria-description');
  const title = 'Ask Little' + (alert.text ? ': ' + alert.text : '');
  if (button.title !== title) button.title = title;
}

defineActions({
  'little-close': () => hideCard(true),
  'little-ask': () => { hideCard(); openAssistant?.(); },
  'little-follow': el => { hideCard(); followAlert(el.dataset.target); }
});
