/* The leader's "ask to cover" control, for a change request's card and a
   duty's row in a service's details. With nothing asked yet it offers
   "Ask {best} to cover" and "Ask the next best" (the best few, one at a
   time); while an ask waits it shows "Asked S. Naomi, waiting" and Stop
   asking; afterwards, how it ended. app/services/cover.js has the rest. */
import { html } from '../html.js';
import { defineActions } from '../actions.js';
import { data, nameOf, canonical } from '../store.js';
import { notice } from './banners.js';
import { problem } from '../firebase.js';
import { serviceId } from '../lib/services.js';
import { coverTarget, coverCandidates, askFor, askLine, askToCover, stopAsking, isBusy } from '../services/cover.js';
import { NEXT_BEST } from '../lib/cover.js';

const serviceNamed = id => data.services.find(service => serviceId(service) === id) || null;

/* The control for `duty` at `service`, or '' where it does not apply.
   `request` is the change request the card is about, if any. */
export function coverControl(service, duty, request = null) {
  const target = coverTarget(service, duty, request);
  if (!target) return '';
  const ask = askFor(target.id, duty);
  const line = askLine(ask);
  if (ask && ask.status === 'asking') {
    return html`<div class="cover-control" data-state="asking">
      <span class="cover-status is-waiting" role="status">${line}</span>
      <button type="button" class="cover-link" data-act="cover-stop" data-id="${ask.id}"${isBusy(ask.id) ? ' disabled' : ''}>Stop asking</button>
    </div>`;
  }
  // How the last ask ended stays in the row while it still says something
  // true: accepted while that member has the duty, otherwise while it waits.
  const ended = ask && line && (ask.status === 'accepted'
    ? canonical((service.assignments || {})[duty] || '') === canonical(ask.askedName)
    : target.askable) ? html`<span class="cover-status is-${ask.status}" role="status">${line}</span>` : '';
  if (!target.askable) return ended ? html`<div class="cover-control" data-state="${ask.status}">${ended}</div>` : '';
  const people = coverCandidates(service, target);
  const key = target.id + '|' + duty;
  const working = isBusy(key);
  const buttons = people === null ? html`<span class="cover-hint">Loading who can take it…</span>`
    : !people.length ? html`<span class="cover-hint">No one else can take it then.</span>`
      : html`<button type="button" class="cover-ask" data-act="cover-ask" data-service="${target.id}" data-duty="${duty}" data-mode="one"${working ? ' disabled' : ''}>Ask ${nameOf(people[0].memberName)} to cover</button>
        ${people.length > 1 ? html`<button type="button" class="cover-link" data-act="cover-ask" data-service="${target.id}" data-duty="${duty}" data-mode="next"${working ? ' disabled' : ''}
          title="Asks ${people.map(profile => nameOf(profile.memberName)).join(', then ')}, one at a time">Ask the next best</button>` : ''}`;
  return html`<div class="cover-control" data-state="${ask ? ask.status : 'none'}">${ended}<div class="cover-buttons">${buttons}</div></div>`;
}

defineActions({
  'cover-ask': {
    allowed: el => !!coverTarget(serviceNamed(el.dataset.service), el.dataset.duty),
    run: async el => {
      const service = serviceNamed(el.dataset.service);
      const target = coverTarget(service, el.dataset.duty);
      const people = target && coverCandidates(service, target);
      if (!target || !target.askable || !people || !people.length) return;
      const mode = el.dataset.mode === 'next' ? 'next' : 'one';
      try {
        const result = await askToCover(service, target, people.slice(0, NEXT_BEST), mode);
        if (result) notice('Asked ' + nameOf(result.askedName) + '. You will hear when they answer' + (mode === 'next' ? '; if they cannot, the next is asked.' : '.'));
      } catch (error) {
        notice('No one was asked: ' + problem(error), true);
      }
    }
  },
  'cover-stop': {
    run: async el => {
      try {
        const result = await stopAsking({ id: el.dataset.id });
        if (result) notice('Stopped asking.');
      } catch (error) {
        notice('That was not saved: ' + problem(error), true);
      }
    }
  }
});
