import { html, plural } from '../../html.js';
import { defineActions } from '../../actions.js';
import { call, problem } from '../../firebase.js';
import { canonical, data, session, ui } from '../../store.js';
import { goTo, mayLeave, render as redraw } from '../../render.js';
import { DEPARTMENTS, departmentOf, dutyName } from '../../config/duties.js';
import { monthName, shortDate, todayISO } from '../../lib/dates.js';
import { byStart, isUpcoming } from '../../lib/services.js';
import { fillDuties } from '../../lib/fill.js';
import { whyNot } from '../../lib/availability.js';
import { isManualOnly } from '../../lib/manual-only.js';
import { reasonNote } from '../../lib/reasons.js';
import { canEditDuty, managedDepartments } from '../../services/access.js';
import { refreshRosters, roster } from '../../services/rosters.js';
import { viewingAs } from '../../services/view-as.js';
import { propose, proposalCount, savingName, waitingScope } from '../../services/planner.js';
import { atService } from './plan-cell.js';
import { draftEmptyDuties, selectDraftScope } from './plan-fill.js';
import { currentScope, departmentsShown, serviceById } from './scope.js';
import { googleSheetFromUrl, parseXlsx, SpreadsheetImportError } from '../../services/spreadsheet.js';
import { prepareSongImportReview } from '../../presider/import-review.js';
import { draftOnly } from '../../preview.js';

const dialog = () => document.getElementById('schedule-assistant-dialog');
const footerCopy = () => draftOnly
  ? 'Draft preview · Changes last until reload'
  : 'Suggestions stay in review until you add them to the schedule.';
const emptyState = scope => ({ scope, busy: '', error: '', announcement: '', question: '', table: '', xlsxChoice: null, messages: [] });
let state = null;
let previous = null;

const arrow = html`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M5 12h13m-5-5 5 5-5 5" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const editable = () => departmentsShown().flatMap(item => item.duties).filter(canEditDuty);
const editableIn = department => (department === 'All' ? DEPARTMENTS : DEPARTMENTS.filter(item => item.name === department))
  .flatMap(item => item.duties).filter(canEditDuty);
export function planAssistantAvailable() {
  return session.status === 'verified' && !viewingAs() && editable().length > 0;
}

function descriptor() {
  const waiting = waitingScope();
  const current = currentScope();
  const allowed = managedDepartments();
  const filteredDepartment = ui.departmentFilter;
  const department = filteredDepartment !== 'All' && allowed.includes(filteredDepartment)
    ? filteredDepartment
    : filteredDepartment === 'All' && allowed.includes('All') ? 'All'
      : allowed.includes(current.department) ? current.department : (allowed[0] || '');
  const scope = waiting || {
    ...current,
    department,
    month: ui.tab === 'schedule' && ui.schedule.month ? ui.schedule.month : current.month
  };
  return { ...scope, uid: session.user?.uid };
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

function close(refocus = true) {
  const sheet = dialog();
  previous = refocus && state ? { ...state, pending: '', busy: '', error: '' } : null;
  state = null;
  if (sheet?.open) sheet.close();
  if (sheet) {
    sheet.classList.remove('assistant-drop');
    const footer = sheet.querySelector('[data-assistant-footer]');
    if (footer) footer.textContent = footerCopy();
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
  paint();
  sheet.showModal();
  sheet.ondragover = event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    sheet.classList.toggle('assistant-drop', ready());
  };
  sheet.ondragleave = event => {
    if (!sheet.contains(event.relatedTarget)) sheet.classList.remove('assistant-drop');
  };
  sheet.ondrop = event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    sheet.classList.remove('assistant-drop');
    if (ready()) importFiles(event.dataTransfer.files);
  };
  sheet.onpaste = event => {
    if (!ready() || !event.clipboardData.files.length) return;
    event.preventDefault();
    importFiles(event.clipboardData.files);
  };
  sheet.onclick = event => {
    const tools = sheet.querySelector('.assistant-tools');
    if (tools && !tools.contains(event.target)) tools.open = false;
    if (!event.target.closest('.assistant-attachments, .assistant-add')) setAttachments(false);
  };
  sheet.onfocusout = event => {
    if (event.relatedTarget && !event.relatedTarget.closest('.assistant-attachments, .assistant-add')) setAttachments(false);
  };
  sheet.onkeydown = event => {
    if (event.key === 'Escape' && sheet.querySelector('.assistant-tools[open]')) {
      event.preventDefault();
      const tools = sheet.querySelector('.assistant-tools');
      tools.open = false;
      tools.querySelector('summary').focus();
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
    event.preventDefault();
    close();
  };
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

function fileOption(label, id, accept, path, camera = false) {
  return html`<label class="assistant-option"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="${path}"/></svg>${label}
    <input id="${id}" type="file" aria-label="${label}" accept="${accept}" data-change="assistant-file"${camera ? ' capture="environment"' : ''}></label>`;
}

function askPanel() {
  const disabled = state.busy ? ' disabled' : '';
  const images = 'image/png,image/jpeg,image/webp';
  return html`<div class="assistant-dock">
    <div class="assistant-composer">
      <button class="assistant-add" type="button" data-act="assistant-attachments" aria-label="Add attachment" aria-controls="assistant-attachments" aria-expanded="false"${disabled}>+</button>
      <div class="assistant-attachments" id="assistant-attachments" hidden>
        ${fileOption('Camera', 'assistant-camera', images, 'M3 7h4l2-3h6l2 3h4v13H3ZM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z', true)}
        ${fileOption('Photos', 'assistant-photos', images, 'M3 4h18v16H3ZM3 17l6-6 4 4 3-3 5 5M16 8h.01')}
        ${fileOption('Files', 'assistant-file', images + ',.csv,.tsv,.xlsx,text/csv,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'M8 14l8-8a3 3 0 0 1 4 4L10 20a5 5 0 0 1-7-7L14 2')}
        <div class="assistant-sheet-options">
          ${data.settings.sheetId ? html`<button type="button" data-act="assistant-sheet">Use linked Google Sheet</button>` : ''}
          <details${state.table ? ' open' : ''}><summary>Paste rows or a Sheets link</summary>
            <form class="assistant-form" data-act="assistant-table">
              <textarea aria-label="Rows with column headers or a Sheets link" name="table" rows="3" maxlength="60000" data-input="assistant-table-edit" placeholder="Paste rows with column headers or a Google Sheets link">${state.table}</textarea>
              <button type="submit">Review rows ${arrow}</button>
            </form>
          </details>
        </div>
      </div>
      <form class="assistant-entry" data-act="assistant-ask">
        <textarea id="assistant-question" name="question" aria-label="Message Duty Assistant" data-input="assistant-edit" rows="1" maxlength="500" placeholder="Message Duty Assistant"${disabled}>${state.question}</textarea>
        <button class="assistant-send" aria-label="Send message" type="submit"${state.busy || !state.question.trim() ? ' disabled' : ''}>${arrow}</button>
      </form>
    </div>
  </div>`;
}

function xlsxPicker() {
  const choice = state.xlsxChoice;
  if (!choice) return '';
  return html`<form class="assistant-xlsx-picker" data-act="assistant-xlsx-import">
    <strong>Choose the schedule worksheet</strong>
    <p>${choice.fileName} has multiple visible tabs. Select the tab you want to import.</p>
    <label>Worksheet
      <select name="sheet" aria-label="Choose worksheet" required>
        ${choice.sheetNames.map(name => html`<option value="${name}">${name}</option>`)}
      </select>
    </label>
    <div><button type="submit" class="assistant-primary">Import worksheet ${arrow}</button>
      <button type="button" data-act="assistant-xlsx-cancel">Cancel</button></div>
  </form>`;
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

function shortcuts() {
  return html`<div class="assistant-starters" role="group" aria-label="Suggested questions">
        <button type="button" data-act="assistant-mine">When am I serving? ${arrow}</button>
        <button type="button" data-act="assistant-gaps">Show gaps ${arrow}</button>
        ${proposalCount() ? html`<button type="button" data-act="assistant-existing">Review current draft ${arrow}</button>`
          : html`<button type="button" data-act="assistant-draft">Draft empty duties ${arrow}</button>`}
      </div>`;
}

function conversation() {
  if (!state.messages.length && !state.busy) {
    return [html`<section class="assistant-welcome">
      <p class="assistant-answer">Hi, <strong>${session.member?.memberName}</strong>. What would you like to check on the schedule?</p>
      ${shortcuts()}</section>`];
  }
  const messages = state.messages.map((message, index) => html`<div class="assistant-message">
      <p class="assistant-question"><span class="sr-only">You: </span>${message.question}</p>

      <div class="assistant-answer" tabindex="-1"><span class="sr-only">Duty Assistant: </span>${answerMarkup(message.answer)}
        ${message.result ? results(message.result, index) : ''}
      </div>
    </div>`);
  if (state.busy && state.pending) messages.push(html`<p class="assistant-question">${state.pending}</p>`);
  return messages;
}

function draftAction(action, index, label) {
  return proposalCount()
    ? html`<button class="assistant-primary" type="button" data-act="assistant-existing">Open current draft ${arrow}</button>`
    : action === 'stage'
      ? html`<button class="assistant-primary" type="button" data-act="assistant-stage" data-index="${index}">${label} ${arrow}</button>`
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
  'not-in-scope': 'Duty is outside the selected department',
  'member-unreadable': 'Could not read the member name',
  'already-assigned': 'Already assigned to this person',
  'already-filled': 'This duty is already filled by someone else',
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

const editableIssues = new Set(['service-unmatched', 'duty-unmatched', 'member-unmatched', 'member-unreadable', 'date-unreadable', 'duplicate-conflict', 'no unique roster match']);
const repairableRows = result => (result.skippedDetails || []).filter(row => editableIssues.has(row.reason));
const quoteCell = value => {
  const text = String(value || '');
  return /[\t\r\n"]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
};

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
    const reasonPairs = reasons instanceof Map ? Array.from(reasons) : Array.isArray(reasons) ? reasons : [];
    const reasonSummary = reasonPairs.map(([why, count]) => importReason(why) + ' · ' + count).join('  ');
    return html`<section class="assistant-result" aria-label="Import review">
      <div><h3 class="assistant-matches" tabindex="-1">${result.documentType === 'songs' ? (result.items || result.songs || []).length ? plural((result.items || result.songs).length, 'song row found', 'song rows found') : 'No song rows recognized' : result.documentType === 'unknown' ? 'Schedule rows could not be read' : rows.length ? plural(rows.length, 'assignment ready', 'assignments ready') : 'No assignments ready'}</h3>
        <p class="assistant-import-scope">${monthName(state.scope.month)} · ${state.scope.department === 'All' ? 'All departments' : state.scope.department}</p></div>
      ${result.documentNote ? html`<p class="assistant-skips">${result.documentNote}</p>` : ''}
      ${(result.items || result.songs)?.length ? html`<section class="assistant-song-review" aria-label="Songs found in the schedule">
        <h4>${plural((result.items || result.songs).length, 'song found', 'songs found')}</h4>
        <p class="assistant-skips">Read from the source schedule. Each review checks titles against the song catalog.</p>
        ${songGroups(result.items || result.songs).map((group, groupIndex) => {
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
      ${result.documentType === 'songs' && !(result.items || result.songs)?.length ? html`<p class="assistant-skips">This looks like a song schedule. The image did not yield song rows that can be reviewed yet.</p>` : ''}
      ${result.notice ? html`<p class="assistant-skips">${result.notice}</p>` : ''}
      ${skipped ? html`<p class="assistant-skips">${plural(skipped, 'source row not added', 'source rows not added')}${reasonSummary ? ' · ' + reasonSummary : ''}</p>` : ''}
      ${rows.length ? html`<ol class="assistant-rows" aria-label="Assignments ready for review">${rows.map(row => {
        const source = importRowLabel(row);
        return html`<li><span><strong>${dutyName(row.duty)}</strong><small>${row.when || [source.date, source.service].filter(Boolean).join(' · ')}</small></span><b>${row.memberName}</b></li>`;
      })}</ol>` : ''}
      ${importDetails(result)}
      ${repairableRows(result).length ? html`<button class="assistant-retry" type="button" data-act="assistant-correct-rows" data-index="${index}">Correct ${plural(repairableRows(result).length, 'row', 'rows')} with unclear matches</button>` : ''}
      ${rows.length ? draftAction('stage', index, 'Review in month plan') : ''}
    </section>`;
  }
  if (result.kind !== 'draft') return '';
  const when = [result.date ? shortDate(result.date) : '', result.service].filter(Boolean).join(' ') || 'this month';
  const filter = result.duty ? dutyName(result.duty) + ' · ' : '';
  return draftAction('review', index, 'Review draft · ' + filter + when);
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
    bubbleMarkup.set(thread.children[index], markup);
  });
  while (thread.children.length > messages.length) thread.lastElementChild.remove();
}

function paint() {
  const sheet = dialog();
  if (!sheet || !state) return;
  const footer = sheet.querySelector('[data-assistant-footer]');
  if (footer) footer.textContent = footerCopy();
  const scope = state.scope;
  const liveStatus = document.getElementById('assistant-live-status');
  if (liveStatus) {
    const announcement = state.error || state.busy || state.announcement || '';
    if (liveStatus.textContent !== announcement) liveStatus.textContent = announcement;
    if (!state.busy) state.announcement = '';
  }
  sheet.querySelector('.assistant-header').innerHTML = String(html`
      ${state.messages.length && !state.busy ? html`<details class="assistant-tools"><summary aria-label="Schedule shortcuts">☰</summary>${shortcuts()}</details>` : ''}
      <div class="assistant-identity"><span class="assistant-avatar" aria-hidden="true"></span><h2 id="schedule-assistant-title">Duty Assistant</h2>
        <p>${monthName(scope.month)} <span aria-hidden="true">·</span> ${scope.department === 'All' ? 'All departments' : scope.department}</p></div>
      <button class="assistant-dismiss" aria-label="Close assistant" type="button" data-act="assistant-close">×</button>
    `);
  updateConversation(sheet.querySelector('.assistant-thread'));
  sheet.querySelector('.assistant-import-tools').innerHTML = String(xlsxPicker());
  sheet.querySelector('.assistant-feedback').innerHTML = String(state.busy ? html`<p class="assistant-progress"><span></span>${state.busy}</p>` :
        state.error ? html`<p class="assistant-error" tabindex="-1">${state.error}
        ${state.error === draftWarning && proposalCount() ? html`<button class="assistant-primary" data-act="assistant-existing">Open current draft ${arrow}</button>` : ''}</p>` : '');
  sheet.querySelector('.assistant-composer-slot').innerHTML = String(askPanel());
  if (state.error) sheet.querySelector('.assistant-error')?.focus({ preventScroll: true });
  const chat = sheet.querySelector('.assistant-chat');
  if (chat) {
    const answer = chat.querySelector('.assistant-message:last-child .assistant-answer');
    if (answer && !state.busy && !state.error) answer.scrollIntoView({ block: 'start' });
    else chat.scrollTop = chat.scrollHeight;
  }
}

const ready = () => active(state) && !state.busy;
const canStage = () => !proposalCount() && !ui.plan.filling && !ui.plan.busy;
const draftWarning = 'A month-plan draft is already open.';
function explain(error) {
  if (error instanceof SpreadsheetImportError) return error.message;
  const reason = error?.details?.reason || '';
  if (reason === 'assistant-unavailable') {
    return 'AI is temporarily unavailable. You can still check gaps, draft empty duties, or import a sheet range.';
  }
  if (reason === 'assistant-limit' || reason === 'assistant-key-missing' || reason.startsWith('assistant-openai-')) return error.message;
  if (!error?.code) return 'Could not read that file. Try a CSV or a supported Excel workbook.';
  return problem(error, 'The assistant did not finish. Try again.');
}

function finish(question, answer, result = null) {
  state.messages.push({ question, answer, result });
}

async function request(kind, payload, pending, source = '') {
  const snapshot = state;
  snapshot.error = '';
  snapshot.pending = source || snapshot.question;
  snapshot.busy = pending;
  paint();
  try {
    const { month, department } = snapshot.scope;
    const input = await payload();
    if (!active(snapshot)) return;
    const result = await call('plannerAssistant', { kind, month, department, ...input });
    if (!active(snapshot)) return;
    if (kind === 'question') {
      finish(snapshot.question, result.answer, result);
      snapshot.announcement = 'Duty Assistant replied.';
      snapshot.question = '';
    } else {
      const rosterDepartments = Array.from(new Set((result.rows || []).map(row => departmentOf(row.duty)?.name)
        .filter(name => name && (snapshot.scope.department === 'All' || snapshot.scope.department === name))));
      if (rosterDepartments.length) {
        snapshot.busy = 'Checking the department rosters…';
        paint();
        await refreshRosters(rosterDepartments);
      }
      if (active(snapshot)) {
        const reviewed = checkedImports(result);
        finish(source, '', reviewed);
        snapshot.announcement = reviewed.items?.length
          ? plural(reviewed.items.length, 'song row found', 'song rows found')
          : [plural(reviewed.rows.length, 'assignment ready', 'assignments ready'), reviewed.skipped ? plural(reviewed.skipped, 'source row not added', 'source rows not added') : ''].filter(Boolean).join('. ');
        if (result.documentType === 'songs' && !reviewed.items?.length) snapshot.announcement = 'No song rows were recognized.';
        if (source === 'Pasted sheet range') snapshot.table = '';
        if (kind === 'sheetUrl') {
          snapshot.table = '';
          if (googleSheetFromUrl(snapshot.question)) snapshot.question = '';
        }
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
      else if (feedback?.textContent.trim()) feedback.scrollIntoView({ block: 'nearest' });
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

function checkedImports(result, previousReasons) {
  const rows = [];
  const skippedDetails = [...(result.skippedDetails || [])];
  const listedSkipped = skippedDetails.length;
  let localSkipped = 0;
  const checked = new Map();
  const initialReasons = new Map(previousReasons || result.reasons || []);
  const initialReasonCount = Array.from(initialReasons.values()).reduce((sum, count) => sum + (Number(count) || 0), 0);
  const reasons = new Map(initialReasons);
  const skip = reason => reasons.set(reason, (reasons.get(reason) || 0) + 1);
  const addIssue = (entry, reason, status = 'skipped') => {
    localSkipped++;
    skip(reason);
    skippedDetails.push({ ...(entry.source || entry), source: entry.source || entry, status, reason });
  };
  for (const entry of result.rows || []) {
    const { serviceId, duty, memberName } = entry;
    const service = serviceById(serviceId);
    const department = departmentOf(duty)?.name;
    if (!service) { addIssue(entry, 'service-unmatched', 'needs-review'); continue; }
    if (!isUpcoming(service)) { addIssue(entry, 'not-upcoming'); continue; }
    if (!service.date.startsWith(state.scope.month)) { addIssue(entry, 'outside-month'); continue; }
    if (!department || (state.scope.department !== 'All' && state.scope.department !== department)) { addIssue(entry, 'not-in-scope'); continue; }
    if (!canEditDuty(duty)) { addIssue(entry, 'permission'); continue; }
    if (!atService(service, duty)) { addIssue(entry, 'duty-unmatched', 'needs-review'); continue; }
    const assignments = checked.get(serviceId) || { ...service.assignments };
    if (savingName(service, duty) !== null) {
      addIssue(entry, 'pending-save', 'pending');
      continue;
    }
    if (assignments[duty]) {
      const samePerson = canonical(assignments[duty]) === canonical(memberName);
      addIssue(entry, samePerson ? 'already-assigned' : 'already-filled', samePerson ? 'already-assigned' : 'skipped');
      continue;
    }
    const members = roster(department).filter(profile => canonical(profile.memberName) === canonical(memberName));
    const profile = members.length === 1 ? members[0] : null;
    const reason = whyNot(profile, service, duty, assignments);
    if (reason || isManualOnly(duty, profile?.memberName)) {
      const reasonCode = !profile ? 'member-unmatched' : reason || 'manual-assignment-only';
      addIssue(entry, reasonCode, 'needs-review');
      continue;
    }
    checked.set(serviceId, assignments);
    assignments[duty] = profile.memberName;
    rows.push({ ...entry, source: entry.source || { date: service.date, service: service.service, duty, memberName }, serviceId, duty, memberName: profile.memberName, memberUid: profile.memberUid, when: shortDate(service.date) + ' ' + service.service, status: 'ready' });
  }
  const reportedSkipped = Math.max(Number(result.skipped) || 0, listedSkipped, initialReasonCount);
  const reportedRows = Math.max(listedSkipped, initialReasonCount);
  if (reportedSkipped > reportedRows) reasons.set('additional source rows need review', reportedSkipped - reportedRows);
  const skipped = reportedSkipped + localSkipped;
  return { ...result, kind: 'import', rows, skipped, reasons, skippedDetails };
}

function formValue(form, name) { return String(new FormData(form).get(name) || '').trim(); }

async function importFiles(files) {
  if (files.length > 1) {
    state.error = 'Upload one schedule at a time.';
    paint();
    return;
  }
  const file = files[0];
  if (!file || !ready()) return;
  if (/\.xlsx$/i.test(file.name)) {
    const snapshot = state;
    snapshot.busy = 'Reading the Excel workbook…';
    snapshot.error = '';
    paint();
    try {
      if (file.size > 4 * 1024 * 1024) throw new SpreadsheetImportError('Choose an Excel workbook under 4 MB.');
      const buffer = await file.arrayBuffer();
      const workbook = await parseXlsx(buffer);
      if (!active(snapshot)) return;
      snapshot.busy = '';
      if (!workbook.source) {
        snapshot.xlsxChoice = { buffer, fileName: file.name, sheetNames: workbook.sheetNames };
        paint();
        dialog().querySelector('.assistant-xlsx-picker select')?.focus({ preventScroll: true });
        return;
      }
      snapshot.xlsxChoice = null;
      return request('table', async () => ({ source: workbook.source, sourceName: file.name, sheetName: workbook.sheetName }), 'Reading the Excel worksheet…', file.name + ' · ' + workbook.sheetName);
    } catch (error) {
      if (active(snapshot)) {
        snapshot.busy = '';
        snapshot.error = explain(error);
        paint();
      }
    }
  }
  if (/\.(csv|tsv)$/i.test(file.name)) {
    return request('table', async () => {
      if (file.size > 180_000) throw Object.assign(new Error('Choose a CSV or TSV under 60,000 characters.'), { code: 'invalid-argument' });
      return { source: await file.text(), sourceName: file.name };
    }, 'Reading the sheet file…', file.name);
  }
  return request('image', async () => {
    const mimeType = file.type;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(mimeType) || file.size > 4 * 1024 * 1024) {
      throw Object.assign(new Error('Choose a PNG, JPEG or WebP screenshot up to 4 MB.'), { code: 'invalid-argument' });
    }
    const url = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    return { source: { mimeType, data: url.slice(url.indexOf(',') + 1) } };
  }, 'Reading assignments in the screenshot…', file.name);
}

const mayOpenMonthPlan = () => ui.tab === 'manage' || mayLeave('manage');

function showMonthPlan() {
  ui.manage = 'services';
  ui.departmentView = null;
  if (ui.tab === 'manage') redraw();
  else goTo('manage', { asked: true });
}

function setMonthPlanScope() {
  ui.plan.month = state.scope.month;
  ui.manageDepartment = state.scope.department;
}

function startDraft(selection) {
  if (!canStage()) { state.error = proposalCount() ? draftWarning : 'The month plan is busy. Try again in a moment.'; paint(); return; }
  if (!mayOpenMonthPlan()) return;
  setMonthPlanScope();
  close(false);
  showMonthPlan();
  return draftEmptyDuties(selection);
}

function askQuestion(question) {
  const previousQuestion = state.messages.filter(message => message.result?.kind !== 'import' && message.question !== 'Show gaps').at(-1)?.question || '';
  state.question = question;
  return request('question', async () => ({ question, previousQuestion }), 'Checking this month’s schedule…');
}

function sendMessage(question) {
  const sheet = googleSheetFromUrl(question);
  if (sheet) {
    return request('sheetUrl', async () => sheet, 'Reading the linked schedule…', 'Google Sheets link');
  }
  if (/docs\.google\.com\/spreadsheets/i.test(question)) {
    state.error = 'Paste a Google Sheets link ending in /edit or /view.';
    paint();
    return;
  }
  return askQuestion(question);
}

const selected = el => state.messages[Number(el.dataset.index)]?.result;

defineActions({
  'assistant-attachments': { allowed: ready, run: el => setAttachments(el.getAttribute('aria-expanded') === 'false') },
  'assistant-existing': { allowed: () => ready() && proposalCount() > 0, run: () => {
    if (!mayOpenMonthPlan()) return;
    selectDraftScope();
    ui.plan.scrollTo = 'proposal';
    close(false);
    showMonthPlan();
  } },
  'assistant-close': () => close(),
  'assistant-edit': { allowed: ready, run: el => { state.question = el.value; el.form.querySelector('.assistant-send').disabled = !el.value.trim(); } },
  'assistant-table-edit': { allowed: ready, run: el => { state.table = el.value; } },
  'assistant-xlsx-cancel': { allowed: () => ready() && !!state.xlsxChoice, run: () => { state.xlsxChoice = null; paint(); } },
  'assistant-xlsx-import': { allowed: () => ready() && !!state.xlsxChoice, run: async form => {
    const choice = state.xlsxChoice;
    const sheetName = formValue(form, 'sheet');
    const snapshot = state;
    snapshot.busy = 'Reading the selected worksheet…';
    snapshot.error = '';
    paint();
    try {
      const workbook = await parseXlsx(choice.buffer, sheetName);
      if (!active(snapshot)) return;
      snapshot.xlsxChoice = null;
      snapshot.busy = '';
      return request('table', async () => ({ source: workbook.source, sourceName: choice.fileName, sheetName: workbook.sheetName }), 'Reading the Excel worksheet…', choice.fileName + ' · ' + workbook.sheetName);
    } catch (error) {
      if (active(snapshot)) {
        snapshot.busy = '';
        snapshot.error = explain(error);
        paint();
      }
    }
  } },
  'assistant-correct-rows': { allowed: el => ready() && repairableRows(selected(el)).length > 0, run: el => {
    const issues = repairableRows(selected(el));
    const records = [['Date', 'Service', 'Duty', 'Member Name'], ...issues.map(row => {
      const source = importRowLabel(row);
      return [source.date, source.service, source.duty === 'Duty unclear' ? '' : source.duty, source.person === 'Name unclear' ? '' : source.person];
    })];
    state.table = records.map(record => record.map(quoteCell).join('\t')).join('\n');
    state.error = '';
    paint();
    setAttachments(true);
    dialog().querySelector('.assistant-form textarea')?.focus({ preventScroll: true });
  } },
  'assistant-ask': { allowed: ready, run: form => {
    const question = formValue(form, 'question');
    if (!question) { form.elements.question.focus(); return; }
    return sendMessage(question);
  } },
  'assistant-mine': { allowed: ready, run: () => askQuestion('When am I serving?') },
  'assistant-gaps': { allowed: ready, run: () => {
    state.question = dialog().querySelector('#assistant-question').value;
    state.error = '';
    const gaps = localGaps();
    finish('Show gaps', gaps.answer, gaps.result);
    paint();
    dialog().querySelector('.assistant-message:last-child .assistant-answer')?.focus({ preventScroll: true });
  } },
  'assistant-draft': { allowed: ready, run: () => startDraft() },
  'assistant-review': { allowed: el => ready() && selected(el)?.kind === 'draft', run: el => startDraft(selected(el)) },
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
  'assistant-table': { allowed: ready, run: form => {
    const table = formValue(form, 'table');
    if (!table) { form.elements.table.focus(); return; }
    const sheet = googleSheetFromUrl(table);
    if (sheet) {
      state.table = '';
      return request('sheetUrl', async () => sheet, 'Reading the linked schedule…', 'Google Sheets link');
    }
    if (/docs\.google\.com\/spreadsheets/i.test(table)) {
      state.error = 'Paste a Google Sheets link ending in /edit or /view.';
      paint();
      return;
    }
    state.table = table;
    return request('table', async () => ({ source: table }), 'Matching sheet rows…', 'Pasted sheet range');
  } },
  'assistant-file': { allowed: ready, run: input => importFiles(input.files) },
  'assistant-sheet': { allowed: ready, run: () => request('sheet', async () => ({}), 'Reading the linked Sheet…', 'Linked Google Sheet') },
  'assistant-stage': { allowed: el => ready() && selected(el)?.kind === 'import', run: el => {
    if (!canStage()) { state.error = proposalCount() ? draftWarning : 'The month plan is busy. Try again in a moment.'; paint(); return; }
    const existing = selected(el);
    const latest = checkedImports({ ...existing, rows: existing.rows }, existing.reasons);
    if (latest.rows.length !== existing.rows.length || latest.rows.some((row, index) => row.memberUid !== existing.rows[index].memberUid)) {
      state.messages[Number(el.dataset.index)].result = latest;
      state.error = 'The schedule changed. Check the updated rows before continuing.';
      paint();
      return;
    }
    if (!latest.rows.length || !mayOpenMonthPlan()) return;
    const { month, department } = state.scope;
    setMonthPlanScope();
    propose({ proposals: latest.rows, unfilled: [] }, { month, department }, 'import');
    ui.plan.scrollTo = 'proposal';
    close(false);
    showMonthPlan();
    const summary = document.querySelector('.plan-actions');
    if (summary) { summary.tabIndex = -1; summary.focus({ preventScroll: true }); }
  } }
});
