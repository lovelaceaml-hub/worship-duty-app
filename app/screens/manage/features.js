/* Manage, Features: switches that apply to every member, the site passcode,
   and who hears about new change requests. A switch changes at once, with
   Undo in the toast (ui/undo.js). */
import { html } from '../../html.js';
import { defineActions } from '../../actions.js';
import { data, feature, readText, writeText } from '../../store.js';
import { render as redraw } from '../../render.js';
import { notice } from '../../ui/banners.js';
import { memberOptions } from '../../ui/components.js';
import { FEATURES, featureOn } from '../../config/features.js';
import { byTitle } from '../../lib/names.js';
import { sha256 } from '../../services/session.js';
import { saveSettings, sheet } from '../../services/data-tools.js';
import { isAdmin } from '../../services/access.js';
import { withUndo } from '../../ui/undo.js';

const sections = [
  ['Access & notifications', ['siteLock', 'notifications', 'reminders', 'calendarExport']],
  ['Schedule & songs', ['whoElse', 'choirSong', 'songPicker', 'pastServices', 'emptyDuties', 'conflictWarnings']],
  ['Changes & swaps', ['changeRequests', 'swaps']],
  ['Google Sheet', ['sheetSync', 'sheetWrite']]
];

function switches([title, keys]) {
  return html`<section class="card">
    <h3 class="card-subtitle">${title}</h3>
    ${FEATURES.filter(item => keys.includes(item.id)).map(item => html`<label class="switch-row">
      <span><strong>${item.label}</strong><small>${item.description}</small></span>
      <input type="checkbox" role="switch" data-change="feature" data-id="${item.id}"${feature(item.id) ? ' checked' : ''}>
    </label>`)}
  </section>`;
}

export function render() {
  return html`
    <p class="hint">These apply to every member as soon as you change them.</p>
    <div class="feature-groups">${sections.map(switches)}</div>
    <section class="card">
      <h3 class="card-subtitle">Site passcode</h3>
      <p class="hint">The 4-digit code a new device needs before the app opens. Every other device asks for the new code as soon as it is changed.</p>
      <form class="inline-form" data-act="site-passcode">
        <input type="password" name="code" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" placeholder="New passcode" aria-label="New site passcode" required>
        <input type="password" name="again" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="off" placeholder="The same again" aria-label="New site passcode again" required>
        <button type="submit" class="ghost">Change</button>
      </form>
    </section>
    <section class="card">
      <h3 class="card-subtitle">Scheduler</h3>
      <p class="hint">Gets a phone notification for every new change request, along with that department's leaders.</p>
      <select data-change="scheduler" aria-label="Scheduler">${memberOptions(data.members.slice().sort(byTitle), data.settings.schedulerName || '', 'No one')}</select>
    </section>`;
}

const featureOnIn = (features, id) => featureOn({ features: features || {} }, id);

defineActions({
  feature: {
    allowed: () => isAdmin(),
    run: el => {
      const id = el.dataset.id, on = el.checked;
      // Writing to the Sheet needs a Sheet that was checked in Manage, Data.
      if (id === 'sheetWrite' && on && !(data.settings.sheetId && sheet.check && !sheet.check.error)) {
        notice('Paste the Sheet\'s link in Manage, Data and press "Check the Sheet" first. Then turn this on.', true);
        redraw();
        return;
      }
      const before = data.settings.features;
      const label = (FEATURES.find(item => item.id === id) || { label: id }).label;
      withUndo(label + (on ? ' turned on' : ' turned off'),
        () => saveSettings({ features: Object.assign({}, before, { [id]: on }) }),
        () => saveSettings({ features: Object.assign({}, data.settings.features, { [id]: featureOnIn(before, id) }) }));
    }
  },
  'site-passcode': {
    allowed: () => isAdmin(),
    run: async form => {
      const values = new FormData(form);
      const code = String(values.get('code') || '');
      if (!/^\d{4}$/.test(code)) { notice('Use exactly 4 digits.', true); return; }
      if (code !== String(values.get('again') || '')) { notice('The two passcodes do not match. Type them again.', true); return; }
      if (!confirm('Change the site passcode to ' + code + '? Every other device asks for it right away.')) return;
      const hash = await sha256(code);
      // This device stays open with the new code; if the save fails it keeps the old one.
      const before = readText('wds-site-unlock', '');
      writeText('wds-site-unlock', hash);
      if (await saveSettings({ sitePinHash: hash }, 'Site passcode changed. Other devices ask for the new one now.', { optimistic: false })) form.reset();
      else writeText('wds-site-unlock', before || null);
    }
  },
  scheduler: { allowed: () => isAdmin(), run: el => saveSettings({ schedulerName: el.value }) }
});
