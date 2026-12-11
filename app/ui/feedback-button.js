/* The round button that opens Duty Assistant. It is also the notification
   light: its sheep is white and floats when nothing is new, and turns the
   color of the most important waiting item (see services/alerts.js), bobbing
   with a soft ring in that color. It lives outside #view so live redraws leave
   the open assistant alone. Problem reports and suggestions go through the
   assistant, which sends them after the member confirms. */
import { SHEEP } from '../services/alerts.js';

let button = null, openAssistant = null;

export function syncFeedbackButton(show, assistant = null, alert = { kind: 'none', text: '' }) {
  openAssistant = assistant;
  if (show && !button) {
    button = document.createElement('button');
    button.type = 'button';
    button.className = 'feedback-button assistant-launch';
    button.setAttribute('aria-haspopup', 'dialog');
    button.innerHTML = '<span class="assistant-launch-ring" aria-hidden="true"></span><img class="assistant-launch-sheep" alt="" width="58" height="58">';
    button.addEventListener('click', () => openAssistant?.());
    document.body.appendChild(button);
  }
  if (!button) return;
  button.hidden = !show || !openAssistant;
  const kind = SHEEP[alert.kind] ? alert.kind : 'none';
  if (button.dataset.alert !== kind) {
    button.dataset.alert = kind;
    button.querySelector('img').src = SHEEP[kind];
  }
  // The name stays "Open Duty Assistant"; what is waiting is its description.
  if (button.getAttribute('aria-label') !== 'Open Duty Assistant') button.setAttribute('aria-label', 'Open Duty Assistant');
  if (alert.text) button.setAttribute('aria-description', alert.text); else button.removeAttribute('aria-description');
  const title = 'Open Duty Assistant' + (alert.text ? ': ' + alert.text : '');
  if (button.title !== title) button.title = title;
}
