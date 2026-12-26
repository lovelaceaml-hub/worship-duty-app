import { html } from '../../html.js';
import { call } from '../../firebase.js';
import { preparePhoto } from '../../services/photo.js';
import { MAX_COMPRESSED_BYTES, MAX_TABLE_CHARS, parseXlsx, SpreadsheetImportError } from '../../services/spreadsheet.js';

export const arrow = html`<svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M5 12h13m-5-5 5 5-5 5" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function fileOption(label, id, accept, path, camera = false) {
  return html`<label class="assistant-option"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="${path}"/></svg>${label}
    <input id="${id}" type="file" aria-label="${label}"${accept ? html` accept="${accept}"` : ''} data-change="assistant-file"${camera ? ' capture="environment"' : ''}></label>`;
}

export function attachmentPanel() {
  const images = 'image/png,image/jpeg,image/webp';
  return html`<div class="assistant-attachments" id="assistant-attachments" hidden>
    ${fileOption('Camera', 'assistant-camera', images, 'M3 7h4l2-3h6l2 3h4v13H3ZM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z', true)}
    ${fileOption('Photos', 'assistant-photos', images, 'M3 4h18v16H3ZM3 17l6-6 4 4 3-3 5 5M16 8h.01')}
    ${/* No accept list: a phone greys out other files without saying why, so any file can be chosen and Little answers. */
      fileOption('Files', 'assistant-file', '', 'M8 14l8-8a3 3 0 0 1 4 4L10 20a5 5 0 0 1-7-7L14 2')}
    <p class="assistant-attach-hint">Or paste a link to a file or Google Sheet.</p>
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

const MAX_PDF_BYTES = 4 * 1024 * 1024;
const base64 = async file => {
  const url = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  return url.slice(url.indexOf(',') + 1);
};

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
        if (file.size > MAX_COMPRESSED_BYTES) throw new SpreadsheetImportError('Choose an Excel workbook under 4 MB.');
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
        if (file.size > 180_000) throw new SpreadsheetImportError('Choose a CSV or TSV up to 180 KB.');
        const source = await file.text();
        if (source.length > MAX_TABLE_CHARS) throw new SpreadsheetImportError('Choose a CSV or TSV under 60,000 characters.');
        return { source, sourceName: file.name };
      }, 'Reading the sheet file…', file.name);
    }
    if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
      return request('pdf', async () => {
        if (file.size > MAX_PDF_BYTES) throw new SpreadsheetImportError('Choose a PDF under 4 MB, or attach a screenshot of the page.');
        return { source: { mimeType: 'application/pdf', data: await base64(file) } };
      }, 'Reading the PDF…', file.name);
    }
    return request('image', async () => {
      const photo = await preparePhoto(file);
      return { source: { mimeType: photo.type, data: await base64(photo) } };
    }, 'Reading the photo…', file.name);
  }

  /* A link: the server fetches the file, then it is read like an attached one. */
  async function importLink(url) {
    const snapshot = getState();
    snapshot.busy = 'Opening the link…';
    snapshot.error = '';
    snapshot.pending = snapshot.question;
    paint();
    try {
      const { month, department } = snapshot.scope;
      const { file } = await call('plannerAssistant', { kind: 'link', month, department, url });
      if (!active(snapshot)) return;
      const bytes = Uint8Array.from(atob(file.data), character => character.charCodeAt(0));
      snapshot.busy = '';
      return importFiles([new File([bytes], file.name, { type: file.mimeType })]);
    } catch (error) {
      if (active(snapshot)) {
        snapshot.busy = '';
        snapshot.error = explain(error);
        paint();
      }
    }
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

  return { importFiles, importLink, cancelWorkbook, importWorksheet };
}
