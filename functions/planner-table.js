'use strict';

/* Turn a pasted range or worksheet into rows for review. No network or database access. */
const permissions = require('./permissions');
const { DUTY_NAMES } = require('./names');
const { parseCSV } = require('./sheet-lib');
const { isCalendarDate } = require('./time');
const { refusal } = require('./refusals');

const MAX_ROWS = 120;
const MAX_DUTY_ROWS = 300; // a full month for every department
const MAX_TABLE = 60_000;

const clean = value => typeof value === 'string' ? value.trim() : '';
const key = value => clean(value).toLowerCase().replace(/\s+/g, ' ');
const dashCell = value => /^[-–—−]+$/.test(clean(value));
const scopeMonth = value => /^20\d\d-(0[1-9]|1[0-2])$/.test(clean(value));

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/* "Sat, Jan 2", "January 2, 2027" and "2-Jan-27" as 1/2 or 1/2/2027. */
function numericDate(text) {
  const plain = text.replace(/^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*[.,]?\s+/i, '');
  const words = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d\d))?$/i.exec(plain);
  const dayFirst = words ? null : /^(\d{1,2})[\s-]([a-z]{3,9})\.?(?:[\s,-]+(20\d\d|\d\d))?$/i.exec(plain);
  const [name, day, year] = words ? words.slice(1) : dayFirst ? [dayFirst[2], dayFirst[1], dayFirst[3]] : [];
  const month = name ? MONTHS.findIndex(full => full.startsWith(name.toLowerCase())) + 1 : 0;
  return month ? month + '/' + day + (year ? '/' + year : '') : text;
}

function calendarDate(value, selectedMonth) {
  const source = numericDate(clean(value).replace(/^(?:third day|sabbath day)\s+/i, '')
    .replace(/\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/i, ''));
  const text = /^20\d\d-\d\d-\d\d$/.test(source) ? source : source.replace(/[.-]/g, '/');
  const us = /^(\d{1,2})\/(\d{1,2})(?:\/(20\d\d|\d\d))?$/.exec(text);
  const year = us?.[3] ? (us[3].length === 2 ? '20' + us[3] : us[3])
    : us && selectedMonth && us[1].padStart(2, '0') === selectedMonth.slice(5, 7) ? selectedMonth.slice(0, 4) : '';
  const iso = us && year ? [year, us[1].padStart(2, '0'), us[2].padStart(2, '0')].join('-') : text;
  return iso.startsWith('20') && isCalendarDate(iso) ? iso : '';
}

/* The month of a date written without a year ("1/2"), as the next time it comes
   (or the last few weeks): in December, 1/2 is next January. '' otherwise. */
function monthWithoutYear(value, today) {
  const now = Number(today.slice(0, 4));
  for (const year of [now - 1, now, now + 1]) {
    for (let month = 1; month <= 12; month++) {
      const scope = year + '-' + String(month).padStart(2, '0');
      const date = calendarDate(value, scope);
      if (!date || date.slice(0, 7) !== scope) continue;
      // A date with its own year reads the same in any month's scope.
      if (calendarDate(value)) return '';
      if (Date.parse(date) >= Date.parse(today) - 31 * 86_400_000) return scope;
    }
  }
  return '';
}

const realDuties = Object.values(permissions.DEPARTMENT_DUTIES).flat();
const dutyByLabel = new Map(realDuties.map(duty => [key(duty), duty]));
for (const [duty, name] of Object.entries(DUTY_NAMES)) dutyByLabel.set(key(name), duty);
// "Parking 1", "Parking#1" and "Parking # 1" are Parking #1. A number the
// department does not have, or none, stays unmatched; the app offers a guess
// for it (app/lib/import-guess.js), which the leader checks.
for (const duty of realDuties) {
  const numbered = /^(.+) #(\d+)$/.exec(duty);
  if (numbered) [' ', '#', ' # '].forEach(form => dutyByLabel.set(key(numbered[1] + form + numbered[2]), duty));
}
dutyByLabel.set('ushers #1', 'Usher #1');
dutyByLabel.set('ushers 1', 'Usher #1');
dutyByLabel.set('ushers #2', 'Usher #2');
dutyByLabel.set('ushers 2', 'Usher #2');
const serviceKey = value => {
  const label = key(value).replace(/\s*[-–]\s*/g, ' ')
    .replace(/^(?:sabbath day|third day)\s*(?:\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\s*)?(?:[·,|–—-]\s*)?/, '')
    .replace(/\s+service$/, '').trim();
  return ({ m: 'morning', a: 'afternoon', e: 'evening' })[label] || label;
};

const MONTH_INDEX = new Map(MONTHS.map((name, index) => [name, String(index + 1).padStart(2, '0')]));

function monthFromTitle(value) {
  const match = /\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+(20\d\d)\b/i.exec(String(value || ''));
  return match ? match[2] + '-' + MONTH_INDEX.get(match[1].toLowerCase()) : '';
}

function songItem(cells, indices, previousDate, month, rowIndex) {
  const rawDate = clean(cells[indices.date]);
  const sourceDate = rawDate || previousDate;
  const sourceService = clean(cells[indices.service]);
  const number = clean(cells[indices.number]);
  const title = clean(cells[indices.title]);
  if (!sourceDate && !sourceService && !number && !title) return null;
  const date = calendarDate(sourceDate, month);
  const service = ({ m: 'Morning', a: 'Afternoon', e: 'Evening' })[key(sourceService)] || sourceService;
  return { date, service, songNumber: number, songTitle: title, sourceDate: rawDate, sourceService, source: {
    date: rawDate, mergedDate: rawDate ? '' : sourceDate, service: sourceService, songNumber: number, songTitle: title, row: rowIndex + 1
  } };
}

function parseDelimitedDocument(source, context = {}) {
  const sourceObject = source && typeof source === 'object' ? source : null;
  const raw = sourceObject ? sourceObject.text ?? sourceObject.content ?? sourceObject.data : source;
  // Trimming a whole TSV would shift a header with an empty first column.
  const text = typeof raw === 'string' ? raw.replace(/^\uFEFF/, '') : '';
  if (!text.trim() || text.length > MAX_TABLE) throw refusal('invalid-argument', 'invalid-table', 'Use a CSV or a pasted sheet range up to 60,000 characters.');

  // A tab inside a quoted CSV cell is data. Paired double quotes toggle twice.
  let delimiter = ',';
  let inQuotes = false;
  for (const character of text) {
    if (character === '"') inQuotes = !inQuotes;
    else if (!inQuotes && character === '\t') delimiter = '\t';
  }
  if (inQuotes) throw refusal('invalid-argument', 'invalid-table', 'A quoted cell is incomplete. Copy the full range and try again.');
  const parsed = parseCSV(text, delimiter).map(row => row.map(cell => cell.trim())).filter(row => row.some(Boolean));
  const dateHeaders = ['date', 'service date', 'day'];
  const serviceHeaders = ['service', 'service time', 'time of day', 'period', 'time'];
  const headIndex = parsed.slice(0, 20).findIndex(row => row.map(key).some(label => dateHeaders.includes(label)) && row.map(key).some(label => serviceHeaders.includes(label)));
  const firstHeaderlessData = parsed.findIndex(cells => clean(cells[0]) &&
    ['morning', 'afternoon', 'evening'].includes(serviceKey(cells[1])));
  const preambleEnd = headIndex >= 0 ? headIndex : firstHeaderlessData >= 0 ? firstHeaderlessData : parsed.length;
  const explicitMonth = context.sheetName ? monthFromTitle(context.sheetName) : '';
  const bannerMonth = parsed.slice(0, preambleEnd).flat().map(monthFromTitle).find(Boolean) || '';
  const suppliedSourceMonth = context.sourceScopeMonth || context.source?.scope?.month || sourceObject?.scope?.month || '';
  const declaredSourceMonth = bannerMonth || explicitMonth || monthFromTitle(context.sourceName || '') ||
    (scopeMonth(suppliedSourceMonth) ? suppliedSourceMonth : '');
  let sourceMonth = declaredSourceMonth || context.selectedMonth || '';
  const header = headIndex === -1 ? [] : parsed[headIndex].map(key);
  const body = parsed.slice(headIndex + 1);
  const column = aliases => header.flatMap((label, index) => aliases.includes(label) ? [index] : []);
  const dateColumns = column(dateHeaders);
  const serviceColumns = column(serviceHeaders);
  if (dateColumns.length > 1 || serviceColumns.length > 1) {
    throw refusal('invalid-argument', 'ambiguous-table', 'This sheet has more than one date or service column. Keep one clear date column and one service-period column.');
  }
  const date = dateColumns[0] ?? -1;
  // Dates without a year, none in the month on screen: read them in their own month.
  if (!declaredSourceMonth && context.today) {
    const dates = body.map(cells => clean(cells[Math.max(date, 0)])).filter(Boolean);
    if (!dates.some(value => calendarDate(value, sourceMonth))) {
      sourceMonth = dates.map(value => monthWithoutYear(value, context.today)).find(Boolean) || sourceMonth;
    }
  }
  const service = serviceColumns[0] ?? -1;
  const songNumberColumns = column(['song', 'song number', 'song no', 'song no.', 'song #', 'number', 'no.', 'hymn', 'hymn number', 'hymn #']);
  const songTitleColumns = column(['title', 'song title', 'selection', 'song selection']);
  if (songNumberColumns.length > 1 || songTitleColumns.length > 1) {
    throw refusal('invalid-argument', 'ambiguous-table', 'This sheet has more than one song number or title column. Keep one of each.');
  }
  const songNumber = songNumberColumns[0] ?? -1;
  const songTitle = songTitleColumns[0] ?? -1;
  if (date >= 0 && service >= 0 && songNumber >= 0 && songTitle >= 0) {
    let previousDate = '';
    const items = [];
    body.forEach((cells, index) => {
      const rawDate = clean(cells[date]);
      if (rawDate) previousDate = calendarDate(rawDate, sourceMonth) ? rawDate : '';
      const item = songItem(cells, { date, service, number: songNumber, title: songTitle }, previousDate, sourceMonth, headIndex + index + 1);
      if (item) items.push(item);
    });
    if (items.length > MAX_ROWS) throw refusal('invalid-argument', 'too-many-rows', 'Import up to 120 song rows at a time. Select a smaller range.');
    return { documentType: 'songs', documentNote: 'Song selections are ready to review separately from member duties.', rows: [], items };
  }

  // Common calendar export without headers: Date | M/A/E | Song No. | Title.
  // Month banners such as "December 2026" provide the year for dates like 12/1.
  const headerLooksLikeDuty = header.includes('duty') || header.some(label => dutyByLabel.has(label));
  const headerless = headerLooksLikeDuty ? -1 : parsed.findIndex(cells =>
    calendarDate(cells[0], sourceMonth) && /^[mae]$/i.test(clean(cells[1])));
  if (headerless >= 0) {
    let previousDate = '';
    const items = [];
    for (let index = headerless; index < parsed.length; index++) {
      const cells = parsed[index];
      if (clean(cells[0])) previousDate = calendarDate(clean(cells[0]), sourceMonth) ? clean(cells[0]) : '';
      if (!/^[mae]$/i.test(clean(cells[1] || ''))) continue;
      const item = songItem(cells, { date: 0, service: 1, number: 2, title: 3 }, previousDate, sourceMonth, index);
      if (item) items.push(item);
    }
    if (items.length > MAX_ROWS) throw refusal('invalid-argument', 'too-many-rows', 'Import up to 120 song rows at a time. Select a smaller range.');
    return { documentType: 'songs', documentNote: 'Song selections are ready to review separately from member duties.', rows: [], items };
  }

  const dutyColumns = column(['duty', 'role', 'position']);
  const memberColumns = column(['member', 'member name', 'name', 'assigned to', 'volunteer']);
  if (dutyColumns.length > 1 || memberColumns.length > 1) {
    throw refusal('invalid-argument', 'ambiguous-table', 'This sheet has more than one duty or member column. Keep one clear column for each.');
  }
  const duty = dutyColumns[0] ?? -1;
  const member = memberColumns[0] ?? -1;
  const wide = header.flatMap((label, index) => {
    if (index === date || index === service || !label) return [];
    return [[dutyByLabel.get(label) || clean(parsed[headIndex][index]), index]];
  });
  const long = duty !== -1 && member !== -1;
  // Two columns both headed "Parking" are two people to place. Two for one exact
  // duty are not clear.
  const exact = wide.map(([name]) => name).filter(name => realDuties.includes(name));
  if (!long && new Set(exact).size !== exact.length) {
    throw refusal('invalid-argument', 'ambiguous-table', 'This sheet repeats a duty column. Keep one column per duty.');
  }
  if (date < 0 || service < 0 || (!long && !wide.length)) {
    throw refusal('invalid-argument', 'invalid-table', 'Include Date, Service, Duty and Member headers, use one named column per duty, or provide a song calendar with Date, Service, Song Number and Title.');
  }
  let previousDate = '';
  const rows = body.flatMap((cells, rowIndex) => {
    const rawDate = clean(cells[date]);
    const rawService = clean(cells[service]);
    // An unreadable date still covers its merged rows, so all of them show it.
    if (rawDate) previousDate = rawDate;
    let resolvedDate = rawDate || previousDate;
    // Some exports visually center the Sabbath date on the afternoon row:
    // Tuesday evening, blank Saturday morning, explicit Saturday afternoon,
    // blank Saturday evening. Only use that forward anchor for this exact pattern.
    if (!rawDate && serviceKey(rawService) === 'morning') {
      const prior = body[rowIndex - 1];
      const next = body[rowIndex + 1];
      const priorDate = prior && calendarDate(clean(prior[date]) || previousDate, sourceMonth);
      const nextRawDate = next && clean(next[date]);
      const nextDate = nextRawDate && calendarDate(nextRawDate, sourceMonth);
      const priorIsThirdDayEvening = prior && serviceKey(clean(prior[service])) === 'evening' &&
        /third\s*day/i.test(clean(prior[date]));
      const priorHasExplicitDate = prior && !!clean(prior[date]);
      const nextIsSaturdayAfternoon = next && serviceKey(clean(next[service])) === 'afternoon' &&
        nextDate && new Date(nextDate + 'T00:00:00Z').getUTCDay() === 6;
      const priorWeekday = priorDate ? new Date(priorDate + 'T00:00:00Z').getUTCDay() : -1;
      if (priorIsThirdDayEvening && priorHasExplicitDate && priorWeekday === 2 && nextIsSaturdayAfternoon) {
        resolvedDate = nextRawDate;
      }
    }
    const slot = { date: calendarDate(resolvedDate, sourceMonth) || (declaredSourceMonth ? '' : resolvedDate), service: rawService };
    const source = { date: resolvedDate, rawDate, mergedDate: rawDate ? '' : resolvedDate, service: rawService, row: headIndex + rowIndex + 2 };
    if (long) {
      const memberName = clean(cells[member]);
      if (dashCell(memberName)) return [];
      const sourceDuty = clean(cells[duty]);
      return [{ ...slot, duty: sourceDuty, memberName, sourceDate: rawDate || resolvedDate, sourceService: rawService,
        sourceDuty, sourceName: memberName, source: { ...source, duty: sourceDuty, memberName } }];
    }
    return wide.filter(([, column]) => cells[column] && !dashCell(cells[column])).map(([name, column]) => ({ ...slot,
      duty: name, memberName: clean(cells[column]), sourceDate: rawDate || resolvedDate, sourceService: rawService,
      sourceDuty: name, sourceName: clean(cells[column]), source: { ...source, duty: name, memberName: clean(cells[column]) }
    }));
  });
  if (rows.length > MAX_DUTY_ROWS) throw refusal('invalid-argument', 'too-many-rows', 'Import up to ' + MAX_DUTY_ROWS + ' assignments at a time. Select a smaller range.');
  return { documentType: 'duties', documentNote: '', rows, items: [] };
}

function delimitedRows(source) { return parseDelimitedDocument(source).rows; }

module.exports = {
  MAX_ROWS, MAX_DUTY_ROWS, MAX_TABLE, clean, key, dashCell, scopeMonth, calendarDate, monthWithoutYear, realDuties, dutyByLabel,
  serviceKey, parseDelimitedDocument, delimitedRows
};
