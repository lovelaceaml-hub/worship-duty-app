export const MAX_TABLE_CHARS = 60_000;
export const MAX_COMPRESSED_BYTES = 4 * 1024 * 1024;
const MAX_EXPANDED_BYTES = 12 * 1024 * 1024;
const MAX_CELLS = 12000;
const MAX_POPULATED_ROWS = 240;
const MAX_SHEET_ROWS = 500;
const MAX_COLUMNS = 256;
const MAX_MERGES = 1000;

export class SpreadsheetImportError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SpreadsheetImportError';
  }
}

export function googleSheetFromUrl(value) {
  try {
    const url = new URL(String(value || '').trim());
    if (url.protocol !== 'https:' || url.hostname !== 'docs.google.com' || url.username || url.password) return null;
    const match = /^\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})\/(?:edit|view|copy|export)(?:\/|$)/.exec(url.pathname);
    if (!match) return null;
    const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
    const gidValue = url.searchParams.get('gid') ?? hash.get('gid');
    if (gidValue !== null && !/^\d{1,12}$/.test(gidValue)) return null;
    return { sheetId: match[1], gid: gidValue };
  } catch {
    return null;
  }
}

export const googleSheetIdFromUrl = value => googleSheetFromUrl(value)?.sheetId || null;

function safePath(path) {
  return !path.startsWith('/') && !path.split('/').some(segment => segment === '..');
}

async function inflate(bytes, size, remainingBytes) {
  if (size > MAX_EXPANDED_BYTES || size > remainingBytes) throw new SpreadsheetImportError('This workbook expands beyond the import size limit.');
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > size || total > remainingBytes || total > MAX_EXPANDED_BYTES) {
        await reader.cancel();
        throw new SpreadsheetImportError('This workbook expands beyond the import size limit.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (total !== size) throw new SpreadsheetImportError('This workbook has a damaged ZIP entry.');
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
  return result.buffer;
}

async function workbookEntries(buffer) {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength > MAX_COMPRESSED_BYTES || buffer.byteLength < 22) {
    throw new SpreadsheetImportError('Choose an Excel workbook under 4 MB.');
  }
  const view = new DataView(buffer);
  const decoder = new TextDecoder();
  let end = -1;
  for (let offset = buffer.byteLength - 22; offset >= Math.max(0, buffer.byteLength - 65557); offset--) {
    if (view.getUint32(offset, true) === 0x06054b50) { end = offset; break; }
  }
  if (end < 0) throw new SpreadsheetImportError('This file is not a valid .xlsx workbook.');
  if (view.getUint16(end + 4, true) !== 0 || view.getUint16(end + 6, true) !== 0 || view.getUint16(end + 8, true) !== view.getUint16(end + 10, true)) throw new SpreadsheetImportError('This workbook uses an unsupported split ZIP archive.');
  const count = view.getUint16(end + 10, true);
  const directorySize = view.getUint32(end + 12, true);
  const directoryOffset = view.getUint32(end + 16, true);
  if (count > 500 || directoryOffset + directorySize > end) throw new SpreadsheetImportError('This workbook has an invalid ZIP directory.');
  const entries = new Map();
  let offset = directoryOffset;
  let expandedTotal = 0;
  for (let index = 0; index < count; index++) {
    if (offset + 46 > directoryOffset + directorySize) throw new SpreadsheetImportError('This workbook has an invalid ZIP directory.');
    if (view.getUint32(offset, true) !== 0x02014b50) throw new SpreadsheetImportError('This workbook has an invalid ZIP entry.');
    const flags = view.getUint16(offset + 8, true);
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const expandedSize = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const directoryEnd = directoryOffset + directorySize;
    if (offset + 46 + nameLength + extraLength + commentLength > directoryEnd) throw new SpreadsheetImportError('This workbook has an invalid ZIP directory.');
    const name = decoder.decode(new Uint8Array(buffer, offset + 46, nameLength));
    offset += 46 + nameLength + extraLength + commentLength;
    if (!safePath(name)) throw new SpreadsheetImportError('This workbook contains an unsafe file path.');
    if (name.endsWith('/') || !['xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/sharedStrings.xml', 'xl/styles.xml'].includes(name) && !/^xl\/worksheets\/[^/]+\.xml$/.test(name)) continue;
    if (flags & 1 || ![0, 8].includes(method) || expandedSize > MAX_EXPANDED_BYTES || compressedSize > MAX_COMPRESSED_BYTES) {
      throw new SpreadsheetImportError('This workbook uses an unsupported or oversized ZIP entry.');
    }
    expandedTotal += expandedSize;
    if (expandedTotal > MAX_EXPANDED_BYTES) throw new SpreadsheetImportError('This workbook expands beyond the import size limit.');
    if (localOffset + 30 > directoryOffset || view.getUint32(localOffset, true) !== 0x04034b50) throw new SpreadsheetImportError('This workbook has a damaged ZIP entry.');
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    if (localOffset + 30 + localNameLength + localExtraLength > directoryOffset) throw new SpreadsheetImportError('This workbook has a damaged ZIP entry.');
    const localName = decoder.decode(new Uint8Array(buffer, localOffset + 30, localNameLength));
    const dataOffset = localOffset + 30 + localNameLength + localExtraLength;
    if (localName !== name || dataOffset + compressedSize > directoryOffset) throw new SpreadsheetImportError('This workbook has a damaged ZIP entry.');
    if (method === 0 && compressedSize !== expandedSize) throw new SpreadsheetImportError('This workbook has inconsistent ZIP sizes.');
    const bytes = new Uint8Array(buffer, dataOffset, compressedSize);
    const content = method === 0 ? bytes.slice().buffer : await inflate(bytes, expandedSize, MAX_EXPANDED_BYTES - expandedTotal + expandedSize);
    entries.set(name, decoder.decode(content));
  }
  return entries;
}

function xml(text) {
  const document = new DOMParser().parseFromString(text, 'application/xml');
  if (document.querySelector('parsererror')) throw new SpreadsheetImportError('This workbook contains invalid spreadsheet XML.');
  return document;
}

const colIndex = reference => {
  const letters = /^[A-Z]+/.exec(reference || '')?.[0] || '';
  return [...letters].reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0) - 1;
};

function dateStyleIds(stylesText) {
  if (!stylesText) return new Set();
  const doc = xml(stylesText);
  const custom = new Map([...doc.querySelectorAll('numFmt')].map(item => [Number(item.getAttribute('numFmtId')), item.getAttribute('formatCode') || '']));
  const xfs = doc.querySelector('cellXfs');
  const builtinDates = new Set([14, 15, 16, 17, 22, 27, 30, 36, 50, 57]);
  return new Set([...(xfs?.children || [])].flatMap((xf, index) => {
    const id = Number(xf.getAttribute('numFmtId'));
    const code = (custom.get(id) || '').replace(/"[^"]*"|\\.|\[[^\]]*\]/g, '').toLowerCase();
    return builtinDates.has(id) || /[dy]/.test(code) || /m/.test(code) && !/[hs]/.test(code) ? [index] : [];
  }));
}

function excelDate(serial, date1904 = false) {
  const days = Math.floor(Number(serial) - (date1904 ? 24107 : 25569));
  if (!Number.isFinite(days)) return String(serial);
  const date = new Date(days * 86400000);
  return Number.isNaN(date.getTime()) ? String(serial) : date.toISOString().slice(0, 10);
}

function cellValue(cell, shared, dateStyles, date1904) {
  const type = cell.getAttribute('t');
  if (type === 'inlineStr') return [...cell.querySelectorAll('is t')].map(item => item.textContent).join('');
  const value = cell.querySelector('v')?.textContent || '';
  if (type === 's') return shared[Number(value)] || '';
  if (type === 'b') return value === '1' ? 'TRUE' : 'FALSE';
  if (type === 'str' || type === 'e') return value;
  const styleId = cell.hasAttribute('s') ? Number(cell.getAttribute('s')) : -1;
  return dateStyles.has(styleId) && value ? excelDate(value, date1904) : value;
}

const quote = value => /[\t\r\n"]/.test(value) ? '"' + value.replace(/"/g, '""') + '"' : value;

function worksheetSource(worksheetText, shared, dateStyles, date1904) {
  const sheet = xml(worksheetText);
  const sourceRows = [...sheet.querySelectorAll('sheetData > row')];
  if (sourceRows.length > MAX_SHEET_ROWS) throw new SpreadsheetImportError('Choose a smaller Excel worksheet with up to 500 populated rows.');
  let previousRow = 0;
  const rows = sourceRows.map(row => {
    const declaredRow = Number(row.getAttribute('r'));
    const number = declaredRow || previousRow + 1;
    previousRow = number;
    const cells = new Map();
    let previousColumn = -1;
    for (const cell of row.querySelectorAll(':scope > c')) {
      const reference = cell.getAttribute('r');
      const column = reference ? colIndex(reference) : previousColumn + 1;
      previousColumn = column;
      if (column >= MAX_COLUMNS) throw new SpreadsheetImportError('Choose a worksheet with no more than 256 columns.');
      if (column >= 0) cells.set(column, cellValue(cell, shared, dateStyles, date1904));
    }
    return { number, cells };
  });
  const merges = [...sheet.querySelectorAll('mergeCell')].map(item => item.getAttribute('ref')).filter(Boolean);
  if (merges.length > MAX_MERGES) throw new SpreadsheetImportError('This worksheet has too many merged cells to import safely.');
  for (const range of merges) {
    const [start, finish] = range.split(':');
    if (!finish) continue;
    const firstRow = Number(/\d+/.exec(start)?.[0]);
    const lastRow = Number(/\d+/.exec(finish)?.[0]);
    const firstColumn = colIndex(start);
    const lastColumn = colIndex(finish);
    if (!firstRow || !lastRow || lastRow < firstRow || lastRow - firstRow > MAX_POPULATED_ROWS || firstRow > MAX_SHEET_ROWS || lastRow > MAX_SHEET_ROWS || firstColumn < 0 || lastColumn < firstColumn || lastColumn >= MAX_COLUMNS || (lastRow - firstRow + 1) * (lastColumn - firstColumn + 1) > MAX_CELLS) throw new SpreadsheetImportError('This worksheet has an oversized merged range.');
    const topRow = rows.find(row => row.number === firstRow);
    const value = topRow?.cells.get(firstColumn) || '';
    for (const row of rows) if (row.number > firstRow && row.number <= lastRow) {
      for (let column = firstColumn; column <= lastColumn; column++) {
        const existing = row.cells.get(column);
        if (existing == null || existing === '') row.cells.set(column, value);
      }
    }
  }
  const populatedRows = rows.filter(row => [...row.cells.values()].some(value => value.trim() !== ''));
  if (!populatedRows.length) throw new SpreadsheetImportError('This worksheet is empty. Choose a tab with assignments or songs.');
  if (populatedRows.length > MAX_POPULATED_ROWS) throw new SpreadsheetImportError('Select up to 240 populated rows including headings, with up to 120 assignments or song rows.');
  const maxColumn = Math.max(-1, ...populatedRows.flatMap(row => [...row.cells.keys()]));
  if (maxColumn >= MAX_COLUMNS) throw new SpreadsheetImportError('Choose a worksheet with no more than 256 columns.');
  if (rows.some(row => row.number > MAX_SHEET_ROWS)) throw new SpreadsheetImportError('Choose a smaller Excel worksheet with up to 500 populated rows.');
  if ((maxColumn + 1) * populatedRows.length > MAX_CELLS) throw new SpreadsheetImportError('This worksheet has too many cells. Choose a smaller range.');
  const source = populatedRows.map(row => Array.from({ length: maxColumn + 1 }, (_, column) => quote(row.cells.get(column) || '')).join('\t')).join('\n');
  return source;
}

export async function parseXlsx(buffer, sheetName = '') {
  if (typeof DOMParser === 'undefined' || typeof DecompressionStream === 'undefined') {
    throw new SpreadsheetImportError('Excel import requires a current browser. Save the workbook as CSV to continue.');
  }
  const entries = await workbookEntries(buffer);
  const workbookText = entries.get('xl/workbook.xml');
  const relationshipsText = entries.get('xl/_rels/workbook.xml.rels');
  if (!workbookText || !relationshipsText) throw new SpreadsheetImportError('This file is not a supported .xlsx workbook.');
  const workbook = xml(workbookText);
  const relationships = xml(relationshipsText);
  const relationById = new Map([...relationships.querySelectorAll('Relationship')].map(item => [item.getAttribute('Id'), item.getAttribute('Target')]));
  const sheets = [...workbook.querySelectorAll('sheets > sheet')];
  const visibleSheets = sheets.filter(item => !['hidden', 'veryHidden'].includes(item.getAttribute('state')));
  const sheetNames = visibleSheets.map(item => item.getAttribute('name') || 'Sheet');
  if (!sheetNames.length) throw new SpreadsheetImportError('This workbook has no visible worksheets.');
  if (sheetNames.length > 20) throw new SpreadsheetImportError('This workbook has more than 20 visible tabs. Save the schedule tab as its own workbook.');
  const visibleNames = new Set(sheetNames);
  if (visibleNames.size !== sheetNames.length) throw new SpreadsheetImportError('This workbook has duplicate tab names. Give each worksheet a unique name.');
  if (sheetName && !visibleNames.has(sheetName)) throw new SpreadsheetImportError('Choose one of the visible worksheet tabs.');
  if (sheetNames.length > 1 && !sheetName) return { sheetNames };
  const selected = visibleSheets.find(item => item.getAttribute('name') === sheetName) || visibleSheets[0];
  const target = relationById.get(selected.getAttribute('r:id'));
  if (!target || target.startsWith('http') || target.startsWith('//')) throw new SpreadsheetImportError('This workbook has an unsupported worksheet link.');
  const worksheetPath = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
  const worksheetText = entries.get(worksheetPath);
  if (!worksheetText) throw new SpreadsheetImportError('Could not read the selected visible worksheet.');
  const shared = entries.has('xl/sharedStrings.xml')
    ? [...xml(entries.get('xl/sharedStrings.xml')).querySelectorAll('si')].map(item => [...item.querySelectorAll('t')].map(text => text.textContent).join(''))
    : [];
  const dateStyles = dateStyleIds(entries.get('xl/styles.xml'));
  const date1904 = ['1', 'true'].includes(workbook.querySelector('workbookPr')?.getAttribute('date1904'));
  const source = worksheetSource(worksheetText, shared, dateStyles, date1904);
  if (source.length > MAX_TABLE_CHARS) throw new SpreadsheetImportError('This worksheet has too much data. Choose a smaller range.');
  return { source, sheetName: selected.getAttribute('name') || 'Sheet1', sheetNames };
}
