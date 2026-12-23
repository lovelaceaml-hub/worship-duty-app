/* Settings, Notifications: a switch for each kind of alert that applies to
   the member, and when the duty reminder comes ("Day before" or "Morning
   of"). The choices are the member's own (services/notify-prefs.js), so
   they apply on every device they use; the switch above them turns this
   device's notifications on or off. */
import { html } from '../html.js';
import { defineActions } from '../actions.js';
import { viewingAs } from '../services/view-as.js';
import { currentPrefs, savePrefs, myNotifyTypes, leadsRequests, notifyPrefs } from '../services/notify-prefs.js';

const LABELS = {
  newDuty: () => ['New duty assigned', 'When a duty is added for you'],
  reminder: () => ['Duty reminders', 'A little reminder before each duty'],
  dutyChanges: () => ['Changes to my duties', 'A duty that goes to someone else, or moves to a new time'],
  requests: () => leadsRequests()
    ? ['Requests and answers', 'New requests in your departments, and answers to yours']
    : ['Answers to my requests', 'When a leader answers a change request'],
  songs: () => ['Song reminders', 'When your song list is not confirmed three days before you preside']
};

const TIMES = [['dayBefore', 'Day before'], ['morningOf', 'Morning of']];

function typeRow(type, on) {
  const [name, detail] = LABELS[type]();
  return html`<label class="settings-row switch-row notify-type"><span class="row-text"><span class="row-name">${name}</span><span class="row-detail">${detail}</span></span>
    <input type="checkbox" role="switch" class="notify-toggle" data-change="notify-type" data-type="${type}" aria-label="${name}"${notifyPrefs.loading ? ' disabled' : ''}${on ? ' checked' : ''}></label>`;
}

function timeRow(choice) {
  const index = Math.max(0, TIMES.findIndex(([value]) => value === choice));
  return html`<div class="settings-row notify-time-row"><span class="row-text"><span class="row-name">Reminder time</span>
      <span class="row-detail">${choice === 'morningOf' ? '7:00 AM on the day of each duty' : 'In the 24 hours before each duty'}</span></span>
    <div class="notify-segmented" role="radiogroup" aria-label="Reminder time" data-choice="${index}">
      <span class="notify-segmented-thumb" aria-hidden="true"></span>
      ${TIMES.map(([value, label]) => html`<button type="button" role="radio" aria-checked="${value === choice ? 'true' : 'false'}" data-act="notify-time" data-value="${value}"${notifyPrefs.loading ? ' disabled' : ''}>${label}</button>`)}
    </div></div>`;
}

/* The choices, or '' while viewing as someone else (the choices belong to
   the member's own sign-in). */
export function render() {
  if (viewingAs()) return '';
  const types = myNotifyTypes();
  if (!types.length) return '';
  const prefs = currentPrefs();
  return html`<div class="settings-card notify-prefs" data-loaded="${notifyPrefs.owner ? 'true' : 'false'}">
    ${types.map(type => typeRow(type, prefs[type]))}
    ${types.includes('reminder') && prefs.reminder ? timeRow(prefs.reminderTime) : ''}
    ${notifyPrefs.error ? html`<p class="settings-note form-error">${notifyPrefs.error}</p>` : ''}
  </div>`;
}

defineActions({
  'notify-type': { run: el => savePrefs({ [el.dataset.type]: !!el.checked }), allowed: () => !viewingAs() },
  'notify-time': {
    run: el => (currentPrefs().reminderTime === el.dataset.value ? null : savePrefs({ reminderTime: el.dataset.value })),
    allowed: () => !viewingAs()
  }
});
