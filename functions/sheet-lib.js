'use strict';

/* Pure parsing and merge planning for the server's Sheet import. */
const { DEPARTMENT_DUTIES } = require('./permissions-data.js');
const { serviceId, isCalendarDate } = require('./time.js');

const CATEGORIES = Object.entries(DEPARTMENT_DUTIES).map(([name, duties]) => ({ name, duties }));

const DEFAULT_SHEET_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vSi0PRu7yJ9wbRn612zWq7rpInps6vWBcU7O9uHCp9W18sOCCF2U2ALS5EOo8hWrTSYXAfGmqiKYkaF/pub?gid=453135143&single=true&output=csv';

function pad(n) { return (n < 10 ? '0' : '') + n; }

/* Test a month and day against each candidate year before constructing
   local dates for the weekday and distance calculations. */
function validParts(year, monthIndex, day) {
  return Number.isInteger(monthIndex) && Number.isInteger(day) &&
    isCalendarDate(year + '-' + pad(monthIndex + 1) + '-' + pad(day));
}

function isValidMonthDay(month, day) {
  // Use a leap year here so February 29 remains a valid sheet date. The
  // candidate year is checked separately by inferYearISO().
  return validParts(2000, month, day);
}

function svcId(svc) {
  return serviceId(svc.date, svc.service);
}

/* CSV and tab-separated values, including quoted fields and line breaks. */
function parseCSV(text, separator = ',') {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const s = String(text == null ? '' : text);
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQuotes) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === separator) {
      row.push(field); field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field); field = '';
      rows.push(row); row = [];
    } else {
      field += c;
    }
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

function validDutySet() {
  const set = {};
  CATEGORIES.forEach(cat => cat.duties.forEach(duty => { set[duty] = true; }));
  return set;
}

const SHEET_MONTHS = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11
};

const SHEET_WEEKDAYS = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function weekdayOf(word) {
  const value = SHEET_WEEKDAYS[String(word || '').slice(0, 3).toLowerCase()];
  return value == null ? null : value;
}

/* "Sat, May 02", "Sat May 02" or "May 02" -> { month, day, weekday }, the
   weekday (0 Sunday to 6 Saturday) null when the cell has none. */
function parseSheetDate(raw) {
  if (!raw) return null;
  // A weekday prefix is optional. Take it off only when it has a comma, so
  // the valid no-weekday form "May 02" is not mistaken for a weekday prefix.
  let cleaned = String(raw).trim();
  let weekdayWord = '';
  const comma = cleaned.match(/^([a-z]+),\s*(.*)$/i);
  if (comma) { weekdayWord = comma[1]; cleaned = comma[2]; }
  const parts = cleaned.split(/\s+/);
  // Also accept a space-only weekday prefix such as "Sat May 02". The
  // second token must be a known month, which keeps "May 02" untouched.
  if (parts.length === 3 && SHEET_MONTHS[parts[1].slice(0, 3).toLowerCase()] != null) {
    weekdayWord = parts[0];
    cleaned = parts.slice(1).join(' ');
  }
  const m = cleaned.match(/^([A-Za-z]+)\s+(\d{1,2})$/);
  if (!m) return null;
  const mon = SHEET_MONTHS[m[1].slice(0, 3).toLowerCase()];
  if (mon == null) return null;
  const day = parseInt(m[2], 10);
  if (!isValidMonthDay(mon, day)) return null;
  // Another word before the comma (a feast's name, say) is no weekday.
  const weekday = weekdayWord ? weekdayOf(weekdayWord) : null;
  return { month: mon, day: day, weekday };
}

/* The weekday a worship always falls on: Sabbath Day services are on
   Saturdays and Third Day services on Tuesdays. null for any other. */
function worshipWeekday(worship) {
  const value = String(worship || '').trim().toLowerCase();
  if (/^sabbath/.test(value)) return 6;
  if (/^third day/.test(value)) return 2;
  return null;
}

/* The year of a month and day with no year: last year, this year or next.
   A weekday decides it (only one of the three falls on that weekday), so a
   row from January read in October stays in this January, and next year's
   rows stay next year's. Without a weekday, the closest of the three. null
   when no year fits. */
function inferYearISO(month, day, today, weekday = null) {
  if (!isValidMonthDay(month, day)) return null;
  const base = today && typeof today.getTime === 'function' && !Number.isNaN(today.getTime())
    ? today : new Date();
  const y0 = base.getFullYear();
  const nowT = base.getTime();
  let best = null, bestDiff = Infinity;
  [y0 - 1, y0, y0 + 1].forEach(y => {
    if (!validParts(y, month, day)) return;
    const d = new Date(y, month, day, 12, 0, 0);
    if (weekday != null && d.getDay() !== weekday) return;
    const diff = Math.abs(d.getTime() - nowT);
    if (diff < bestDiff) { bestDiff = diff; best = d; }
  });
  if (!best) return null;
  return best.getFullYear() + '-' + pad(best.getMonth() + 1) + '-' + pad(best.getDate());
}

function parseSheetTime(raw) {
  if (!raw) return '';
  const m = String(raw).trim().match(/^(\d{1,2}):(\d{2})\s*([AaPp])[Mm]?$/);
  if (!m) return '';
  let h = parseInt(m[1], 10);
  const min = m[2];
  if (h < 1 || h > 12 || parseInt(min, 10) > 59) return '';
  const pm = m[3].toLowerCase() === 'p';
  if (h === 12) h = 0;
  if (pm) h += 12;
  return pad(h) + ':' + min;
}

/* Turn parsed CSV rows into service objects. */
function sheetRowsToServices(rows, today) {
  const result = { services: [], members: [], warnings: [] };
  if (!rows || !rows.length) return result;
  const header = rows[0].map(h => String(h == null ? '' : h).trim().toLowerCase());
  const duplicate = ['date', 'service', 'worship', 'time', 'duty', 'member'].find(name => header.indexOf(name) !== header.lastIndexOf(name));
  if (duplicate) {
    result.warnings.push('Sheet repeats the ' + duplicate + ' column. Keep only one.');
    return result;
  }
  const col = name => header.indexOf(name);
  const iDate = col('date'), iService = col('service'), iWorship = col('worship');
  const iTime = col('time'), iDuty = col('duty'), iMember = col('member');
  if (iDate < 0 || iService < 0 || iDuty < 0 || iMember < 0) {
    result.warnings.push('Sheet is missing required columns (Date, Service, Duty, Member).');
    return result;
  }
  const valid = validDutySet();
  // Service identity is the exact inferred date plus the trimmed service
  // label. This keeps two services on one date separate and prevents duties
  // from one date or service carrying into another.
  const byKey = new Map();
  const seenRows = new Set();
  const duplicateWarnings = new Set();
  const unknownDuties = new Set();
  const membersSeen = new Set();
  const skippedDates = new Set();
  const skipDate = (rawDate, why) => {
    if (skippedDates.has(rawDate)) return;
    skippedDates.add(rawDate);
    result.warnings.push('Rows for "' + rawDate + '" were skipped: ' + why);
  };

  /* Duplicate policy: source rows are applied in order, preserving the
     existing last-row-wins behavior. A duplicate is warned once per exact
     date/service/duty key, including when the later row is blank. The warning
     makes the ambiguity visible while keeping the result deterministic for a
     given CSV. */
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const cell = i => (i >= 0 && i < row.length ? String(row[i] == null ? '' : row[i]).trim() : '');
    const rawDate = cell(iDate), serviceLabel = cell(iService);
    const duty = cell(iDuty);
    // Sanitize the member name from the multi-editor sheet: strip control
    // chars (incl. CR/LF that could inject into the .ics feed) and cap length.
    const member = cell(iMember).replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
    // A blank Member cell in an otherwise-valid duty row is an explicit
    // "clear this duty" (planMerge writes '' over the old name). Date/Service/
    // Duty are still required. A *deleted* row leaves the slot untouched.
    if (!rawDate || !serviceLabel || !duty) continue;
    const md = parseSheetDate(rawDate);
    if (!md) continue;
    const worshipDay = worshipWeekday(iWorship >= 0 ? cell(iWorship) : '');
    if (md.weekday != null && worshipDay != null && md.weekday !== worshipDay) {
      skipDate(rawDate, cell(iWorship) + ' is on a ' + WEEKDAY_NAMES[worshipDay] + '.');
      continue;
    }
    const weekday = md.weekday != null ? md.weekday : worshipDay;
    const iso = inferYearISO(md.month, md.day, today, weekday);
    if (!iso) {
      skipDate(rawDate, 'it is not a ' + WEEKDAY_NAMES[weekday] + ' last year, this year or next year.');
      continue;
    }
    const isChoirSong = duty === 'Choir Song';
    if (!isChoirSong && !valid[duty]) {
      if (!unknownDuties.has(duty)) {
        unknownDuties.add(duty);
        result.warnings.push('Unknown duty in sheet: "' + duty + '"');
      }
      continue;
    }
    const serviceKey = JSON.stringify([iso, serviceLabel]);
    const rowKey = JSON.stringify([iso, serviceLabel, duty]);
    if (seenRows.has(rowKey) && !duplicateWarnings.has(rowKey)) {
      duplicateWarnings.add(rowKey);
      result.warnings.push('Duplicate sheet row for ' + iso + ' / ' + serviceLabel + ' / ' + duty + '; later row wins.');
    }
    seenRows.add(rowKey);
    let svc = byKey.get(serviceKey);
    if (!svc) {
      svc = {
        date: iso,
        service: serviceLabel,
        worship: iWorship >= 0 ? cell(iWorship) : '',
        time: parseSheetTime(cell(iTime)),
        assignments: {},
        choirSong: '',
        _sheetChoirSongSeen: false
      };
      byKey.set(serviceKey, svc);
      result.services.push(svc);
    }
    if (isChoirSong) {
      svc._sheetChoirSongSeen = true;
      svc.choirSong = member; // an explicit blank row clears a stale song
      continue;
    }
    svc.assignments[duty] = member; // '' explicitly clears the slot
    if (member) membersSeen.add(member);
  }
  // Keep every non-empty assignment name found in the sheet, including a
  // name later replaced by a duplicate row. The app's member roster is
  // cumulative, while the assignment itself follows the duplicate policy.
  result.members = Array.from(membersSeen).sort();
  return result;
}

/* A title is one letter and then a dot, comma or space, as in the app
   (app/lib/names.js). */
const nameParts = name => {
  const match = /^([A-Za-z])(?:[.,]\s*|\s+)(.+)$/.exec(String(name || '').trim());
  return { titled: !!match, rest: match ? match[2] : String(name || '').trim() };
};
const plain = value => value.normalize('NFC').replace(/[.,]+$/, '').toLowerCase();

/* A Sheet name without its title ("Ansel" for "B. Ansel") is never a new
   member. It is the one titled member with that first name (or, for more
   than one word, that whole name). A name already on the member list as it
   is, with no titled member to fit, stays. Otherwise the duty is left out,
   so the app keeps what it has, and the warning says where. `_cell` keeps
   what the Sheet says for each of these duties, so the import can tell an
   unchanged cell from a corrected one. Changes the services in place;
   returns the warnings. */
function resolveUntitled(services, members) {
  const listed = new Map(members.map(name => [plain(name), name]));
  const titled = Array.from(new Set(members)).map(name => ({ name, ...nameParts(name) })).filter(item => item.titled);
  const warnings = [];
  services.forEach(service => Object.entries(service.assignments || {}).forEach(([duty, name]) => {
    if (!name || nameParts(name).titled) return;
    const wanted = plain(name);
    const oneWord = !/\s/.test(wanted);
    const fits = titled.filter(item => plain(oneWord ? item.rest.split(' ')[0] : item.rest) === wanted);
    const match = fits.length === 1 ? fits[0].name : fits.length ? '' : listed.get(wanted);
    if (match === name) return;
    (service._cell ||= {})[duty] = name;
    if (match) {
      service.assignments[duty] = match;
    } else {
      delete service.assignments[duty];
      warnings.push('The name for ' + duty + ' on ' + service.date + ' ' + service.service + ' has no title and '
        + (fits.length ? 'fits more than one member' : 'fits no member') + '. It was not used: write the title in the Sheet.');
    }
  }));
  return warnings;
}

/* Merge policy, mirroring the app's mergeSheetServices: new services are
   created whole; existing ones change field-by-field, and only duties the
   sheet mentions are touched (in-app-only duties are preserved). An update
   names only the duties that changed, so a merge write leaves every other
   duty as it is in the app at that moment, even one changed while the
   import ran. With patchTime false an existing service keeps its time: the
   Sheet only has each label's usual time, so it would undo a time set in the
   app. Instead of writing, returns { creates: [{id, svc}], updates:
   [{id, patch}] } so the caller controls Firestore I/O and can count
   zero-write runs.

   A duty changed in the app stays changed: each service keeps what the Sheet
   said for each duty at the last import (`sheetSeen`), and the Sheet's name
   replaces the app's only when the Sheet's cell changed since then. A
   service imported for the first time has nothing to compare with, so the
   Sheet wins once, as it always did. `canonical` puts a remembered name in
   today's spelling (app/nameMap). */
function planMerge(sheetServices, existingById, { patchTime = true, canonical = name => name } = {}) {
  const creates = [], updates = [];
  (Array.isArray(sheetServices) ? sheetServices : []).forEach(sheetSvc => {
    if (!sheetSvc || typeof sheetSvc !== 'object') return;
    const id = svcId(sheetSvc);
    const existing = (existingById || {})[id];
    if (!existing) {
      creates.push({
        id: id,
        svc: {
          date: sheetSvc.date,
          time: sheetSvc.time || '',
          service: sheetSvc.service,
          worship: sheetSvc.worship || '',
          choirSong: sheetSvc.choirSong || '',
          assignments: Object.assign({}, sheetSvc.assignments),
          sheetSeen: Object.assign({}, sheetSvc.assignments, sheetSvc._cell)
        }
      });
      return;
    }
    const patch = {};
    if (patchTime && sheetSvc.time && existing.time !== sheetSvc.time) patch.time = sheetSvc.time;
    if (sheetSvc.worship && existing.worship !== sheetSvc.worship) patch.worship = sheetSvc.worship;
    // A Choir Song row is authoritative for this exact date/service. Its
    // presence marker lets a blank row clear a stale synced song, while a
    // service with no Choir Song row preserves a manual-only value.
    const choirSongSeen = sheetSvc._sheetChoirSongSeen === true
      || (!Object.prototype.hasOwnProperty.call(sheetSvc, '_sheetChoirSongSeen') && Boolean(sheetSvc.choirSong));
    if (choirSongSeen && existing.choirSong !== sheetSvc.choirSong) {
      patch.choirSong = sheetSvc.choirSong;
    }
    const existingAssignments = existing.assignments || {};
    const seen = existing.sheetSeen && typeof existing.sheetSeen === 'object' ? existing.sheetSeen : {};
    const changedAssignments = {};
    const seenNow = {};
    Object.keys(sheetSvc.assignments || {}).forEach(duty => {
      const sheetName = sheetSvc.assignments[duty];
      // In today's spelling, so a name fixed since then is not a change.
      const before = Object.prototype.hasOwnProperty.call(seen, duty) ? canonical(seen[duty]) : undefined;
      // What the cell itself says: a name without its title, say.
      const cell = (sheetSvc._cell || {})[duty] || sheetName;
      if (before !== cell) seenNow[duty] = cell;
      if (existingAssignments[duty] === sheetName) return;
      if (before === cell) return; // changed in the app since the Sheet said so
      changedAssignments[duty] = sheetName;
    });
    // A name that was not used changes nothing, but it is what the Sheet says
    // now: should it fit someone later, a change made in the app stays.
    Object.entries(sheetSvc._cell || {}).forEach(([duty, cell]) => {
      if (Object.prototype.hasOwnProperty.call(sheetSvc.assignments || {}, duty)) return;
      if (!Object.prototype.hasOwnProperty.call(seen, duty) || canonical(seen[duty]) !== cell) seenNow[duty] = cell;
    });
    // A blank grid cell clears nothing, but it is what the Sheet says now.
    (Array.isArray(sheetSvc._blank) ? sheetSvc._blank : []).forEach(duty => {
      if (Object.prototype.hasOwnProperty.call(seen, duty) && seen[duty] !== '') seenNow[duty] = '';
    });
    if (Object.keys(changedAssignments).length) patch.assignments = changedAssignments;
    if (Object.keys(seenNow).length) patch.sheetSeen = seenNow;
    if (Object.keys(patch).length) updates.push({ id: id, patch: patch });
  });
  return { creates: creates, updates: updates };
}

module.exports = {
  CATEGORIES, DEFAULT_SHEET_URL,
  parseCSV, parseSheetDate, inferYearISO, parseSheetTime,
  sheetRowsToServices, resolveUntitled, planMerge, svcId
};
