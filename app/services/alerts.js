/* What Little has to tell this member: everything waiting, most important
   first. The sheep takes the colour of the first item; tapping it shows the
   whole list (ui/feedback-button.js), and so does the chat's welcome.
   Order (docs/design/redesign-2026-12): red (a duty needs a replacement) >
   yellow (requests or double duties to answer) > orange (you serve today or
   tomorrow) > blue (a new duty for you) > purple (one of your duties changed)
   > green (a change you asked for was approved) > white. Pink (a reply
   waiting) needs replies stored on the server, so it is not shown yet.
   Leader items stay until handled; blue, purple and green clear once the
   member opens the My Duty tab. */
import { data, ui, canonical, readJSON, writeJSON, onMyDuties } from '../store.js';
import { dutiesOf, upcoming, startsAt } from '../lib/services.js';
import { hasStarted } from '../lib/requests.js';
import { pacificNow } from '../lib/dates.js';
import { plural } from '../html.js';
import { goTo, mayLeave } from '../render.js';
import { openTab } from '../navigation.js';
import { hasNewDuties, recentUpdates, lastDutyVisit } from './notifications.js';
import { attentionCounts } from './attention.js';
import { canManageAnyDepartment } from './access.js';
import { viewingAs } from './view-as.js';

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

const NONE = { kind: 'none', text: '' };
/* Where each item leads: Manage home for what a leader answers, the
   My Duty tab for the member's own duties. */
const REVIEW = { action: 'Review', target: 'manage' };
const DUTIES = { action: 'See duties', target: 'my' };

/* serveSoon: a duty of mine starting within the next 36 hours (today or tomorrow). */
function serveSoon() {
  if (!ui.me) return 0;
  const now = pacificNow().wall;
  return dutiesOf(ui.me, upcoming(data.services, now)).filter(item => {
    const start = startsAt(item.service);
    return start > now && start - now < 36 * 3600 * 1000;
  }).length;
}

/* My change requests a leader approved, for services still ahead, that I
   have not seen. Being on the My Duty tab marks them seen, as with new duties. */
function approvedUnseen() {
  if (!ui.me || viewingAs()) return [];
  const key = 'wds-approved-seen-' + ui.me;
  const approved = data.requests.filter(request => request.status === 'approved' &&
    canonical(request.name) === canonical(ui.me) && !hasStarted(request, data.services)).map(request => request.id);
  const seen = readJSON(key, []);
  const unseen = approved.filter(id => !seen.includes(id));
  if (!onMyDuties()) return unseen;
  if (unseen.length) writeJSON(key, approved);
  return [];
}

/* attention: attentionCounts(), which only leaders have. */
export function allAlerts(attention = canManageAnyDepartment() ? attentionCounts() : {}) {
  const out = [];
  if (attention.replacements) {
    out.push({ kind: 'x', label: 'Replacement', text: plural(attention.replacements, 'duty needs', 'duties need') + ' a replacement', ...REVIEW });
  }
  if (attention.requests || attention.swaps || attention.conflicts) {
    const parts = [];
    if (attention.requests) parts.push(plural(attention.requests, 'change request', 'change requests'));
    if (attention.swaps) parts.push(plural(attention.swaps, 'swap', 'swaps'));
    if (attention.conflicts) parts.push(plural(attention.conflicts, 'double duty', 'double duties'));
    out.push({ kind: 'warning', label: 'To answer', text: parts.join(' and ') + ' waiting', ...REVIEW });
  }
  const soon = serveSoon();
  if (soon) out.push({ kind: 'bell', label: 'Serving soon', text: soon === 1 ? 'You serve soon' : 'You serve ' + soon + ' times soon', ...DUTIES });
  if (ui.me && hasNewDuties()) {
    const since = lastDutyVisit();
    const added = recentUpdates().some(update => Number(update.t) > since && update.change === 'added');
    out.push(added ? { kind: 'info', label: 'New duty', text: 'You have a new duty', ...DUTIES }
      : { kind: 'sync', label: 'Duty changed', text: 'One of your duties changed', ...DUTIES });
  }
  const approved = approvedUnseen().length;
  if (approved) {
    out.push({ kind: 'check', label: 'Approved', text: approved === 1 ? 'Your change request was approved' : approved + ' of your change requests were approved', ...DUTIES });
  }
  return out;
}

/* The sheep is coloured only for something new (Anthony, 2026-12-12):
   opening Little marks everything waiting as seen, and the sheep goes back
   to white until an item that was not there before turns up. */
const seenKey = () => 'wds-little-seen-' + (ui.me || '');
const signature = item => item.kind + '|' + item.text;

export function markAlertsSeen(attention = canManageAnyDepartment() ? attentionCounts() : {}) {
  if (!ui.me || viewingAs()) return;
  writeJSON(seenKey(), allAlerts(attention).map(signature));
}

/* The sheep's colour: the first item waiting that is new since Little was
   last opened, or the white sheep. */
export function currentAlert(attention = {}) {
  const seen = ui.me ? readJSON(seenKey(), []) : [];
  return allAlerts(attention).find(item => !seen.includes(signature(item))) || NONE;
}

/* Go to where an item is handled. */
export function followAlert(target) {
  if (target === 'my') { openTab('my'); return; }
  if (!mayLeave('manage')) return;
  ui.manage = 'home';
  ui.departmentView = null;
  goTo('manage', { asked: true });
}
