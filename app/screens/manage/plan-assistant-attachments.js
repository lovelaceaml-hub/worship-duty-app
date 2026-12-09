import { html } from '../../html.js';
import { parseXlsx, SpreadsheetImportError } from '../../services/spreadsheet.js';

const arrow = html`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M5 12h13m-5-5 5 5-5 5" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function fileOption(label, id, accept, path, camera = false) {
  return html`<label class="assistant-option"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="${path}"/></svg>${label}
    <input id="${id}" type="file" aria-label="${label}" accept="${accept}" data-change="assistant-file"${camera ? ' capture="environment"' : ''}></label>`;
}

export function attachmentPanel(state, sheetLinked) {
  const disabled = state.busy ? ' disabled' : '';
  const images = 'image/png,image/jpeg,image/webp';
  return html`<div class="assistant-attachments" id="assistant-attachments" hidden>
    ${fileOption('Camera', 'assistant-camera', images, 'M3 7h4l2-3h6l2 3h4v13H3ZM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z', true)}
    ${fileOption('Photos', 'assistant-photos', images, 'M3 4h18v16H3ZM3 17l6-6 4 4 3-3 5 5M16 8h.01')}
    ${fileOption('Files', 'assistant-file', images + ',.csv,.tsv,.xlsx,text/csv,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'M8 14l8-8a3 3 0 0 1 4 4L10 20a5 5 0 0 1-7-7L14 2')}
    <div class="assistant-sheet-options">
      ${sheetLinked ? html`<button type="button" data-act="assistant-sheet">Use linked Google Sheet</button>` : ''}
      <details${state.table ? ' open' : ''}><summary>Paste rows or a Sheets link</summary>
        <form class="assistant-form" data-act="assistant-table">
          <textarea aria-label="Rows with column headers or a Sheets link" name="table" rows="3" maxlength="60000" data-input="assistant-table-edit" placeholder="Paste rows with column headers or a Google Sheets link">${state.table}</textarea>
          <button type="submit">Review rows ${arrow}</button>
        </form>
      </details>
    </div>
  </div>`;
}

export function xlsxPicker(choice) {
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

export function bindAttachmentEvents(sheet, { ready, importFiles }) {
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
}

export function createAttachmentActions({ ready, active, getState, paint, request, explain, formValue }) {
  async function importFiles(files) {
    if (!ready()) return;
    const current = getState();
    if (current.xlsxChoice) {
      current.xlsxChoice = null;
      paint();
    }
    if (files.length > 1) {
      current.error = 'Upload one schedule at a time.';
      paint();
      return;
    }
    const file = files[0];
    if (!file) return;
    if (/\.xlsx$/i.test(file.name)) {
      const snapshot = getState();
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
          document.querySelector('#schedule-assistant-dialog .assistant-xlsx-picker select')?.focus({ preventScroll: true });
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
      return;
    }
    if (/\.(csv|tsv)$/i.test(file.name)) {
      return request('table', async () => {
        if (file.size > 180_000) throw new SpreadsheetImportError('Choose a CSV or TSV under 60,000 characters.');
        const source = await file.text();
        if (source.length > 60_000) throw new SpreadsheetImportError('Choose a CSV or TSV under 60,000 characters.');
        return { source, sourceName: file.name };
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

  function cancelWorkbook() {
    getState().xlsxChoice = null;
    paint();
  }

  async function importWorksheet(form) {
    const choice = getState().xlsxChoice;
    const sheetName = formValue(form, 'sheet');
    const snapshot = getState();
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
  }

  return { importFiles, cancelWorkbook, importWorksheet };
}
