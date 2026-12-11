/* Which sheep the round Little Assistant button shows: the most important thing
   waiting for this member, or the white sheep when nothing is new.
   Order (docs/design/redesign-2026-12): red (a duty needs a replacement) >
   yellow (requests or double duties to answer) > orange (you serve today or
   tomorrow) > blue (a new duty for you) > purple (one of your duties changed)
   > white. Each state carries the words read out for the button. */
import { data, ui } from '../store.js';
import { dutiesOf, upcoming, startsAt } from '../lib/services.js';
import { pacificNow } from '../lib/dates.js';
import { hasNewDuties, recentUpdates, lastDutyVisit } from './notifications.js';

export const SHEEP = {
  none: 'assets/sheep/white.webp?v=DEV',
  x: 'assets/sheep/x.webp?v=DEV',
  warning: 'assets/sheep/warning.webp?v=DEV',
  bell: 'assets/sheep/bell.webp?v=DEV',
  info: 'assets/sheep/info.webp?v=DEV',
  sync: 'assets/sheep/sync.webp?v=DEV',
  check: 'assets/sheep/check.webp?v=DEV',
  mail: 'assets/sheep/mail.webp?v=DEV'
};

const plural = (count, one, many) => count + ' ' + (count === 1 ? one : many);

/* serveSoon: a duty of mine starting within the next 36 hours (today or tomorrow). */
function serveSoon() {
  if (!ui.me) return 0;
  const now = pacificNow().wall;
  return dutiesOf(ui.me, upcoming(data.services, now)).filter(item => {
    const start = startsAt(item.service);
    return start > now && start - now < 36 * 3600 * 1000;
  }).length;
}

/* attention: attentionCounts() for leaders, {} for everyone else. */
export function currentAlert(attention = {}) {
  if (attention.replacements) {
    return { kind: 'x', text: plural(attention.replacements, 'duty needs', 'duties need') + ' a replacement' };
  }
  const answer = (attention.requests || 0) + (attention.conflicts || 0);
  if (answer) {
    const parts = [];
    if (attention.requests) parts.push(plural(attention.requests, 'change request', 'change requests'));
    if (attention.conflicts) parts.push(plural(attention.conflicts, 'double duty', 'double duties'));
    return { kind: 'warning', text: parts.join(' and ') + ' waiting' };
  }
  const soon = serveSoon();
  if (soon) return { kind: 'bell', text: soon === 1 ? 'You serve soon' : 'You serve ' + soon + ' times soon' };
  if (ui.me && hasNewDuties()) {
    const since = lastDutyVisit();
    const fresh = recentUpdates().filter(update => Number(update.t) > since);
    if (fresh.some(update => update.change === 'added')) return { kind: 'info', text: 'You have a new duty' };
    return { kind: 'sync', text: 'One of your duties changed' };
  }
  return { kind: 'none', text: '' };
}
