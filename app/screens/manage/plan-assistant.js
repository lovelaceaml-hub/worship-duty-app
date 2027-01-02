import { html, plural } from '../../html.js';
import { defineActions } from '../../actions.js';
import { call, problem } from '../../firebase.js';
import { canonical, data, feature, session, ui } from '../../store.js';
import { goTo, mayLeave, render as redraw } from '../../render.js';
import { DEPARTMENTS, departmentOf, dutyName } from '../../config/duties.js';
import { monthName, shortDate, todayISO } from '../../lib/dates.js';
import { byStart, isUpcoming, serviceId } from '../../lib/services.js';
import { fillDuties } from '../../lib/fill.js';
import { whyNot } from '../../lib/availability.js';
import { canAlsoServe } from '../../lib/conflicts.js';
import { guessDepartments, guessRows } from '../../lib/import-guess.js';
import { notice } from '../../ui/banners.js';
import { isManualOnly } from '../../lib/manual-only.js';
import { reasonNote } from '../../lib/reasons.js';
import { canEditDuty, canEditSongsFor, managedDepartments } from '../../services/access.js';
import { refreshRosters, roster } from '../../services/rosters.js';
import { viewingAs } from '../../services/view-as.js';
import { propose, proposalCount, savingName, waitingScope } from '../../services/planner.js';
import { atService } from './plan-cell.js';
import { draftEmptyDuties, selectDraftScope } from './plan-fill.js';
import { currentScope, departmentsShown, serviceById } from './scope.js';
import { googleSheetFromUrl, SpreadsheetImportError } from '../../services/spreadsheet.js';
import { arrow, attachmentPanel, bindAttachmentEvents, createAttachmentActions, xlsxPicker } from './plan-assistant-attachments.js';
import { choirRows, isChoirList, prepareSongImportReview } from '../../presider/import-review.js';
import { saveChoirSong } from '../../services/schedule.js';
import { draftOnly } from '../../preview.js';
import { sendRequest, withdrawRequest } from '../../services/requests.js';
import { saveOwnDays } from '../../services/departments.js';
import { sendFeedback } from '../../services/feedback.js';
import { openRequestFor, shownStatus } from '../../lib/requests.js';
import { SHEEP as SHEEPS, littleAlerts, alertKey, clearAlerts, followAlert, markAlertsSeen } from '../../services/alerts.js';
import { shownDepartment } from '../schedule/index.js';
import { setLittle, talkFor } from '../../ui/little.js';
import { revealWords } from '../../ui/motion.js';
import { countdownOn, countdownFill, onCountdown } from '../../ui/countdown.js';
import { pageSize } from '../../ui/full-width.js';

const SHEEP = SHEEPS.none;
const TAGLINE = 'Always here to lend a little help.';

const dialog = () => document.getElementById('schedule-assistant-dialog');
const footerCopy = draftOnly
  ? 'Draft preview · Changes last until reload'
  : 'Suggestions stay in review until you add them to the schedule.';
const emptyState = scope => ({ scope, busy: '', error: '', announcement: '', question: '', xlsxChoice: null, messages: [], lastFile: null, loaded: false, ready: false, topics: false });
let state = null;
let previous = null;

/* The chevron on suggestion rows, and the header's menu, close and send icons. */
const chevron = html`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="m9 6 6 6-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const menuIcon = html`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M4 8h16M4 16h10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
const closeIcon = html`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>`;
const upIcon = html`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M12 19V5m-6 6 6-6 6 6" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const editable = () => departmentsShown().flatMap(item => item.duties).filter(canEditDuty);
const editableIn = department => (department === 'All' ? DEPARTMENTS : DEPARTMENTS.filter(item => item.name === department))
  .flatMap(item => item.duties).filter(canEditDuty);
/* Every signed-in member can ask. Leaders also plan and import for the
   departments they manage; everyone else asks in their own view ('Mine'),
   which the server answers within what that member may see and do. */
export function planAssistantAvailable() {
  return session.status === 'verified' && !viewingAs();
}
const leading = () => managedDepartments().length > 0 && editable().length > 0;
const scopeLabel = department => department === 'All' ? 'All departments' : department === 'Mine' ? 'Your schedule' : department;

function descriptor() {
  const waiting = waitingScope();
  const current = currentScope();
  const allowed = managedDepartments();
  const month = ui.tab === 'schedule' && ui.schedule.month ? ui.schedule.month : current.month;
  const uid = session.user?.uid;
  if (!leading()) return { ...current, department: 'Mine', month: month || todayISO().slice(0, 7), uid };
  const filtered = shownDepartment();
  const department = allowed.includes(filtered) ? filtered
    : allowed.includes(current.department) ? current.department : (allowed[0] || '');
  return { ...(waiting || { ...current, department, month }), uid };
}
function active(snapshot) {
  if (!snapshot || state !== snapshot || !dialog()?.open || !planAssistantAvailable()) return false;
  const scope = descriptor();
  return scope.uid === snapshot.scope.uid && scope.month === snapshot.scope.month && scope.department === snapshot.scope.department;
}

export function syncPlanAssistant(inApp) {
  if (!inApp || !planAssistantAvailable() || previous?.scope.uid !== session.user?.uid) previous = null;
  if (dialog()?.open && (!inApp || !active(state))) close(false);
}

/* On a phone the keyboard shrinks the visible area but not the layout, and
   iOS pans what is visible to keep the text box in view. While the keyboard
   is up the sheet fills exactly the visible area (top and height from
   visualViewport), so the composer sits on the keyboard and nothing jumps.
   Anthony, 2026-12-19: "The screen gets all messed up when I try to message
   assistant". */
function fitToViewport() {
  const sheet = dialog();
  const view = window.visualViewport;
  if (!sheet?.open || !view) return;
  const keyboard = pageSize().height - view.height > 120 && matchMedia('(max-width: 640px)').matches;
  sheet.classList.toggle('assistant-keyboard', keyboard);
  if (keyboard) {
    sheet.style.setProperty('--assistant-top', Math.round(view.offsetTop + 6) + 'px');
    sheet.style.setProperty('--assistant-height', Math.round(Math.max(180, view.height - 12)) + 'px');
  }
  sheet.scrollTop = 0;
}
/* The page behind Little never scrolls while Little is open (iOS would
   otherwise scroll it to "show" the focused box, and a drag in the gaps
   would move it). The scroll position comes back when Little closes. */
let lockedAt = null;
function lockPage(on) {
  const body = document.body;
  if (on && lockedAt === null && phoneSheet()) {
    lockedAt = window.scrollY;
    Object.assign(body.style, { position: 'fixed', top: -lockedAt + 'px', left: '0', right: '0' });
  } else if (!on && lockedAt !== null) {
    Object.assign(body.style, { position: '', top: '', left: '', right: '' });
    window.scrollTo({ top: lockedAt, behavior: 'instant' });
    lockedAt = null;
  }
}
let refit = 0;
function refitSoon() {
  clearTimeout(refit);
  fitToViewport();
  refit = setTimeout(fitToViewport, 350);
}
function watchViewport(on) {
  const view = window.visualViewport;
  if (!view) return;
  view[on ? 'addEventListener' : 'removeEventListener']('resize', fitToViewport);
  view[on ? 'addEventListener' : 'removeEventListener']('scroll', fitToViewport);
  document[on ? 'addEventListener' : 'removeEventListener']('focusin', refitSoon);
  document[on ? 'addEventListener' : 'removeEventListener']('focusout', refitSoon);
}

/* A phone sheet puts Little away with a tap on the dimmed page above it or a
   drag of its header down past a third of the way (or a quick flick). */
const phoneSheet = () => matchMedia('(max-width: 640px)').matches;
const outside = (sheet, event) => {
  const box = sheet.getBoundingClientRect();
  return event.clientY < box.top || event.clientY > box.bottom || event.clientX < box.left || event.clientX > box.right;
};
let backdropDown = false, drag = null, swallowClick = false;
function bindDismissGestures(sheet) {
  sheet.onpointerdown = event => {
    swallowClick = false;
    backdropDown = event.target === sheet && outside(sheet, event);
    if (!phoneSheet() || sheet.classList.contains('assistant-keyboard') || !event.isPrimary) return;
    if (!event.target.closest('.assistant-header') || state?.topics) return;
    drag = { id: event.pointerId, y: event.clientY, t: performance.now(), dy: 0 };
  };
  sheet.onpointermove = event => {
    if (!drag || event.pointerId !== drag.id) return;
    drag.dy = Math.max(0, event.clientY - drag.y);
    if (drag.dy > 8) {
      sheet.classList.add('assistant-dragging');
      sheet.style.translate = '0 ' + drag.dy + 'px';
    }
  };
  const end = event => {
    if (!drag || event.pointerId !== drag.id) return;
    const { dy, t } = drag;
    drag = null;
    sheet.classList.remove('assistant-dragging');
    if (dy <= 8) { sheet.style.translate = ''; return; }
    swallowClick = true;
    const fast = dy / Math.max(1, performance.now() - t) > 0.6 && dy > 40;
    if (event.type === 'pointerup' && (fast || dy > sheet.getBoundingClientRect().height / 3)) {
      sheet.style.translate = '';
      close();
      return;
    }
    sheet.classList.add('assistant-settle');
    sheet.style.translate = '';
    setTimeout(() => sheet.classList.remove('assistant-settle'), 260);
  };
  sheet.onpointerup = end;
  sheet.onpointercancel = end;
}

function close(refocus = true) {
  const sheet = dialog();
  watchViewport(false);
  lockPage(false);
  sheet?.classList.remove('assistant-keyboard');
  previous = refocus && state ? { ...state, pending: '', busy: '', error: '' } : null;
  state = null;
  setLittle('idle');
  if (sheet?.open) sheet.close();
  if (sheet) {
    sheet.classList.remove('assistant-drop');
    for (const part of sheet.querySelectorAll('[data-assistant-content]')) part.replaceChildren();
  }
  if (refocus) document.querySelector('.feedback-button')?.focus({ preventScroll: true });
}

export function openPlanAssistant() {
  const sheet = dialog();
  if (!planAssistantAvailable() || !sheet || sheet.open) return;
  const scope = descriptor();
  const saved = previous?.scope;
  state = saved && scope.uid === saved.uid && scope.month === saved.month && scope.department === saved.department
    ? previous : emptyState(scope);
  previous = null;
  // What is waiting shows as Little's messages after what was said before this opening.
  state.noticedAt = Date.now();
  paint();
  if (!state.loaded) loadHistory(state);
  sheet.querySelector('[data-assistant-footer]').textContent = state.scope.department === 'Mine' && !draftOnly
    ? 'Little asks before it sends or saves anything.' : footerCopy;
  sheet.showModal();
  markAlertsSeen();
  watchViewport(true);
  lockPage(true);
  fitToViewport();
  sheet.onscroll = () => { if (sheet.scrollTop) sheet.scrollTop = 0; };
  bindAttachmentEvents(sheet, { ready, importFiles });
  bindDismissGestures(sheet);
  sheet.onclick = event => {
    if (swallowClick) { event.preventDefault(); event.stopPropagation(); swallowClick = false; return; }
    // A tap on the dimmed page around the sheet closes Little.
    if (backdropDown && event.target === sheet && outside(sheet, event)) { backdropDown = false; close(); return; }
    // Picking a topic or an earlier chat closes the topics sheet; the
    // action itself then runs as usual.
    if (state?.topics && event.target.closest('.assistant-topics [data-act]:not([data-act="assistant-topics"])')) setTopics(false);
    if (!event.target.closest('.assistant-attachments, .assistant-add')) setAttachments(false);
  };
  // No focusout handler here: pressing Camera, Photos or Files in Safari moves
  // focus to the sheet, and closing the menu for that lost the tap, so no
  // picker opened. (Chrome has no onfocusout property, so it never ran there.)
  sheet.onkeydown = event => {
    if (event.key === 'Escape' && state?.topics) {
      event.preventDefault();
      setTopics(false, true);
      return;
    }
    if (event.key === 'Escape' && !sheet.querySelector('.assistant-attachments').hidden) {
      event.preventDefault();
      setAttachments(false, true);
      return;
    }
    if (event.target.id === 'assistant-question' && event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      if (ready()) event.target.form.requestSubmit();
    }
  };
  if (matchMedia('(pointer: fine)').matches) sheet.querySelector('#assistant-question').focus({ preventScroll: true });
  sheet.oncancel = event => {
    // Leaving the camera or file picker sends a cancel up from its input; only
    // the sheet's own cancel closes Little.
    if (event.target !== sheet) return;
    event.preventDefault();
    close();
  };
}

/* The last three days of this member's conversation, kept on the server. */
async function loadHistory(snapshot) {
  snapshot.loaded = true;
  try {
    const result = await call('plannerAssistant', { kind: 'history' });
    if (active(snapshot) && Array.isArray(result.turns)) {
      const earlier = result.turns.map(turn => ({ question: turn.question || '', answer: turn.answer || '', at: turn.at, result: null }));
      const shownAt = new Set(snapshot.messages.map(message => message.at));
      snapshot.messages = earlier.filter(message => !shownAt.has(message.at)).concat(snapshot.messages);
    }
  } catch (_error) {
    // Older messages are a convenience; the assistant still works without them.
  }
  // Until the earlier chat arrives, the opening shows only what is waiting,
  // so it never shows a greeting and then jumps to the chat.
  snapshot.ready = true;
  if (active(snapshot)) paint();
}

function setAttachments(open, refocus = false) {
  const panel = dialog()?.querySelector('.assistant-attachments');
  if (!panel || panel.hidden === !open) return;
  panel.hidden = !open;
  const trigger = dialog().querySelector('.assistant-add');
  trigger.setAttribute('aria-expanded', String(open));
  if (open) panel.querySelector('input').focus({ preventScroll: true });
  else if (refocus) trigger.focus();
}

function askPanel() {
  const disabled = state.busy ? ' disabled' : '';
  return html`<div class="assistant-dock">
    <div class="assistant-composer">
      <button class="assistant-add" type="button" data-act="assistant-attachments" aria-label="Add attachment" aria-controls="assistant-attachments" aria-expanded="false"${disabled}${state.scope.department === 'Mine' ? ' hidden' : ''}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>
      ${attachmentPanel()}
      <form class="assistant-entry" data-act="assistant-ask" autocomplete="off">
        <textarea id="assistant-question" name="question" aria-label="Ask Little Assistant" data-input="assistant-edit" rows="1" maxlength="2000" placeholder="Ask Little Assistant" autocomplete="off" autocapitalize="sentences" enterkeyhint="send" inputmode="text"${disabled}>${state.question}</textarea>
        <button class="assistant-send" aria-label="Send message" type="submit"${state.busy || !state.question.trim() ? ' disabled' : ''}>${upIcon}</button>
      </form>
    </div>
  </div>`;
}

function inlineAnswer(text) {
  return text.split(/(\*\*[^*\n]+\*\*)/g).map(part =>
    part.startsWith('**') && part.endsWith('**') ? html`<strong>${part.slice(2, -2)}</strong>` : part);
}

function answerMarkup(answer) {
  const lines = String(answer || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const schedule = lines.map(line => /^[-•*]?\s*(\d{4}-\d{2}-\d{2})\s+(.+?)\s+[—–-]\s+(.+)$/.exec(line));
  if (schedule.length && schedule.every(Boolean)) {
    return html`<ul class="assistant-schedule">${schedule.map(([, date, service, duty]) => html`
      <li><time datetime="${date}">${shortDate(date)}</time><span><strong>${duty}</strong><small>${service}</small></span></li>`)}</ul>`;
  }
  const blocks = [];
  for (const line of lines) {
    const bullet = /^[-*•]\s+(.+)$/.exec(line);
    if (!bullet) blocks.push(line);
    else if (Array.isArray(blocks.at(-1))) blocks.at(-1).push(bullet[1]);
    else blocks.push([bullet[1]]);
  }
  return blocks.map(block => Array.isArray(block)
    ? html`<ul>${block.map(item => html`<li>${inlineAnswer(item)}</li>`)}</ul>`
    : html`<p>${inlineAnswer(block)}</p>`);
}

const presidesSoon = () => data.services.some(service => isUpcoming(service) && service.assignments?.Presider === session.member?.memberName);

function shortcuts() {
  const mine = state.scope.department === 'Mine';
  return html`<div class="assistant-starters" role="group" aria-label="Suggested questions">
        <button type="button" data-act="assistant-mine">When am I serving? ${chevron}</button>
        ${mine ? '' : html`<button type="button" data-act="assistant-starter" data-question="Who can replace me for my next duty?">Who can replace me? ${chevron}</button>
        <button type="button" data-act="assistant-starter" data-question="Who has served the least lately?">Who has served the least? ${chevron}</button>`}
        ${mine ? (presidesSoon() ? html`<button type="button" data-act="assistant-starter" data-question="Help me pick songs for my next Presider duty.">Help me pick songs ${chevron}</button>` : '')
          : html`<button type="button" data-act="assistant-gaps">Show gaps ${chevron}</button>
        ${proposalCount() ? html`<button type="button" data-act="assistant-existing">Review current draft ${chevron}</button>`
          : html`<button type="button" data-act="assistant-draft">Draft empty duties ${chevron}</button>`}`}
        ${feature('changeRequests') ? html`<button type="button" data-act="assistant-starter" data-question="I need a change to one of my duties.">Request a change ${chevron}</button>` : ''}
        ${draftOnly ? '' : html`<button type="button" data-act="assistant-starter" data-question="I want to report a problem or make a suggestion about the app.">Report a problem or suggestion ${chevron}</button>`}
        ${mine ? html`<button type="button" data-act="assistant-starter" data-question="What can you help me with?">What can you do? ${chevron}</button>` : ''}
      </div>`;
}

/* L2: what is waiting for this member (services/alerts.js), as Little's own
   messages: the sheep, then a bubble per item with its colour dot, its words
   and a button to where it is handled. They rise one after another. With
   several, the selected item's button fills left to right and then the next
   one is selected (ui/countdown.js); a tap or swipe there stops it. */
let littleAt = 0;
function noticed() {
  const alerts = littleAlerts();
  if (!alerts.length) return '';
  const plays = alerts.length > 1 && countdownOn('little-items');
  const on = littleAt % alerts.length;
  return html`<section class="assistant-noticed" aria-label="Little noticed">
      <ul class="little-items"${plays ? html` data-countdown="little-items"` : ''}>${alerts.map((alert, at) => html`<li class="little-note" data-alert="${alert.kind}" style="animation-delay:${at * 60}ms">
        <img class="little-avatar" src="${SHEEP}" alt="" width="28" height="28">
        <div class="little-bubble"><span class="sr-only">Little: </span>
          <span class="little-dot" aria-hidden="true"></span>
          <span class="little-text"><small>${alert.label}</small>${alert.text}</span>
          <button type="button" class="${at === on ? 'little-go is-on' : 'little-go'}" data-act="little-follow" data-target="${alert.target}" aria-label="${alert.action}: ${alert.text}">${at === on && plays ? countdownFill() : ''}${alert.action}</button>
          ${viewingAs() ? '' : html`<button type="button" class="little-clear" data-act="little-clear" data-key="${alertKey(alert)}" aria-label="Clear: ${alert.text}"><span aria-hidden="true">&times;</span></button>`}
        </div></li>`)}</ul>
      ${alerts.length > 1 && !viewingAs() ? html`<div class="little-clear-all"><button type="button" class="link" data-act="little-clear">Clear all</button></div>` : ''}</section>`;
}

/* The countdown moves the selection to the next item in place, so the chat
   around it is not drawn again. */
onCountdown('little-items', set => {
  const buttons = Array.from(set.querySelectorAll('.little-go'));
  if (buttons.length < 2) return;
  const was = Math.max(0, buttons.findIndex(button => button.classList.contains('is-on')));
  littleAt = (was + 1) % buttons.length;
  buttons[was].classList.remove('is-on');
  buttons[was].querySelector('.countdown-fill')?.remove();
  buttons[littleAt].classList.add('is-on');
  buttons[littleAt].insertAdjacentHTML('afterbegin', String(countdownFill()));
});

function conversation() {
  if (!state.messages.length && !state.busy) {
    // Round 7 (Anthony, 2026-12-12): the notifications first, and no
    // suggested questions here (Little's own suggestions come in its answers).
    const notes = noticed();
    if (!notes && !state.ready) return [];
    return [html`<section class="assistant-welcome">
      ${notes}
      ${notes ? '' : html`<p class="assistant-intro" aria-hidden="true">Hi, ${session.member?.memberName}. I’m Little.</p>
      <h3 class="assistant-hello" aria-label="Hi, ${session.member?.memberName}. I’m Little. What can I help with?">${'What can I help with?'.split(' ').map((word, at) => html`<span class="wf" aria-hidden="true" style="--d:${at * 30}ms">${word}</span> `)}</h3>`}
      </section>`];
  }
  const messages = state.messages.map((message, index) => html`<div class="assistant-message" data-turn="${index}">
      ${message.question ? html`<p class="assistant-question"><span class="sr-only">You: </span>${message.question}</p>` : ''}
      ${message.answer || message.result ? html`<div class="assistant-answer" tabindex="-1"><span class="sr-only">Little: </span>${answerMarkup(message.answer)}
        ${message.result ? results(message.result, index) : ''}
      </div>` : ''}
      ${message.at ? html`<time class="assistant-time" datetime="${new Date(message.at).toISOString()}">${when(message.at)}</time>` : ''}
    </div>`);
  const notes = noticed();
  if (notes) {
    const after = state.messages.findIndex(message => message.at > state.noticedAt);
    messages.splice(after === -1 ? messages.length : after, 0, notes);
  }
  if (state.busy && state.pending) messages.push(html`<div class="assistant-message"><p class="assistant-question">${state.pending}</p><span class="assistant-seen" aria-hidden="true">Seen</span></div>`);
  return messages;
}

/* "12:24 PM" today, "Tue 12:24 PM" this week, "Dec 2, 12:24 PM" before that. */
function when(at) {
  const date = new Date(at);
  const time = date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const days = (new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000;
  if (days < 1) return time;
  if (days < 7) return date.toLocaleDateString('en-US', { weekday: 'short' }) + ' ' + time;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ', ' + time;
}

/* Yes and No under an action that waits for the member. */
function confirmButtons(result, index) {
  if (result.settled) return '';
  return html`<div class="assistant-confirm" role="group" aria-label="Confirm this action">
    <button type="button" class="assistant-yes" data-act="assistant-confirm" data-choice="yes" data-index="${index}">Yes</button>
    <button type="button" class="assistant-no" data-act="assistant-confirm" data-choice="no" data-index="${index}">No</button>
  </div>`;
}
const waitsForMember = result => !!result && !result.settled &&
  (result.kind === 'confirm' || (result.kind === 'songs' && result.confirm && mayAddSongs(result)));

function draftAction(action, index, label, disabled = false) {
  return proposalCount()
    ? html`<button class="assistant-primary" type="button" data-act="assistant-existing">Open current draft ${arrow}</button>`
    : action === 'stage'
      ? html`<button class="assistant-primary" type="button" data-act="assistant-stage" data-index="${index}"${disabled ? ' disabled' : ''}>${label} ${arrow}</button>`
      : html`<button class="assistant-primary" type="button" data-act="assistant-review" data-index="${index}">${label} ${arrow}</button>`;
}

const importReason = code => ({
  'outside-month': 'Outside the selected month',
  'service-unmatched': 'Service could not be matched',
  'duty-unmatched': 'Duty could not be matched',
  'member-unmatched': 'Name did not match one roster member',
  'ambiguous-member': 'Name could match more than one roster member',
  'ambiguous-service': 'Date matches more than one service',
  'ambiguous-duty': 'Duty could match more than one role',
  'needs-review': 'Needs a leader review',
  'unknown-month': 'Could not read the service date',
  'date-unreadable': 'Could not read the service date',
  'past-service': 'Service has already passed',
  'song-permission': 'Only the Presider or a song editor can change this song',
  'song-already': 'This song is already there',
  'song-changed': 'Someone changed this song meanwhile',
  'not-in-scope': 'Duty is outside the selected department',
  'member-unreadable': 'Could not read the member name',
  'already-assigned': 'Already assigned to this person',
  'already-filled': 'This duty is already filled by someone else',
  'trade-departments': 'Trades places with another department. Change it by hand',
  'pending-save': 'Another change to this duty is still saving',
  'duplicate-conflict': 'More than one source row claims this duty',
  'target-unavailable': 'Member is unavailable at this time',
  'target-ineligible': 'Member is not eligible for this duty',
  'target-not-schedulable': 'Member is not set to be scheduled',
  'target-inactive': 'Member is inactive in this department',
  'already-serving': 'Member has a conflicting duty at this service',
  'no-profile': 'Member is not on this department roster',
  'invalid-target-profile': 'Member profile needs correction',
  'manual-assignment-only': 'This duty needs a leader to assign it manually',
  'no-unique-roster-match': 'Name needs a unique roster match',
  'additional source rows need review': 'Additional rows need review',
  permission: 'You cannot edit this duty',
  'no unique roster match': 'Name did not match one roster member',
  'already assigned or saving': 'This duty is already filled',
  'outside this plan': 'Outside the selected month or department',
  'manual assignment only': 'This duty needs a leader to assign it manually'
}[code] || reasonNote(code) || String(code || 'Needs a leader review'));
const songMatchLabel = status => ({ matched: 'Exact catalog match', mismatch: 'Possible catalog match', ambiguous: 'Multiple catalog matches', unresolved: 'No catalog match' }[status] || 'Needs review');

function importRowLabel(row) {
  const source = row.source || row;
  return {
    date: source.date || row.sourceDate || '',
    service: source.service || row.sourceService || '',
    duty: source.duty || row.sourceDuty || row.duty || 'Duty unclear',
    person: source.memberName || row.sourceName || row.memberName || 'Name unclear'
  };
}

function importDetails(result) {
  const rows = result.skippedDetails || [];
  if (!rows.length) return '';
  const limit = 120;
  return html`<details class="assistant-skipped">
    <summary>See ${rows.length} source row${rows.length === 1 ? '' : 's'} not added</summary>
    <ol class="assistant-rows">${rows.slice(0, limit).map(row => {
      const source = importRowLabel(row);
      return html`<li>
        <span><strong>${source.duty}</strong><small>${[source.date, source.service].filter(Boolean).join(' · ')}</small></span>
        <b>${source.person}</b>
        <small class="assistant-row-reason">${row.status === 'already-assigned' ? 'Already assigned to this person' : importReason(row.reason)}</small>
      </li>`;
    })}</ol>
    ${rows.length > limit ? html`<p class="assistant-skips">Showing first ${limit} rows.</p>` : ''}
  </details>`;
}

/* A file's rows: sure ones for empty duties, changes to filled duties, and
   Little's guesses. Changes and guesses go on only while they are ticked. */
const waitsForTick = row => !!(row.current || row.guess);
const changesIn = rows => rows.filter(row => row.current && !row.guess);
const guessesIn = rows => rows.filter(row => row.guess);
const tickedIn = (rows, result) => rows.filter(row => waitsForTick(row) && result.chosen?.includes(rowKey(row)));
const chosenOf = result => tickedIn(result.rows || [], result);
const nothingToReview = result => result.rows.every(waitsForTick) && !chosenOf(result).length;
function importHeading({ rows = [] }) {
  const changes = changesIn(rows).length, guesses = guessesIn(rows).length, empty = rows.length - changes - guesses;
  return [empty ? plural(empty, 'assignment ready', 'assignments ready') : '', changes ? plural(changes, 'change', 'changes') + ' to filled duties' : '',
    guesses ? plural(guesses, 'guess to check', 'guesses to check') : ''].filter(Boolean).join(', ') || 'No assignments ready';
}
const chooseAll = (rows, result, index, list) => rows.length > 1
  ? html`<button type="button" class="link" data-act="assistant-choose-all" data-index="${index}" data-list="${list}">${tickedIn(rows, result).length === rows.length ? 'Clear all' : 'Choose all'}</button>` : '';

/* Who else the leader can put in a guess's place: everyone who can take the
   duty then, with the file's other rows in place. */
function peopleFor(row, result) {
  const service = serviceById(row.serviceId);
  const held = { ...service?.assignments };
  result.rows.filter(other => other !== row && other.serviceId === row.serviceId && (!waitsForTick(other) || result.chosen?.includes(rowKey(other))))
    .forEach(other => { held[other.duty] = other.memberName; });
  return roster(departmentOf(row.duty).name).filter(profile => profile.memberUid === row.memberUid ||
    (!whyNot(profile, service, row.duty, held) && canonical(profile.memberName) !== canonical(row.current) && !isManualOnly(row.duty, profile.memberName)));
}
const peopleOptions = (row, result) => html`${peopleFor(row, result).map(profile =>
  html`<option value="${profile.memberUid}"${profile.memberUid === row.memberUid ? ' selected' : ''}>${profile.memberName}</option>`)}`;

const guessLabel = row => dutyName(row.duty) + ', ' + row.when + ', ' + row.memberName;

/* Little's best match for what the file wrote loosely, with its words. */
function guessList(guesses, result, index) {
  return html`<section class="assistant-changes assistant-guesses" aria-label="Little’s guesses">
    <div class="assistant-changes-head">${result.rows.length > guesses.length ? html`<h4>Little’s guesses</h4>` : ''}${chooseAll(guesses, result, index, 'guesses')}</div>
    <p class="assistant-skips">The file wrote these another way. Untick one to skip it, or pick another person.</p>
    <ol class="assistant-rows">${guesses.map(row => html`<li><label>
      <input type="checkbox" data-change="assistant-choose" data-index="${index}" data-row="${rowKey(row)}" aria-label="${guessLabel(row)}"${result.chosen?.includes(rowKey(row)) ? ' checked' : ''}>
      <span><strong>${dutyName(row.duty)}</strong><small>${row.when}</small></span></label>
      <div class="assistant-guess"><small>Guess. File says ${row.guess.said.map(text => '“' + text + '”').join(', ')}</small>
        ${row.current ? html`<small>Now ${row.current}</small>` : ''}
        ${row.guess.unsure ? html`<small class="assistant-row-reason">${row.guess.unsure === 'several' ? 'More than one person fits. Pick one.' : 'The name is only close. Check it.'}</small>` : ''}
        <select data-change="assistant-person" data-index="${index}" data-row="${rowKey(row)}" aria-label="${'Person for ' + dutyName(row.duty) + ', ' + row.when}">${peopleOptions(row, result)}</select></div>
    </li>`)}</ol>
  </section>`;
}

/* Duties someone already has: who has it now beside who the file says. None is
   changed unless the leader ticks it here and then saves the month plan. */
function changeList(changes, result, index) {
  const chosen = result.chosen || [];
  return html`<section class="assistant-changes" aria-label="Changes to filled duties">
    <div class="assistant-changes-head">${result.rows.length > changes.length ? html`<h4>Changes to filled duties</h4>` : ''}
      ${chooseAll(changes, result, index, 'changes')}</div>
    <p class="assistant-skips">Tick the ones to change. The rest stay as they are.</p>
    <ol class="assistant-rows">${changes.map(row => html`<li><label>
      <input type="checkbox" data-change="assistant-choose" data-index="${index}" data-row="${rowKey(row)}"${chosen.includes(rowKey(row)) ? ' checked' : ''}>
      <span><strong>${dutyName(row.duty)}</strong><small>${row.when}</small></span>
      <span class="assistant-swap"><span><small>Now</small>${row.current}</span><span><small>New</small><b>${row.memberName}</b></span></span>
    </label></li>`)}</ol>
  </section>`;
}

/* A choir song list: one song for each service. Services without a song are
   ticked; one that has a song shows both, and it and a service matched only by
   its date wait for the leader's tick.
   Save puts the ticked songs in, and Undo puts the earlier ones back. */
const pickedSongs = choir => choir.rows.filter(row => choir.chosen.includes(rowKey(row)));
const saveSongsLabel = choir => 'Save ' + plural(pickedSongs(choir).length, 'choir song');
function choirHeading({ rows, saved = [] }) {
  if (rows.length) return plural(rows.length, 'choir song') + ' to review';
  return saved.length ? plural(saved.length, 'choir song') + ' saved' : 'No choir songs to add';
}
function choirReview(choir, index) {
  const { rows, left, saved = [] } = choir;
  const filled = rows.some(row => row.current), unsure = rows.some(row => row.confirm);
  return html`${saved.length ? html`<div class="assistant-changes-head"><p class="assistant-skips">${plural(saved.length, 'choir song')} saved to the schedule.</p>
      <button type="button" class="link" data-act="assistant-songs-undo" data-index="${index}">Undo</button></div>` : ''}
    ${rows.length ? html`<section class="assistant-changes" aria-label="Choir songs to save">
      <div class="assistant-changes-head"><p class="assistant-skips">${filled ? 'Services that already have a song change only if you tick them.' : 'Ticked songs go into the schedule.'}${unsure ? ' Tick a song with another service time only if it belongs there.' : ''}</p>
        ${rows.length > 1 ? html`<button type="button" class="link" data-act="assistant-songs-all" data-index="${index}">${pickedSongs(choir).length === rows.length ? 'Clear all' : 'Choose all'}</button>` : ''}</div>
      <ol class="assistant-rows">${rows.map(row => html`<li><label>
        <input type="checkbox" data-change="assistant-choose" data-index="${index}" data-row="${rowKey(row)}"${choir.chosen.includes(rowKey(row)) ? ' checked' : ''}>
        <span>${row.current ? '' : html`<strong>${row.text}</strong>`}<small>${shortDate(row.date)} ${row.service}</small></span>
        ${row.current ? html`<span class="assistant-swap"><span><small>Now</small>${row.current}</span><span><small>New</small><b>${row.text}</b></span></span>` : ''}
        ${row.note ? html`<small class="assistant-song-note">${row.note}</small>` : ''}
      </label></li>`)}</ol>
    </section>
    <button class="assistant-primary" type="button" data-act="assistant-songs-save" data-index="${index}"${pickedSongs(choir).length ? '' : ' disabled'}>${saveSongsLabel(choir)}</button>` : ''}
    ${importDetails({ skippedDetails: left })}`;
}

function songGroups(items = []) {
  const groups = new Map();
  for (const item of items) {
    const key = [item.date, item.service].join('|');
    if (!groups.has(key)) groups.set(key, { date: item.date, service: item.service, items: [] });
    groups.get(key).items.push(item);
  }
  return Array.from(groups.values());
}

function results(result, index) {
  if (result.kind === 'import') {
    const { rows = [], skipped = 0, reasons = new Map() } = result;
    const empty = rows.filter(row => !waitsForTick(row)), changes = changesIn(rows), guesses = guessesIn(rows);
    // One song alone may also be for the Presider's list, so it keeps that check.
    const songs = result.choir && result.items.length > 1 ? [] : result.items || result.songs || [];
    const reasonPairs = reasons instanceof Map ? Array.from(reasons) : Array.isArray(reasons) ? reasons : [];
    const reasonSummary = reasonPairs.map(([why, count]) => importReason(why) + ' · ' + count).join('  ');
    return html`<section class="assistant-result" aria-label="Import review">
      <div><h3 class="assistant-matches" tabindex="-1">${result.choir && !rows.length ? choirHeading(result.choir) : result.documentType === 'songs' ? songs.length ? plural(songs.length, 'song row found', 'song rows found') : 'No song rows recognized' : result.documentType === 'unknown' ? 'Schedule rows could not be read' : importHeading(result)}</h3>
        <p class="assistant-import-scope">${monthName(result.month || state.scope.month)} · ${scopeLabel(state.scope.department)}</p></div>
      ${result.month ? html`<p class="assistant-skips">This schedule is for ${monthName(result.month)}, so Little matched it to that month.</p>` : ''}
      ${result.documentNote ? html`<p class="assistant-skips">${result.documentNote}</p>` : ''}
      ${result.choir ? choirReview(result.choir, index) : ''}
      ${songs.length ? html`<section class="assistant-song-review" aria-label="Songs found in the schedule">
        <h4>${plural(songs.length, 'song found', 'songs found')}</h4>
        <p class="assistant-skips">Read from the source schedule. Each review checks titles against the song catalog.</p>
        ${songGroups(songs).map((group, groupIndex) => {
          const review = result.songReviews?.[groupIndex];
          return html`<div class="assistant-song-group">
          <strong>${[group.date, group.service].filter(Boolean).join(' · ')}</strong>
          <ol class="assistant-rows">${(review?.rows || group.items).slice(0, 20).map(song => html`<li>
            <span><strong>${review ? song.sourceTitle || 'Title not recognized' : song.songTitle || 'Title not recognized'}</strong>
              <small>${review && song.sourceNumber ? 'Source no. ' + song.sourceNumber : ''}</small></span>
            <b>${review ? songMatchLabel(song.status) : song.songNumber ? 'No. ' + song.songNumber : ''}</b>
            ${review && song.reason ? html`<small class="assistant-row-reason">${song.reason}</small>` : ''}
            ${review && song.songTitle ? html`<small class="assistant-catalog-match">Catalog ${song.songNumber} · ${song.songTitle}</small>` : ''}
          </li>`)}</ol>
          ${!review ? html`<button class="assistant-primary" type="button" data-act="assistant-song-review" data-index="${index}" data-group="${groupIndex}">Check against song catalog</button>` : ''}
        </div>`;
        })}</section>` : ''}
      ${result.documentType === 'songs' && !songs.length && !result.choir ? html`<p class="assistant-skips">This looks like a song schedule. The image did not yield song rows that can be reviewed yet.</p>` : ''}
      ${result.notice ? html`<p class="assistant-skips">${result.notice}</p>` : ''}
      ${skipped ? html`<p class="assistant-skips">${plural(skipped, 'source row not added', 'source rows not added')}${reasonSummary ? ' · ' + reasonSummary : ''}</p>` : ''}
      ${empty.length ? html`<ol class="assistant-rows" aria-label="Assignments ready for review">${empty.map(row => {
        const source = importRowLabel(row);
        return html`<li><span><strong>${dutyName(row.duty)}</strong><small>${row.when || [source.date, source.service].filter(Boolean).join(' · ')}</small></span><b>${row.memberName}</b></li>`;
      })}</ol>` : ''}
      ${changes.length ? changeList(changes, result, index) : ''}
      ${guesses.length ? guessList(guesses, result, index) : ''}
      ${importDetails(result)}
      ${rows.length ? draftAction('stage', index, 'Review in month plan', nothingToReview(result)) : ''}
    </section>`;
  }
  if (result.kind === 'songs') return suggestedSongs(result, index);
  if (result.kind === 'confirm') return confirmButtons(result, index);
  if (result.kind === 'assign') {
    return proposalCount() ? draftAction('stage', index, '')
      : html`<button class="assistant-primary" type="button" data-act="assistant-give" data-index="${index}">Review in month plan ${arrow}</button>`;
  }
  if (result.slots?.length) return html`${result.slots.map((slot, at) => replacementList(slot, index, at))}`;
  if (result.kind !== 'draft') return '';
  const when = [result.date ? shortDate(result.date) : '', result.service].filter(Boolean).join(' ') || 'this month';
  const filter = result.duty ? dutyName(result.duty) + ' · ' : '';
  return draftAction('review', index, 'Review draft · ' + filter + when);
}

/* Who can take a duty, best first, for its leader: Choose opens the name in
   the month plan, where Save is still theirs. */
function replacementList(slot, index, at) {
  return html`<section class="assistant-result assistant-people" aria-label="Who can take ${dutyName(slot.duty)}">
    <h4>${dutyName(slot.duty)} <small>${shortDate(slot.date)} ${slot.service}</small></h4>
    <ul class="assistant-rows">${slot.people.map((person, who) => html`<li><span><strong>${person.memberName}</strong>
        <small>${plural(person.busy, 'duty', 'duties')} lately and coming up${person.sameDay ? ' · serves that day' : ''}</small></span>
      <button class="assistant-choose" type="button" data-act="assistant-give" data-index="${index}" data-slot="${at}" data-who="${who}" aria-label="Choose ${person.memberName} for ${dutyName(slot.duty)}">Choose</button></li>`)}</ul>
  </section>`;
}

const songLength = seconds => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
const suggestionService = result => result.serviceId ? serviceById(result.serviceId) : null;
const mayAddSongs = result => {
  const service = suggestionService(result);
  return !!service && isUpcoming(service) && canEditSongsFor(service);
};

function suggestedSongs(result, index) {
  const songs = result.songs || [];
  const total = songs.reduce((sum, song) => sum + (Number(song.durationSec) || 0), 0);
  return html`<section class="assistant-result" aria-label="Suggested songs">
    <ol class="assistant-rows">${songs.map(song => html`<li><span><strong>${song.number} ${song.title}</strong><small>${song.category}</small></span>
      <b>${song.durationSec ? songLength(song.durationSec) : ''}</b></li>`)}</ol>
    ${total ? html`<p class="assistant-skips">${plural(songs.length, 'song')} · about ${songLength(total)} in all</p>` : ''}
    ${result.confirm && mayAddSongs(result) ? confirmButtons(result, index) : ''}
  </section>`;
}

// Keep existing bubbles mounted so an open source row or a reader’s place
// survives progress updates and later replies.
const bubbleMarkup = new WeakMap();
function updateConversation(thread) {
  const messages = conversation();
  messages.forEach((message, index) => {
    const markup = String(message);
    const existing = thread.children[index];
    if (existing && bubbleMarkup.get(existing) === markup) return;
    if (existing) existing.outerHTML = markup;
    else thread.insertAdjacentHTML('beforeend', markup);
    const bubble = thread.children[index];
    bubbleMarkup.set(bubble, markup);
    // A reply that just arrived appears word by word; history never does.
    const said = bubble.dataset.turn === undefined ? null : state.messages[Number(bubble.dataset.turn)];
    if (said && fresh.has(said) && said.answer) {
      fresh.delete(said);
      revealWords(bubble.querySelector('.assistant-answer'), { skip: '.assistant-result' });
    }
  });
  while (thread.children.length > messages.length) thread.lastElementChild.remove();
}

/* A tick changes its own reply in place: the reader's spot and the focus stay. */
function showChosen(index) {
  const bubble = dialog()?.querySelector('.assistant-message[data-turn="' + index + '"]');
  const result = state.messages[index]?.result;
  if (!bubble || !result) return;
  const picked = chosenOf(result).map(rowKey);
  const chosen = picked.concat(result.choir?.chosen || []);
  bubble.querySelectorAll('[data-change="assistant-choose"]').forEach(box => { box.checked = chosen.includes(box.dataset.row); });
  bubble.querySelectorAll('[data-act="assistant-choose-all"]').forEach(all => {
    const list = all.dataset.list === 'guesses' ? guessesIn(result.rows) : changesIn(result.rows);
    all.textContent = tickedIn(list, result).length === list.length ? 'Clear all' : 'Choose all';
  });
  bubble.querySelectorAll('[data-change="assistant-person"]').forEach(select => {
    const row = result.rows.find(item => rowKey(item) === select.dataset.row);
    select.closest('li').querySelector('input')?.setAttribute('aria-label', row ? guessLabel(row) : '');
    if (row) { select.innerHTML = String(peopleOptions(row, result)); select.value = row.memberUid; }
  });
  const stage = bubble.querySelector('[data-act="assistant-stage"]');
  if (stage) stage.disabled = nothingToReview(result);
  const save = bubble.querySelector('[data-act="assistant-songs-save"]');
  const allSongs = bubble.querySelector('[data-act="assistant-songs-all"]');
  if (allSongs) allSongs.textContent = pickedSongs(result.choir).length === result.choir.rows.length ? 'Clear all' : 'Choose all';
  if (save) { save.disabled = !pickedSongs(result.choir).length; save.textContent = saveSongsLabel(result.choir); }
  bubbleMarkup.set(bubble, String(conversation().find(markup => String(markup).includes('data-turn="' + index + '"'))));
}

/* The topics sheet (Dot style): the starters as topics, and this member's
   earlier chats from the last three days. Older chats stay on the server,
   where a question that refers back searches them. */
function topicsSlot(sheet) {
  let slot = sheet.querySelector('.assistant-topics-slot');
  if (!slot) {
    slot = document.createElement('div');
    slot.className = 'assistant-topics-slot';
    slot.dataset.assistantContent = '';
    sheet.querySelector('.assistant-header').after(slot);
  }
  return slot;
}
function topicsPanel() {
  const earlier = state.messages.map((message, index) => ({ ...message, index })).filter(message => message.question && message.at).reverse().slice(0, 20);
  return html`<section class="assistant-topics" id="assistant-topics" aria-label="Topics and earlier chats"${state.topics ? '' : ' hidden'}>
    <div class="assistant-topics-head">
      <button class="assistant-round" type="button" data-act="assistant-topics" aria-label="Close topics">${closeIcon}</button>
      <div class="assistant-topics-who"><img src="${SHEEP}" alt="" width="60" height="60"><strong>Little Assistant</strong>
        <small>${monthName(state.scope.month)} · ${scopeLabel(state.scope.department)}</small></div>
      <span class="assistant-topics-gap"></span>
    </div>
    <div class="assistant-topics-body">
      <h3 class="assistant-topics-label">Topics</h3>
      ${shortcuts()}
      <h3 class="assistant-topics-label">Earlier chats</h3>
      ${earlier.length ? html`<ul class="assistant-chats">${earlier.map(message => html`<li><button type="button" data-act="assistant-jump" data-index="${message.index}">
          <span>${message.question}</span><time datetime="${new Date(message.at).toISOString()}">${when(message.at)}</time></button></li>`)}</ul>`
        : html`<p class="assistant-topics-note">No chats in the last three days.</p>`}
      <p class="assistant-topics-note">Ask about an older chat, such as “what did we talk about last month?”, and Little looks back for it.</p>
    </div>
  </section>`;
}
function setTopics(open, refocus = false) {
  if (!state || state.topics === open) return;
  state.topics = open;
  const sheet = dialog();
  const panel = sheet?.querySelector('.assistant-topics');
  if (!panel) return;
  panel.hidden = !open;
  sheet.querySelector('.assistant-menu')?.setAttribute('aria-expanded', String(open));
  if (open) panel.querySelector('button')?.focus({ preventScroll: true });
  else if (refocus) sheet.querySelector('.assistant-menu')?.focus({ preventScroll: true });
}

/* Put markup into one part of the chat, only when it changed, so a paint
   that changes nothing there keeps the control in use. A control that had
   focus (the question box, a header button) gets it back, caret included.
   Closing the chat empties the parts, so an empty part is always filled. */
const slotMarkup = new WeakMap();
function fillSlot(el, markup) {
  if (!el || (slotMarkup.get(el) === markup && (el.firstChild || !markup))) return;
  const active = el.contains(document.activeElement) ? document.activeElement : null;
  const key = active && (active.id ? '#' + CSS.escape(active.id) : active.dataset.act ? '[data-act=' + CSS.escape(active.dataset.act) + ']' : '');
  const caret = active && typeof active.selectionStart === 'number' ? [active.selectionStart, active.selectionEnd] : null;
  el.innerHTML = markup;
  slotMarkup.set(el, markup);
  const twin = key && el.querySelector(key);
  if (!twin || twin.disabled) return;
  twin.focus({ preventScroll: true });
  if (caret) twin.setSelectionRange(...caret);
}

function paint() {
  const sheet = dialog();
  if (!sheet || !state) return;
  const scope = state.scope;
  const liveStatus = document.getElementById('assistant-live-status');
  if (liveStatus) {
    const announcement = state.error || state.busy || state.announcement || '';
    if (liveStatus.textContent !== announcement) liveStatus.textContent = announcement;
    if (!state.busy) state.announcement = '';
  }
  fillSlot(sheet.querySelector('.assistant-header'), String(html`
      <button class="assistant-round assistant-menu" type="button" data-act="assistant-topics" aria-label="Topics and earlier chats" aria-controls="assistant-topics" aria-expanded="${!!state.topics}">${menuIcon}</button>
      <div class="assistant-identity">
        <span class="assistant-sheep little-live" data-act="assistant-topics"><img class="little-sheep-img" src="${SHEEP}" alt="" width="58" height="58"></span>
        <div class="assistant-name"><h2 id="schedule-assistant-title">Little Assistant</h2>
          <p class="assistant-tagline">${TAGLINE}</p>
          <p class="assistant-status" aria-hidden="true">${state.busy ? 'Little is on it!' : ''}</p></div>
        <p class="assistant-scope">${monthName(scope.month)} <span aria-hidden="true">·</span> ${scopeLabel(scope.department)}</p></div>
      <button class="assistant-round assistant-dismiss" aria-label="Close assistant" type="button" data-act="assistant-close">${closeIcon}</button>
    `));
  fillSlot(topicsSlot(sheet), String(topicsPanel()));
  sheet.querySelector('.assistant-header').toggleAttribute('data-busy', !!state.busy);
  // Little thinks while an answer is on its way (ui/little.js).
  setLittle(state.busy ? 'thinking' : document.activeElement?.closest?.('.assistant-composer-slot') ? 'listening' : 'idle');
  updateConversation(sheet.querySelector('.assistant-thread'));
  fillSlot(sheet.querySelector('.assistant-import-tools'), String(xlsxPicker(state.xlsxChoice)));
  fillSlot(sheet.querySelector('.assistant-feedback'), String(state.busy ? html`<p class="assistant-progress assistant-typing"><img src="${SHEEP}" alt="" width="22" height="22"><i></i><i></i><i></i><span class="sr-only">${state.busy}</span></p>` :
        state.error ? html`<p class="assistant-error" tabindex="-1">${state.error}
        ${state.error === draftWarning && proposalCount() ? html`<button class="assistant-primary" data-act="assistant-existing">Open current draft ${arrow}</button>` : ''}</p>` : ''));
  fillSlot(sheet.querySelector('.assistant-composer-slot'), String(askPanel()));
  if (state.error) sheet.querySelector('.assistant-error')?.focus({ preventScroll: true });
  const chat = sheet.querySelector('.assistant-chat');
  if (chat) {
    // Scroll only the conversation: scrollIntoView would also scroll the
    // sheet itself and push its header out of view.
    const answer = chat.querySelector('.assistant-message:last-child .assistant-answer');
    if (chat.querySelector('.assistant-welcome .assistant-noticed')) chat.scrollTop = 0;
    else if (answer && !state.busy && !state.error) {
      chat.scrollTop += answer.getBoundingClientRect().top - chat.getBoundingClientRect().top - 12;
    } else chat.scrollTop = chat.scrollHeight;
  }
  sheet.scrollTop = 0;
}

const ready = () => active(state) && !state.busy;
const canStage = () => !proposalCount() && !ui.plan.filling && !ui.plan.busy;
const draftWarning = 'A month-plan draft is already open.';
/* Whether a new draft must wait; if so, says why in the sheet. */
function stageBlocked() {
  if (canStage()) return false;
  state.error = proposalCount() ? draftWarning : 'The month plan is busy. Try again in a moment.';
  paint();
  return true;
}
function explain(error) {
  if (error instanceof SpreadsheetImportError) return error.message;
  const reason = error?.details?.reason || '';
  if (reason === 'assistant-unavailable') {
    return 'AI is temporarily unavailable. You can still check gaps, draft empty duties, or import a sheet range.';
  }
  if (reason === 'assistant-limit' || reason === 'assistant-note' || reason === 'assistant-key-missing' || reason.startsWith('assistant-openai-')) return error.message;
  if (!error?.code) return 'Could not read that file. Try a CSV or a supported Excel workbook.';
  return problem(error, 'The assistant did not finish. Try again.');
}

/* Replies given while the sheet is open; only these reveal word by word. */
const fresh = new WeakSet();
function finish(question, answer, result = null, at = Date.now()) {
  const message = { question, answer, result, at };
  fresh.add(message);
  state.messages.push(message);
}

/* An outcome line from the assistant, also kept in the server's copy. */
function note(text) {
  finish('', text, null);
  call('plannerAssistant', { kind: 'note', text }).catch(() => {});
}

/* What Yes does for each kind of action. Each checks again here, since the
   schedule may have changed since the assistant answered. */
async function perform(result) {
  if (result.kind === 'songs') {
    if (!mayAddSongs(result) || !mayLeave('songs')) return { text: 'The songs were not added. You can add them in the Presider tab.' };
    return { text: 'Adding ' + plural(result.songs.length, 'song') + ' to the ' + shortDate(result.date) + ' ' + result.service +
      ' song list. Review them, then press Confirm songs.', then: () => {
      close(false);
      goTo('songs', { asked: true, service: result.serviceId, songs: result.songs.map(song => song.id) });
    } };
  }
  const action = result.action || {};
  if (action.type === 'changeRequest') {
    const service = data.services.find(item => serviceId(item) === action.serviceId);
    const label = dutyName(action.duty) + ', ' + (service ? shortDate(service.date) + ' ' + service.service : 'that service');
    if (!feature('changeRequests')) return { text: 'Change requests are turned off right now, so nothing was sent. Please speak with your leader.' };
    if (!service || !isUpcoming(service) || canonical(service.assignments?.[action.duty]) !== canonical(ui.me)) {
      return { text: 'You are no longer on ' + label + ', so no request was sent.' };
    }
    if (openRequestFor(data.requests, data.services, action.serviceId, action.duty, ui.me)) return { text: 'You already have a request waiting for ' + label + '.' };
    if (draftOnly) return { text: 'This is a draft preview, so the request was not sent.' };
    return await sendRequest(service, action.duty, action.note)
      ? { text: 'Sent. Your leader will see your request for ' + label + '. You can follow it in My Duty.' }
      : { text: 'The request for ' + label + ' was not sent. Check your connection and tap Yes again.', retry: true };
  }
  if (action.type === 'withdrawRequest') {
    const request = data.requests.find(item => item.id === action.requestId);
    const label = dutyName(action.duty) + ', ' + shortDate(action.date) + ' ' + action.service;
    if (!request || shownStatus(request, data.services, canonical) !== 'pending') return { text: 'Your request for ' + label + ' is not waiting any more, so there was nothing to take back.' };
    if (draftOnly) return { text: 'This is a draft preview, so nothing was changed.' };
    return await withdrawRequest(request) ? { text: 'Taken back. You stay on ' + label + '.' }
      : { text: 'Your request was not taken back. Check your connection and tap Yes again.', retry: true };
  }
  if (action.type === 'availability') {
    if (draftOnly) return { text: 'This is a draft preview, so nothing was changed.' };
    return saveOwnDays(action.dates, action.time, action.status);
  }
  if (action.type === 'feedback') {
    if (draftOnly) return { text: 'This is a draft preview, so nothing was sent.' };
    try {
      await sendFeedback(action.feedbackKind, action.text);
      return { text: 'Sent to the app administrators. Thank you. You will get a notification when it is marked done, if your alerts are on.' };
    } catch (error) {
      return { text: (error?.code ? 'That did not send.' : error.message) + ' Tap Yes to try again.', retry: true };
    }
  }
  return { text: 'I could not do that.' };
}

/* The choir songs of a file against the schedule now. What was saved from it
   stays listed for Undo, and the leader's own ticks stay as they were. */
async function withChoir(result) {
  if (!isChoirList(result.items)) return result;
  const { rows, left } = await choirRows(result.items);
  const before = result.choir;
  const keep = row => before?.rows.some(old => rowKey(old) === rowKey(row) && old.current === row.current);
  const chosen = rows.filter(row => (keep(row) ? before.chosen.includes(rowKey(row)) : !row.current && !row.confirm)).map(rowKey);
  // A save whose answer was lost counts once the schedule shows its song.
  const landed = (before?.unsure || []).filter(row => serviceById(row.serviceId)?.choirSong === row.text);
  const other = list => (list || []).filter(row => !landed.some(item => rowKey(item) === rowKey(row)));
  const saved = other(before?.saved).concat(landed), unsure = other(before?.unsure);
  return { ...result, choir: { rows, saved, unsure, chosen, left: left.filter(item => item.reason !== 'song-already' || !saved.some(row => row.text === item.memberName && row.date === item.date)) } };
}

/* The last file reviewed in this chat, for a follow-up such as "add it to the
   schedule". The server is told what kind it is and how many rows, no more. */
const lastReview = () => state.messages.findLast(message => message.result?.kind === 'import');
function attachedFile() {
  const result = lastReview()?.result;
  if (!result) return null;
  const { choir, rows = [], items = [] } = result;
  return {
    holds: choir ? 'choir songs' : items.length && !rows.length ? 'songs' : 'duties', month: result.month || state.scope.month,
    ready: choir ? choir.rows.filter(row => !row.current && !row.confirm).length : rows.filter(row => !row.current).length || (rows.length ? 0 : items.length),
    changes: (choir ? choir.rows : rows).filter(row => row.current || row.confirm).length,
    notAdded: choir ? choir.left.length : result.skipped || 0, saved: choir?.saved.length || 0
  };
}

/* A follow-up about that file: its review moves below the answer, checked
   against the schedule again. Words that limit it read the file once more. */
async function useFile(snapshot, question, result) {
  const message = lastReview();
  const again = snapshot.lastFile;
  if (result.only && again) {
    finish(question, result.answer, null, result.at);
    return () => request(again.kind, async () => again.input, 'Reading the file again…', again.source, result.only);
  }
  const review = await withChoir(message.result.rows.length ? checkedImports({ ...message.result, rows: message.result.rows }, message.result.reasons) : message.result);
  if (!active(snapshot)) return null;
  message.result = null;
  message.answer = 'The review of this file is further down.';
  finish(question, result.answer, review, result.at);
  return null;
}

/* Save the ticked choir songs, or put the earlier ones back (`undo`), one
   service at a time. A song someone else changed meanwhile stays. */
async function changeSongs(result, rows, undo) {
  if (!rows.length) return;
  const snapshot = state, choir = result.choir;
  if (draftOnly) {
    snapshot.error = 'This is a draft preview, so the songs were not saved.';
    paint();
    return;
  }
  snapshot.busy = undo ? 'Putting the songs back…' : 'Saving the songs…';
  snapshot.error = '';
  paint();
  let done = 0, changed = 0, failure = '', lost = null;
  for (const row of [...rows]) {
    const service = serviceById(row.serviceId);
    if (!active(snapshot)) break;
    if (!service || !isUpcoming(service) || !canEditSongsFor(service)) { changed++; continue; }
    try {
      const outcome = undo ? await saveChoirSong(row.serviceId, row.current, row.text) : await saveChoirSong(row.serviceId, row.text, row.current);
      if (outcome === 'saved') done++; else changed++;
      if (undo) choir.saved = choir.saved.filter(item => item !== row);
      else if (outcome === 'saved') choir.saved = choir.saved.filter(item => rowKey(item) !== rowKey(row))
        .concat(row);
      if (!undo) choir.unsure = (choir.unsure || []).filter(item => rowKey(item) !== rowKey(row));
    } catch (error) {
      failure = /permission-denied/.test(error?.code) ? 'Your account may not change these songs, or changes are paused right now.' : problem(error);
      if (!undo) choir.unsure = (choir.unsure || []).filter(item => rowKey(item) !== rowKey(row)).concat(lost = row);
      break;
    }
  }
  Object.assign(result, await withChoir(result));
  if (lost && result.choir.saved.includes(lost)) { done++; if (rows.at(-1) === lost) failure = ''; }
  const text = [done ? plural(done, 'choir song') + (undo ? ' put back as before.' : ' saved to the schedule.') : 'No choir song was changed.',
    changed ? plural(changed, 'song') + ' left alone, because the service changed meanwhile.' : ''].filter(Boolean).join(' ');
  if (done) call('plannerAssistant', { kind: 'note', text }).catch(() => {});
  if (!active(snapshot)) return;
  snapshot.busy = '';
  snapshot.error = failure ? (done ? text + ' ' : '') + failure : '';
  snapshot.announcement = text;
  if (undo || changed) notice(text, !!changed && !done);
  paint();
}

async function request(kind, payload, pending, source = '', only = '') {
  const snapshot = state;
  // A topic picked from the menu closes it, so the answer is in view.
  setTopics(false);
  snapshot.error = '';
  // A file goes with what the leader typed, so both show as their message.
  const file = source;
  let next = null;
  if (source && !only && withoutLink(snapshot.question)) source = withoutLink(snapshot.question) + ' · ' + source;
  snapshot.pending = source || snapshot.question;
  snapshot.busy = pending;
  paint();
  try {
    const { month, department } = snapshot.scope;
    const input = await payload();
    if (!active(snapshot)) return;
    const note = kind === 'question' ? '' : only || withoutLink(snapshot.question);
    const result = await call('plannerAssistant', { kind, month, department, ...input, ...(kind === 'question' ? {} : { changes: true, ...(note ? { note } : {}) }) });
    if (!active(snapshot)) return;
    if (kind === 'question') {
      if (result.kind === 'useFile' && lastReview()) next = await useFile(snapshot, snapshot.question, result);
      else finish(snapshot.question, result.answer, result, result.at);
      if (!active(snapshot)) return;
      talkFor(result.answer);
      snapshot.announcement = 'Little replied.';
      snapshot.question = '';
    } else {
      const rosterDepartments = Array.from(new Set((result.rows || []).map(row => departmentOf(row.duty)?.name)
        .concat(guessDepartments(result.skippedDetails || [], editableIn(snapshot.scope.department)))
        .filter(name => name && (snapshot.scope.department === 'All' || snapshot.scope.department === name))));
      if (rosterDepartments.length) {
        snapshot.busy = 'Checking the department rosters…';
        paint();
        await refreshRosters(rosterDepartments);
      }
      if (active(snapshot)) {
        const reviewed = await withChoir(checkedImports(result, null, { guess: true }));
        if (!active(snapshot)) return;
        snapshot.lastFile = { kind, input, source: file };
        finish(source, '', reviewed);
        snapshot.announcement = reviewed.choir ? choirHeading(reviewed.choir) : reviewed.items?.length
          ? plural(reviewed.items.length, 'song row found', 'song rows found')
          : [importHeading(reviewed), reviewed.skipped ? plural(reviewed.skipped, 'source row not added', 'source rows not added') : ''].filter(Boolean).join('. ');
        if (result.documentType === 'songs' && !reviewed.items?.length) snapshot.announcement = 'No song rows were recognized.';
        snapshot.question = '';
      }
    }
  } catch (error) {
    if (active(snapshot)) snapshot.error = explain(error);
  } finally {
    if (active(snapshot)) {
      snapshot.busy = '';
      paint();
      const feedback = dialog().querySelector('.assistant-feedback');
      if (kind !== 'question' && !snapshot.error) {
        dialog().querySelector('.assistant-message:last-child .assistant-matches')?.focus({ preventScroll: true });
      } else if (kind === 'question' && !snapshot.error) {
        dialog().querySelector('.assistant-message:last-child .assistant-answer')?.focus({ preventScroll: true });
      }
      else if (feedback?.textContent.trim()) {
        const chat = dialog().querySelector('.assistant-chat');
        if (chat) chat.scrollTop = chat.scrollHeight;
      }
      if (next) await next();
    }
  }
}

function localGaps() {
  const scope = state.scope;
  const duties = editableIn(scope.department);
  const typical = fillDuties(data.services, todayISO());
  const upcoming = data.services.filter(service => service.date.startsWith(scope.month) && isUpcoming(service)).sort(byStart);
  const gaps = upcoming.map(service => ({
    service, duties: typical(service).filter(duty => duties.includes(duty) && !service.assignments?.[duty])
  })).filter(entry => entry.duties.length);
  const count = gaps.reduce((sum, entry) => sum + entry.duties.length, 0);
  if (!upcoming.length) return { answer: 'There are no upcoming services this month.' };
  if (!count) return { answer: 'The usual duties are filled for all ' + plural(upcoming.length, 'upcoming service') + '.' };
  const examples = gaps.slice(0, 3).map(({ service, duties }) =>
    '• ' + shortDate(service.date) + ' ' + service.service + ' · ' + duties.slice(0, 2).map(dutyName).join(', ') +
      (duties.length > 2 ? ' +' + (duties.length - 2) : '')).join('\n');
  return { answer: plural(count, 'open duty', 'open duties') + ' across ' + plural(gaps.length, 'service') + '.\n' + examples, result: { kind: 'draft' } };
}

const rowKey = row => row.serviceId + '|' + row.duty;

/* Each department is saved on its own, so people can trade duties inside one
   department but not between two. These rows wait on such a trade: they are
   still blocked once every row that can go first is in place and the other
   waiting duties of their own department are open. */
function acrossDepartments(rows) {
  const held = new Map(rows.map(row => [row.serviceId, { ...serviceById(row.serviceId).assignments }]));
  let waiting = rows;
  for (let left = -1; left !== waiting.length;) {
    left = waiting.length;
    waiting = waiting.filter(row => {
      const duties = held.get(row.serviceId);
      if (!canAlsoServe(duties, row.memberName, row.duty)) return true;
      duties[row.duty] = row.memberName;
      return false;
    });
  }
  return waiting.filter(row => {
    const duties = { ...held.get(row.serviceId) };
    waiting.filter(other => other.serviceId === row.serviceId && departmentOf(other.duty) === departmentOf(row.duty)).forEach(other => { delete duties[other.duty]; });
    return !canAlsoServe(duties, row.memberName, row.duty);
  });
}

/* One row against the schedule and roster now, apart from double duties: why it
   cannot be used (`issue`), or its service, who holds the duty and the member. */
function checkRow({ serviceId, duty, memberName }, month, byHand = false) {
  const service = serviceById(serviceId);
  const department = departmentOf(duty)?.name;
  if (!service) return { issue: 'service-unmatched', status: 'needs-review' };
  if (!isUpcoming(service)) return { issue: 'not-upcoming' };
  if (!service.date.startsWith(month)) return { issue: 'outside-month' };
  if (!department || (state.scope.department !== 'All' && state.scope.department !== department)) return { issue: 'not-in-scope' };
  if (!canEditDuty(duty)) return { issue: 'permission' };
  if (!atService(service, duty)) return { issue: 'duty-unmatched', status: 'needs-review' };
  if (savingName(service, duty) !== null) return { issue: 'pending-save', status: 'pending' };
  const current = service.assignments?.[duty] || '';
  if (current && canonical(current) === canonical(memberName)) return { issue: 'already-assigned', status: 'already-assigned' };
  const members = roster(department).filter(profile => canonical(profile.memberName) === canonical(memberName));
  const profile = members.length === 1 ? members[0] : null;
  const reason = whyNot(profile, service, duty);
  if (reason || (!byHand && isManualOnly(duty, profile?.memberName))) return { issue: !profile ? 'member-unmatched' : reason || 'manual-assignment-only', status: 'needs-review' };
  return { service, current, profile };
}

/* The rows of a file the schedule can take now. An empty duty is ready; a duty
   someone holds is a change, with `current`, and waits for the leader's tick.
   Double duties are judged with every row in place, so two people can trade.
   With `guess`, on the file's first review only, what it wrote loosely gets
   Little's best match; such a row also waits for its tick, already given when
   the duty is empty and one person fits. */
function checkedImports(result, previousReasons, { guess = false } = {}) {
  const skippedDetails = [...(result.skippedDetails || [])];
  const listedSkipped = skippedDetails.length;
  const month = result.month || state.scope.month;
  let localSkipped = 0;
  const initialReasons = new Map(previousReasons || result.reasons || []);
  const initialReasonCount = Array.from(initialReasons.values()).reduce((sum, count) => sum + (Number(count) || 0), 0);
  const reasons = new Map(initialReasons);
  const skip = reason => reasons.set(reason, (reasons.get(reason) || 0) + 1);
  const addIssue = (entry, reason, status = 'skipped') => {
    localSkipped++;
    skip(reason);
    skippedDetails.push({ ...(entry.source || entry), source: entry.source || entry, status, reason, serviceId: entry.serviceId, duty: entry.duty });
  };
  const moved = new Set(); // guesses whose duty was filled or emptied since
  const after = new Map(); // service -> its duties with the file's rows in place
  let rows = [];
  for (const entry of result.rows || []) {
    const { serviceId, duty, memberName } = entry;
    const { issue, status, service, current, profile } = checkRow(entry, month, result.byHand);
    if (issue) { addIssue(entry, issue, status); continue; }
    if (entry.guess && (entry.current || '') !== current) moved.add(rowKey(entry));
    if (!after.has(serviceId)) after.set(serviceId, { ...service.assignments });
    after.get(serviceId)[duty] = profile.memberName;
    rows.push({ ...entry, source: entry.source || { date: service.date, service: service.service, duty, memberName }, serviceId, duty, memberName: profile.memberName, memberUid: profile.memberUid, current, when: shortDate(service.date) + ' ' + service.service, status: 'ready' });
  }
  let guessed = null;
  if (guess) {
    const taken = skippedDetails.filter(row => row.reason === 'already-assigned' && row.serviceId && row.duty);
    guessed = guessRows(skippedDetails, {
      services: data.services.filter(service => service.date.startsWith(month)), month, idOf: serviceId, people: roster, held: after,
      open: (service, duty) => isUpcoming(service) && canEditDuty(duty) && atService(service, duty) && savingName(service, duty) === null &&
        (state.scope.department === 'All' || state.scope.department === departmentOf(duty).name),
      same: (a, b) => canonical(a) === canonical(b),
      why: (profile, service, duty, held) => whyNot(profile, service, duty, held) || (isManualOnly(duty, profile.memberName) ? 'manual-assignment-only' : ''),
      claimed: new Set(rows.concat(taken).map(rowKey))
    });
    skippedDetails.splice(0, skippedDetails.length, ...guessed.left);
    rows = rows.concat(guessed.rows.map(row => {
      const service = serviceById(row.serviceId);
      return { ...row, when: shortDate(service.date) + ' ' + service.service };
    }));
  }
  for (let left = -1; left !== rows.length;) {
    left = rows.length;
    const clashes = rows.filter(row => !canAlsoServe(after.get(row.serviceId), row.memberName, row.duty));
    // What the leader ticked stays before what they left unticked.
    const clash = clashes.findLast(row => result.chosen && waitsForTick(row) && !result.chosen.includes(rowKey(row))) || clashes.at(-1);
    if (!clash) break;
    after.get(clash.serviceId)[clash.duty] = clash.current;
    addIssue(clash, 'already-serving', 'needs-review');
    rows = rows.filter(row => row !== clash);
  }
  acrossDepartments(rows).forEach(row => {
    addIssue(row, 'trade-departments', 'needs-review');
    rows = rows.filter(other => other !== row);
  });
  const reportedSkipped = Math.max(Number(result.skipped) || 0, listedSkipped, initialReasonCount);
  if (guessed) {
    // Count what is left: a row with a guess is no longer "not added".
    const counts = new Map();
    skippedDetails.forEach(row => counts.set(row.reason, (counts.get(row.reason) || 0) + 1));
    const chosen = guessed.rows.filter(row => !row.current && !row.guess.unsure).map(rowKey);
    return { ...result, kind: 'import', rows, chosen, skipped: skippedDetails.length + reportedSkipped - listedSkipped, reasons: counts, skippedDetails };
  }
  const reportedRows = Math.max(listedSkipped, initialReasonCount);
  if (reportedSkipped > reportedRows) reasons.set('additional source rows need review', reportedSkipped - reportedRows);
  const skipped = reportedSkipped + localSkipped;
  const chosen = (result.chosen || []).filter(key => !moved.has(key));
  return { ...result, kind: 'import', rows, chosen, skipped, reasons, skippedDetails };
}

function formValue(form, name) { return String(new FormData(form).get(name) || '').trim(); }

const mayOpenMonthPlan = () => ui.tab === 'manage' || mayLeave('manage');

function showMonthPlan() {
  ui.manage = 'services';
  ui.departmentView = null;
  if (ui.tab === 'manage') redraw();
  else goTo('manage', { asked: true });
}

function setMonthPlanScope(month = state.scope.month, department = state.scope.department) {
  ui.plan.month = month;
  ui.manageDepartment = department;
}

function startDraft(selection) {
  if (stageBlocked() || !mayOpenMonthPlan()) return;
  setMonthPlanScope();
  close(false);
  showMonthPlan();
  return draftEmptyDuties(selection);
}

/* One name for one duty, chosen from Little's list or asked for in words:
   checked against the schedule and roster now, then opened in the month plan
   for the leader to review and save. */
async function giveDuty(row) {
  if (stageBlocked() || !mayOpenMonthPlan()) return;
  const snapshot = state;
  const own = departmentOf(row.duty)?.name || '';
  const department = snapshot.scope.department === 'All' ? 'All' : own;
  const month = row.date.slice(0, 7);
  snapshot.busy = 'Checking the department rosters…';
  snapshot.error = '';
  paint();
  try { await refreshRosters([own]); } finally { if (state === snapshot) snapshot.busy = ''; }
  if (!active(snapshot)) return;
  const service = serviceById(row.serviceId);
  const { rows, skippedDetails } = checkedImports({ rows: [{ serviceId: row.serviceId, duty: row.duty, memberName: row.memberName }], month, department, byHand: true });
  const changed = canonical(service?.assignments?.[row.duty] || '') !== canonical(row.current || '');
  if (changed || !rows.length) {
    snapshot.error = changed ? 'That duty changed meanwhile. Ask me again to see who can take it now.'
      : row.memberName + ' can’t take ' + dutyName(row.duty) + ' there now: ' + importReason(skippedDetails[0]?.reason) + '.';
    paint();
    return;
  }
  if (stageBlocked()) return;
  setMonthPlanScope(month, department);
  openProposals(rows, { month, department }, 'little');
}

function openProposals(rows, scope, source) {
  propose({ proposals: rows.map(row => ({ ...row, replaces: row.current })), unfilled: [] }, scope, source);
  ui.plan.scrollTo = 'proposal';
  close(false);
  showMonthPlan();
}

function askQuestion(question) {
  // The server keeps the conversation, so only the new question is sent.
  state.question = question;
  return request('question', async () => {
    const attached = attachedFile();
    return { question, ...(attached ? { attachedFile: attached } : {}) };
  }, 'Thinking…');
}

/* The first link in a message, and the message without it. */
const LINK = /https?:\/\/[^\s<>"']+/i;
const linkIn = text => (LINK.exec(text) || [''])[0].replace(/[).,;!?\]]+$/, '');
const withoutLink = text => String(text || '').replace(LINK, ' ').replace(/\s+/g, ' ').trim();

/* Whether a message gives Little a file to read: a Google file, a link that
   names a file, or a link alone. Other messages are questions. */
function fileLink(text) {
  const link = linkIn(text);
  if (!link) return '';
  try {
    const { hostname, pathname } = new URL(link);
    const file = /^(?:docs|drive)\.google\.com$/i.test(hostname) || /\.(?:pdf|csv|tsv|xlsx|png|jpe?g|webp|heic)$/i.test(pathname);
    return file || !withoutLink(text) ? link : '';
  } catch (_error) {
    return '';
  }
}

function sendMessage(question) {
  const link = fileLink(question);
  if (!link) return askQuestion(question);
  state.question = question;
  if (state.scope.department === 'Mine') {
    state.error = 'Only department leaders can update the schedule from a link.';
    paint();
    return;
  }
  const sheet = googleSheetFromUrl(link);
  return sheet ? request('sheetUrl', async () => sheet, 'Reading the linked schedule…', 'Google Sheets link') : importLink(link);
}

const selected = el => state.messages[Number(el.dataset.index)]?.result;

const { importFiles, importLink, cancelWorkbook, importWorksheet } = createAttachmentActions({
  ready, active, getState: () => state, paint, request, explain, formValue
});

defineActions({
  // A waiting item closes the chat and goes to where it is handled.
  'little-follow': el => { close(false); followAlert(el.dataset.target); },
  // Clear one of Little's cards, or all of them (services/alerts.js).
  'little-clear': el => {
    clearAlerts(el.dataset.key || null);
    littleAt = 0;
    paint();
    // Focus stays in the chat: the next card's clear button, else the question box.
    dialog()?.querySelector('.little-clear, #assistant-question')?.focus({ preventScroll: true });
  },
  'assistant-file': { allowed: () => ready() && state.scope.department !== 'Mine', run: input => importFiles(input.files) },
  'assistant-xlsx-cancel': { allowed: () => ready() && !!state.xlsxChoice, run: cancelWorkbook },
  'assistant-xlsx-import': { allowed: () => ready() && !!state.xlsxChoice, run: importWorksheet },
  'assistant-attachments': { allowed: ready, run: el => setAttachments(el.getAttribute('aria-expanded') === 'false') },
  'assistant-existing': { allowed: () => ready() && proposalCount() > 0, run: () => {
    if (!mayOpenMonthPlan()) return;
    selectDraftScope();
    ui.plan.scrollTo = 'proposal';
    close(false);
    showMonthPlan();
  } },
  'assistant-close': () => close(),
  'assistant-topics': { allowed: () => active(state), run: () => setTopics(!state.topics, true) },
  'assistant-jump': { allowed: () => active(state), run: el => {
    const message = dialog().querySelector('.assistant-message[data-turn="' + Number(el.dataset.index) + '"]');
    const chat = dialog().querySelector('.assistant-chat');
    if (!message || !chat) return;
    chat.scrollTop += message.getBoundingClientRect().top - chat.getBoundingClientRect().top - 12;
    message.querySelector('.assistant-question')?.setAttribute('tabindex', '-1');
    message.querySelector('.assistant-question')?.focus({ preventScroll: true });
  } },
  'assistant-edit': { allowed: ready, run: el => {
    state.question = el.value;
    el.form.querySelector('.assistant-send').disabled = !el.value.trim();
    // The composer already shows this text, so the next paint must not draw it
    // again: that would remove a file input whose picker is still open, and the
    // photo chosen there would never arrive.
    slotMarkup.set(el.closest('.assistant-composer-slot'), String(askPanel()));
  } },
  'assistant-ask': { allowed: ready, run: form => {
    const question = formValue(form, 'question');
    if (!question) { form.elements.question.focus(); return; }
    return sendMessage(question);
  } },
  'assistant-mine': { allowed: ready, run: () => askQuestion('When am I serving?') },
  'assistant-starter': { allowed: el => ready() && !!el.dataset.question, run: el => askQuestion(el.dataset.question) },
  'assistant-gaps': { allowed: ready, run: () => {
    state.question = dialog().querySelector('#assistant-question').value;
    state.error = '';
    const gaps = localGaps();
    finish('Show gaps', gaps.answer, gaps.result);
    paint();
    dialog().querySelector('.assistant-message:last-child .assistant-answer')?.focus({ preventScroll: true });
  } },
  'assistant-draft': { allowed: ready, run: () => startDraft() },
  'assistant-confirm': { allowed: el => ready() && waitsForMember(selected(el)), run: async el => {
    const result = selected(el);
    const snapshot = state;
    if (el.dataset.choice !== 'yes') {
      result.settled = 'no';
      note('Okay, I did not do that.');
      paint();
      return;
    }
    result.settled = 'yes';
    snapshot.busy = 'Working on it…';
    paint();
    let outcome;
    try { outcome = await perform(result); }
    finally { snapshot.busy = ''; }
    if (outcome.retry) result.settled = '';
    if (state === snapshot) {
      note(outcome.text);
      paint();
    }
    outcome.then?.();
  } },
  'assistant-review': { allowed: el => ready() && selected(el)?.kind === 'draft', run: el => startDraft(selected(el)) },
  'assistant-give': { allowed: el => ready() && (selected(el)?.kind === 'assign' || !!selected(el)?.slots), run: el => {
    const result = selected(el);
    if (result.kind === 'assign') return giveDuty(result.row);
    const slot = result.slots[Number(el.dataset.slot)], person = slot?.people[Number(el.dataset.who)];
    return person && giveDuty({ ...slot, memberName: person.memberName });
  } },
  'assistant-song-review': { allowed: el => ready() && !!(selected(el)?.items || selected(el)?.songs)?.length, run: async el => {
    const result = selected(el);
    const groupIndex = Number(el.dataset.group);
    const groups = songGroups(result.items || result.songs);
    const group = groups[groupIndex];
    if (!group) return;
    const snapshot = state;
    snapshot.busy = 'Checking song titles against the catalog…';
    snapshot.error = '';
    paint();
    try {
      const prepared = await prepareSongImportReview(group.items);
      if (!active(snapshot)) return;
      if (!prepared.ok) snapshot.error = prepared.reason;
      else result.songReviews = { ...result.songReviews, [groupIndex]: prepared.review };
    } catch (_error) {
      if (active(snapshot)) snapshot.error = 'Could not check the song catalog. Try again when you are online.';
    } finally {
      if (active(snapshot)) {
        snapshot.busy = '';
        paint();
      }
    }
  } },
  'assistant-choose': { allowed: el => ready() && selected(el)?.kind === 'import', run: el => {
    const result = el.dataset.row.endsWith('|choirSong') ? selected(el).choir : selected(el);
    result.chosen = (result.chosen || []).filter(key => key !== el.dataset.row).concat(el.checked ? el.dataset.row : []);
    showChosen(Number(el.dataset.index));
  } },
  'assistant-choose-all': { allowed: el => ready() && selected(el)?.kind === 'import', run: el => {
    const result = selected(el);
    const list = el.dataset.list === 'guesses' ? guessesIn(result.rows) : changesIn(result.rows);
    const keys = list.map(rowKey), all = tickedIn(list, result).length === list.length;
    result.chosen = (result.chosen || []).filter(key => !keys.includes(key)).concat(all ? [] : keys);
    showChosen(Number(el.dataset.index));
  } },
  // Another person for a guess: choosing one also ticks it.
  'assistant-person': { allowed: el => ready() && selected(el)?.kind === 'import', run: el => {
    const result = selected(el);
    const row = result.rows.find(item => rowKey(item) === el.dataset.row);
    const profile = row && peopleFor(row, result).find(item => item.memberUid === el.value);
    if (!profile) { showChosen(Number(el.dataset.index)); return; }
    Object.assign(row, { memberName: profile.memberName, memberUid: profile.memberUid, guess: { ...row.guess, unsure: '' } });
    result.chosen = (result.chosen || []).filter(key => key !== rowKey(row)).concat(rowKey(row));
    el.closest('li').querySelector('.assistant-row-reason')?.remove();
    showChosen(Number(el.dataset.index));
  } },
  'assistant-songs-all': { allowed: el => ready() && !!selected(el)?.choir, run: el => {
    const { choir } = selected(el);
    choir.chosen = pickedSongs(choir).length === choir.rows.length ? [] : choir.rows.map(rowKey);
    showChosen(Number(el.dataset.index));
  } },
  'assistant-songs-save': { allowed: el => ready() && !!selected(el)?.choir, run: el => changeSongs(selected(el), pickedSongs(selected(el).choir), false) },
  'assistant-songs-undo': { allowed: el => ready() && !!selected(el)?.choir?.saved.length, run: el => changeSongs(selected(el), selected(el).choir.saved, true) },
  'assistant-stage': { allowed: el => ready() && selected(el)?.kind === 'import', run: el => {
    if (stageBlocked()) return;
    const existing = selected(el);
    const stale = existing.rows.some(row => {
      const now = checkRow(row, existing.month || state.scope.month);
      return now.issue || now.current !== row.current || now.profile.memberUid !== row.memberUid;
    });
    if (stale) {
      const latest = checkedImports({ ...existing }, existing.reasons);
      state.messages[Number(el.dataset.index)].result = latest;
      state.error = 'The schedule changed. Check the updated rows before continuing.';
      paint();
      return;
    }
    // With only the ticked changes in place, someone may still hold the duty
    // they were to leave: a ticked change says so, an empty duty is left out.
    const wanted = existing.rows.filter(row => !waitsForTick(row) || existing.chosen?.includes(rowKey(row)));
    const possible = checkedImports({ ...existing, rows: wanted, skipped: 0, skippedDetails: [], reasons: [] });
    const kept = new Set(possible.rows.map(rowKey));
    const left = wanted.filter(row => !kept.has(rowKey(row)));
    const stuck = left.find(row => row.current) || (!possible.rows.length && left[0]);
    if (stuck) {
      state.error = stuck.memberName + ' still has another duty on ' + stuck.when + '. Tick the change that gives it away' +
        (stuck.current ? ', or untick ' + dutyName(stuck.duty) : '') + '.';
      paint();
      return;
    }
    if (!possible.rows.length || !mayOpenMonthPlan()) return;
    const month = existing.month || state.scope.month;
    setMonthPlanScope(month);
    openProposals(possible.rows, { month, department: state.scope.department }, 'import');
    if (left.length) notice('Left out: ' + left.map(row => dutyName(row.duty) + ' on ' + row.when + ' (' + row.memberName + ' still has another duty)').join(', ') + '.');
    const summary = document.querySelector('.plan-actions');
    if (summary) { summary.tabIndex = -1; summary.focus({ preventScroll: true }); }
  } }
});
