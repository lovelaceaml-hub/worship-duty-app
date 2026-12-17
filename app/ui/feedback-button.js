/* The round button that opens Little Assistant. It is also the notification
   light: its sheep is white and floats when nothing is new, and turns the
   color of the most important waiting item (see services/alerts.js), bobbing
   with a soft ring in that color. A tap always opens the chat; anything
   waiting shows there as Little's own messages, above the conversation
   (screens/manage/plan-assistant.js). It lives outside #view so live redraws
   leave it alone.
   The sheep floats on its own (ui/little-spot.js): at the bottom right by
   default outside navigation, and can be dragged into the bar or to a side; a
   double tap on a moved sheep puts it back in the corner. It listens,
   nods while Little answers and hops when something goes well
   (ui/little.js, styles/ux-pieces.css). */
import { SHEEP } from '../services/alerts.js';
import { floatSheep, littlePlacement } from './little-spot.js';

let button = null, openAssistant = null, sheep = null, permitted = false;

window.addEventListener('little-placement', () => {
  if (button) {
    button.hidden = !permitted || littlePlacement() === 'hidden';
    const select = document.querySelector('[data-little-placement]');
    if (select) select.value = littlePlacement();
    sheep?.place();
  }
});

const open = () => { if (button && !button.hidden) openAssistant?.(); };

export function syncFeedbackButton(show, assistant = null, alert = { kind: 'none', text: '' }) {
  openAssistant = assistant;
  permitted = !!show && !!assistant;
  if (show && !button) {
    button = document.createElement('button');
    button.type = 'button';
    button.className = 'feedback-button assistant-launch';
    button.setAttribute('aria-haspopup', 'dialog');
    // The sheep sits in a wrapper that follows Little's state (ui/little.js:
    // a tilt, a nod, a hop with three dots), so its own float and bob stay.
    button.innerHTML = '<span class="assistant-launch-ring" aria-hidden="true"></span><span class="little-motion"><img class="assistant-launch-sheep" alt="" width="58" height="58" draggable="false"></span><span class="little-dots" aria-hidden="true"><i></i><i></i><i></i></span>';
    document.body.appendChild(button);
    // A long press, right click or the context-menu key opens the chat too.
    sheep = floatSheep(button, { onTap: open, onMenu: open });
  }
  if (!button) return;
  button.hidden = !show || !openAssistant || littlePlacement() === 'hidden';
  const kind = SHEEP[alert.kind] ? alert.kind : 'none';
  if (button.dataset.alert !== kind) {
    button.dataset.alert = kind;
    button.querySelector('img').src = SHEEP[kind];
  }
  sheep.place();
  // The name stays "Little Assistant"; what is waiting is its description.
  if (button.getAttribute('aria-label') !== 'Little Assistant') button.setAttribute('aria-label', 'Little Assistant');
  if (alert.text) button.setAttribute('aria-description', alert.text); else button.removeAttribute('aria-description');
  const title = 'Little Assistant' + (alert.text ? ': ' + alert.text : '');
  if (button.title !== title) button.title = title;
}
