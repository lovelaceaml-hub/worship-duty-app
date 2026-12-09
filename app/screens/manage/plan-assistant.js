import { html, plural } from '../../html.js';
import { defineActions } from '../../actions.js';
import { call, problem } from '../../firebase.js';
import { canonical, data, session, ui } from '../../store.js';
import { goTo, mayLeave, render as redraw } from '../../render.js';
import { replaceMarkup } from '../../ui/replace.js';
import { departmentOf, dutyName } from '../../config/duties.js';
import { monthName, shortDate, todayISO } from '../../lib/dates.js';
import { byStart, isUpcoming } from '../../lib/services.js';
import { fillDuties } from '../../lib/fill.js';
import { whyNot } from '../../lib/availability.js';
import { isManualOnly } from '../../lib/manual-only.js';
import { reasonNote } from '../../lib/reasons.js';
import { canEditDuty } from '../../services/access.js';
import { refreshRosters, roster } from '../../services/rosters.js';
import { viewingAs } from '../../services/view-as.js';
import { propose, proposalCount, savingName } from '../../services/planner.js';
import { atService } from './plan-cell.js';
import { draftEmptyDuties } from './plan-fill.js';
import { currentScope, departmentsShown, serviceById } from './scope.js';

const dialog = () => document.getElementById('schedule-assistant-dialog');
const emptyState = scope => ({ scope, busy: '', error: '', question: '', table: '', messages: [] });
let state = null;
let previous = null;

const lines = html`<svg aria-hidden="true" viewBox="0 0 32 32" fill="none"><path d="M24.8 20.8A11.3 11.3 0 0 1 11.2 6.4a11.3 11.3 0 1 0 13.6 14.4Z" fill="currentColor"/><path d="m23 4 1.4 4.4L29 10l-4.6 1.6L23 16l-1.5-4.4L17 10l4.5-1.6Z" fill="currentColor"/></svg>`;
const arrow = html`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M5 12h13m-5-5 5 5-5 5" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const upload = html`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M12 16V4m-4 4 4-4 4 4M5 15v4a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const editable = () => departmentsShown().flatMap(item => item.duties).filter(canEditDuty);
export function planAssistantAvailable() {
  return session.status === 'verified' && !viewingAs() && editable().length > 0;
}

function descriptor() {
  const scope = currentScope();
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
  if (sheet) { sheet.classList.remove('assistant-drop'); sheet.replaceChildren(); }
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
  sheet.onkeydown = event => {
    if (event.target.id === 'assistant-question' && event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      if (ready()) event.target.form.requestSubmit();
    }
  };
  sheet.querySelector('.assistant-dismiss').focus({ preventScroll: true });
  sheet.oncancel = event => {
    event.preventDefault();
    close();
  };
}

function askPanel() {
  const disabled = state.busy ? ' disabled' : '';
  return html`<div class="assistant-dock">
    <details class="assistant-sheets"><summary>Google Sheets & pasted rows</summary>
      <button class="assistant-linked" type="button" data-act="assistant-sheet"${disabled}>Use linked Google Sheet ${arrow}</button>
      <form class="assistant-form" data-act="assistant-table">
        <label for="assistant-table">Paste rows with column headers</label>
        <textarea id="assistant-table" name="table" rows="2" maxlength="60000" data-input="assistant-table-edit"${disabled}>${state.table}</textarea>
        <button class="assistant-secondary" type="submit"${disabled}>Review pasted rows ${arrow}</button>
      </form>
    </details>
    <form class="assistant-form assistant-composer" data-act="assistant-ask">
      <textarea id="assistant-question" name="question" aria-label="Message Luna" data-input="assistant-edit" rows="1" maxlength="500" placeholder="Message Luna…"${disabled}>${state.question}</textarea>
      <div class="assistant-toolbar"><label class="assistant-upload">${upload}Upload file
        <input id="assistant-file" title="Upload a PNG, JPEG, WebP, CSV or TSV" aria-label="Upload screenshot or schedule file" type="file" data-change="assistant-file"
          accept="image/png,image/jpeg,image/webp,.csv,.tsv,text/csv,text/tab-separated-values"${disabled}></label>
      <button class="assistant-send" aria-label="Send message" type="submit"${disabled}>${arrow}</button></div>
    </form>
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

function conversation() {
  if (!state.messages.length && !state.busy) {
    return html`<section class="assistant-welcome">
      <h3>How can I help?</h3>
      <p>Planning for <strong>${session.member?.memberName}</strong></p>
      <div class="assistant-starters" aria-label="Suggested questions">
        <button type="button" data-act="assistant-mine">When am I serving? ${arrow}</button>
        <button type="button" data-act="assistant-gaps">Show gaps ${arrow}</button>
        <button type="button" data-act="assistant-draft">Draft empty duties ${arrow}</button>
      </div></section>`;
  }
  return html`<div class="assistant-thread" aria-label="Conversation">
    ${state.messages.map((message, index) => html`<div class="assistant-message">
      <p class="assistant-question">${message.question}</p>
      <div class="assistant-author"><span>${lines}</span>Luna</div>
      <div class="assistant-answer" tabindex="-1">${answerMarkup(message.answer)}
        ${message.result ? results(message.result, index) : ''}
      </div>
    </div>`)}
    ${state.busy && state.pending ? html`<p class="assistant-question">${state.pending}</p>` : ''}
  </div>`;
}

function results(result, index) {
  if (result.kind === 'import') {
    const { rows, skipped, reasons } = result;
    return html`<section class="assistant-result" aria-label="Import review">
      <div><h3 class="assistant-matches" tabindex="-1">${rows.length ? plural(rows.length, 'assignment ready', 'assignments ready') : 'No assignments ready'}</h3>
        </div>
      ${skipped ? html`<p class="assistant-skips">${plural(skipped, 'row skipped', 'rows skipped')}${reasons.length ? ' · ' + reasons.join(' · ') : ''}</p>` : ''}
      ${rows.length ? html`<button class="assistant-primary" type="button" data-act="assistant-stage" data-index="${index}">Review in month plan ${arrow}</button>` : ''}
      ${rows.length ? html`<ol class="assistant-rows">${rows.map(row => html`<li>
        <span><strong>${dutyName(row.duty)}</strong><small>${row.when}</small></span><b>${row.memberName}</b>
      </li>`)}</ol>` : ''}

    </section>`;
  }
  if (result.kind !== 'draft') return '';
  const when = [result.date ? shortDate(result.date) : '', result.service].filter(Boolean).join(' ') || 'this month';
  const filter = result.duty ? dutyName(result.duty) + ' · ' : '';
  return html`<button class="assistant-primary" type="button" data-act="assistant-review" data-index="${index}">Review draft <span>${filter + when}</span>${arrow}</button>`;
}

function paint() {
  const sheet = dialog();
  if (!sheet || !state) return;
  const scope = state.scope;
  replaceMarkup(sheet, String(html`<div class="assistant-grip" aria-hidden="true"></div>
    <header class="assistant-header">
      <span class="assistant-emblem">${lines}</span>
      <div><h2 id="schedule-assistant-title">Luna</h2>
        <p>${monthName(scope.month)} <span aria-hidden="true">·</span> ${scope.department === 'All' ? 'All departments' : scope.department}</p></div>
      <button class="assistant-dismiss" aria-label="Close assistant" type="button" data-act="assistant-close">×</button>
    </header>
    <div class="assistant-body assistant-chat">
      ${conversation()}
      <div class="assistant-feedback" role="status">${state.busy ? html`<p class="assistant-progress"><span></span>${state.busy}</p>` :
        state.error ? html`<p class="assistant-error">${state.error}</p>` : ''}</div>
    </div>
    ${askPanel()}
    <div class="assistant-drop-hint" aria-hidden="true">${upload} Drop your schedule here</div>
    <footer class="assistant-footer">Draft preview · Nothing is published</footer>`), { keep: false });
  const chat = sheet.querySelector('.assistant-chat');
  if (chat) {
    const answer = chat.querySelector('.assistant-message:last-child .assistant-answer');
    if (answer && !state.busy && !state.error) answer.scrollIntoView({ block: 'start' });
    else chat.scrollTop = chat.scrollHeight;
  }
}

const ready = () => active(state) && !state.busy;
const canStage = () => !proposalCount() && !ui.plan.filling && !ui.plan.busy;
const draftWarning = 'Discard the current month-plan draft before starting another.';
function explain(error) {
  const reason = error?.details?.reason || '';
  if (reason === 'assistant-unavailable') {
    return 'AI is temporarily unavailable. You can still check gaps, draft empty duties, or import a sheet range.';
  }
  if (reason === 'assistant-limit' || reason === 'assistant-key-missing' || reason.startsWith('assistant-openai-')) return error.message;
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
      snapshot.question = '';
    } else {
      snapshot.table = '';
      snapshot.busy = 'Checking the department rosters…';
      paint();
      await refreshRosters(departmentsShown().map(item => item.name));
      if (active(snapshot)) finish(source, '', { ...checkedImports(result), source });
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
  const duties = editable();
  const typical = fillDuties(data.services, todayISO());
  const upcoming = data.services.filter(service => service.date.startsWith(scope.month) && isUpcoming(service)).sort(byStart);
  const gaps = upcoming.map(service => ({
    service, duties: typical(service).filter(duty => duties.includes(duty) && !service.assignments?.[duty])
  })).filter(entry => entry.duties.length);
  const count = gaps.reduce((sum, entry) => sum + entry.duties.length, 0);
  if (!upcoming.length) return 'There are no upcoming services this month.';
  if (!count) return 'The usual duties are filled for all ' + plural(upcoming.length, 'upcoming service') + '.';
  const examples = gaps.slice(0, 3).map(({ service, duties }) =>
    '• ' + shortDate(service.date) + ' ' + service.service + ' · ' + duties.slice(0, 2).map(dutyName).join(', ') +
      (duties.length > 2 ? ' +' + (duties.length - 2) : '')).join('\n');
  return plural(count, 'open duty', 'open duties') + ' across ' + plural(gaps.length, 'service') + '.\n' + examples;
}

function checkedImports(result) {
  const rows = [];
  const checked = new Map();
  const reasons = new Map();
  const skip = reason => reasons.set(reason, (reasons.get(reason) || 0) + 1);
  for (const entry of result.rows || []) {
    const { serviceId, duty, memberName } = entry;
    const service = serviceById(serviceId);
    const department = departmentOf(duty)?.name;
    if (!service || !isUpcoming(service) || !service.date.startsWith(state.scope.month) || !department ||
        (state.scope.department !== 'All' && state.scope.department !== department) || !canEditDuty(duty) ||
        !atService(service, duty)) {
      skip('outside this plan');
      continue;
    }
    const assignments = checked.get(serviceId) || { ...service.assignments };
    if (assignments[duty] || savingName(service, duty) !== null) {
      skip('already assigned or saving');
      continue;
    }
    const members = roster(department).filter(profile => canonical(profile.memberName) === canonical(memberName));
    const profile = members.length === 1 ? members[0] : null;
    const reason = whyNot(profile, service, duty, assignments);
    if (reason || isManualOnly(duty, profile?.memberName)) {
      skip(!profile ? 'no unique roster match' : reason ? reasonNote(reason) : 'manual assignment only');
      continue;
    }
    checked.set(serviceId, assignments);
    assignments[duty] = profile.memberName;
    rows.push({ serviceId, duty, memberName: profile.memberName, memberUid: profile.memberUid, when: shortDate(service.date) + ' ' + service.service });
  }
  if (result.skipped) reasons.set('filled, conflicting or unmatched in source', result.skipped);
  const skipped = Array.from(reasons.values()).reduce((sum, count) => sum + count, 0);
  return { kind: 'import', rows, skipped, reasons: Array.from(reasons, ([reason, count]) => reason[0].toUpperCase() + reason.slice(1) + ' (' + count + ')') };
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
  if (/\.(csv|tsv)$/i.test(file.name)) {
    state.table = '';
    return request('table', async () => {
      if (file.size > 180_000) throw Object.assign(new Error('Choose a CSV or TSV under 60,000 characters.'), { code: 'invalid-argument' });
      return { source: await file.text() };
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

function startDraft(selection) {
  if (!canStage()) { state.error = draftWarning; paint(); return; }
  if (!mayOpenMonthPlan()) return;
  close(false);
  showMonthPlan();
  return draftEmptyDuties(selection);
}

function askQuestion(question) {
  const previousQuestion = state.messages.filter(message => message.result?.kind !== 'import' && message.question !== 'Show gaps').at(-1)?.question || '';
  state.question = question;
  return request('question', async () => ({ question, previousQuestion }), 'Checking this month’s schedule…');
}

const selected = el => state.messages[Number(el.dataset.index)]?.result;

defineActions({
  'assistant-close': () => close(),
  'assistant-edit': { allowed: ready, run: el => { state.question = el.value; } },
  'assistant-table-edit': { allowed: ready, run: el => { state.table = el.value; } },
  'assistant-ask': { allowed: ready, run: form => {
    const question = formValue(form, 'question');
    if (!question) { form.elements.question.focus(); return; }
    return askQuestion(question);
  } },
  'assistant-mine': { allowed: ready, run: () => askQuestion('When am I serving?') },
  'assistant-gaps': { allowed: ready, run: () => {
    state.question = dialog().querySelector('#assistant-question').value;
    state.error = '';
    finish('Show gaps', localGaps());
    paint();
  } },
  'assistant-draft': { allowed: ready, run: () => startDraft() },
  'assistant-review': { allowed: el => ready() && selected(el)?.kind === 'draft', run: el => startDraft(selected(el)) },
  'assistant-table': { allowed: ready, run: form => {
    const table = formValue(form, 'table');
    if (!table) { form.elements.table.focus(); return; }
    state.table = table;
    return request('table', async () => ({ source: table }), 'Matching sheet rows…', 'Pasted sheet range');
  } },
  'assistant-file': { allowed: ready, run: input => importFiles(input.files) },
  'assistant-sheet': { allowed: ready, run: () => request('sheet', async () => ({}), 'Reading the linked Sheet…', 'Linked Google Sheet') },
  'assistant-stage': { allowed: el => ready() && selected(el)?.kind === 'import', run: el => {
    if (!canStage()) { state.error = draftWarning; paint(); return; }
    const existing = selected(el);
    const latest = checkedImports({ rows: existing.rows, skipped: 0 });
    if (latest.rows.length !== existing.rows.length || latest.rows.some((row, index) => row.memberUid !== existing.rows[index].memberUid)) {
      state.messages[Number(el.dataset.index)].result = { ...latest, source: existing.source, skipped: latest.skipped + existing.skipped, reasons: [...existing.reasons, ...latest.reasons] };
      state.error = 'The schedule changed. Check the updated rows before continuing.';
      paint();
      return;
    }
    if (!latest.rows.length || !mayOpenMonthPlan()) return;
    const { month, department } = state.scope;
    propose({ proposals: latest.rows, unfilled: [] }, { month, department }, 'import');
    ui.plan.scrollTo = 'proposal';
    close(false);
    showMonthPlan();
    document.querySelector('.plan-actions button:not([disabled])')?.focus({ preventScroll: true });
  } }
});
