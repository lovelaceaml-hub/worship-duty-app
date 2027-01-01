'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  inferYearISO,
  parseSheetDate,
  parseSheetTime,
  planMerge,
  resolveUntitled,
  sheetRowsToServices,
  svcId
} = require('../sheet-lib');

const HEADER = ['Month', 'Date', 'Service', 'Worship', 'Time', 'Category', 'Duty', 'Member'];
const TODAY = new Date(2026, 4, 1, 12, 0, 0);

function row(date, service, duty, member, worship = 'Sabbath', time = '9:00 AM') {
  return ['May', date, service, worship, time, '', duty, member];
}

test('keeps exact date and service identity without carrying assignments', () => {
  const parsed = sheetRowsToServices([
    HEADER,
    row('Sat, May 02', 'Morning', 'Presider', 'Alice'),
    row('Sat, May 02', 'Morning', 'Prayer of Thanks', 'Bob'),
    row('Sat, May 02', 'Evening', 'Presider', 'Carol', 'Evening', '6:00 PM'),
    row('May 09', 'Morning', 'Presider', 'Dana')
  ], TODAY);

  assert.deepEqual(parsed.services.map(service => ({
    date: service.date,
    service: service.service,
    assignments: service.assignments
  })), [
    { date: '2026-05-02', service: 'Morning', assignments: { Presider: 'Alice', 'Prayer of Thanks': 'Bob' } },
    { date: '2026-05-02', service: 'Evening', assignments: { Presider: 'Carol' } },
    { date: '2026-05-09', service: 'Morning', assignments: { Presider: 'Dana' } }
  ]);
  assert.deepEqual(parsed.members, ['Alice', 'Bob', 'Carol', 'Dana']);
  assert.deepEqual(parsed.warnings, []);
  assert.ok(parsed.services.every(service => /^\d{4}-\d{2}-\d{2}$/.test(service.date)));
});

test('accepts optional weekday prefixes, rejects impossible calendar dates, and avoids UTC date shifts', () => {
  assert.deepEqual(parseSheetDate('Sat, May 02'), { month: 4, day: 2, weekday: 6 });
  assert.deepEqual(parseSheetDate('Sat May 02'), { month: 4, day: 2, weekday: 6 });
  assert.deepEqual(parseSheetDate('May 02'), { month: 4, day: 2, weekday: null });
  assert.deepEqual(parseSheetDate('Feast, Apr 02'), { month: 3, day: 2, weekday: null }, 'a word that is no weekday is left out');
  assert.deepEqual(parseSheetDate('Passover, Apr 02'), { month: 3, day: 2, weekday: null });
  assert.equal(parseSheetDate('Feb 30'), null);
  assert.equal(parseSheetDate('Apr 31'), null);
  assert.equal(inferYearISO(4, 2, TODAY), '2026-05-02');
  assert.equal(inferYearISO(0, 2, new Date(2026, 0, 1, 23, 30, 0)), '2026-01-02');
  assert.equal(parseSheetTime('12:00 AM'), '00:00');
  assert.equal(parseSheetTime('12:00 PM'), '12:00');
  assert.equal(parseSheetTime('13:00 PM'), '');
  assert.equal(parseSheetTime('9:60 AM'), '');
});

test('treats a blank assignment as an explicit clear and preserves unmentioned duties', () => {
  const parsed = sheetRowsToServices([
    HEADER,
    row('May 02', 'Morning', 'Presider', ''),
    row('May 02', 'Morning', 'Prayer of Thanks', 'Alice'),
    row('May 02', 'Morning', 'Choir Song', '')
  ], TODAY);
  const service = parsed.services[0];
  const id = svcId(service);
  const plan = planMerge(parsed.services, {
    [id]: {
      date: service.date,
      service: service.service,
      time: service.time,
      worship: service.worship,
      choirSong: 'Old song',
      assignments: { Presider: 'Former presider', 'Prayer of Thanks': 'Former prayer', 'Usher Door': 'Keep me' }
    }
  });

  assert.equal(service.assignments.Presider, '');
  assert.equal(service.choirSong, '');
  assert.equal(service._sheetChoirSongSeen, true);
  assert.deepEqual(parsed.members, ['Alice']);
  assert.deepEqual(plan.creates, []);
  assert.deepEqual(plan.updates, [{
    id,
    patch: {
      choirSong: '',
      assignments: { Presider: '', 'Prayer of Thanks': 'Alice' },
      sheetSeen: { Presider: '', 'Prayer of Thanks': 'Alice' }
    }
  }]);
});

test('does not clear a manual choir song when the sheet has no Choir Song row', () => {
  const parsed = sheetRowsToServices([
    HEADER,
    row('May 02', 'Morning', 'Presider', 'Alice')
  ], TODAY);
  const service = parsed.services[0];
  const id = svcId(service);
  const plan = planMerge(parsed.services, {
    [id]: {
      date: service.date,
      service: service.service,
      time: service.time,
      worship: service.worship,
      choirSong: 'Manual song',
      assignments: { Presider: 'Former presider' }
    }
  });

  assert.equal(service._sheetChoirSongSeen, false);
  assert.deepEqual(plan.updates, [{
    id,
    patch: { assignments: { Presider: 'Alice' }, sheetSeen: { Presider: 'Alice' } }
  }]);
});

test('warns once per duplicate date, service, and duty while applying the later row', () => {
  const rows = [
    HEADER,
    row('May 02', 'Morning', 'Presider', 'Alice'),
    row('May 02', 'Morning', 'Presider', 'Bob'),
    row('May 02', 'Morning', 'Presider', ''),
    row('May 02', 'Morning', 'Prayer of Thanks', 'Carol'),
    row('May 02', 'Morning', 'Prayer of Thanks', 'Carol')
  ];
  const parsed = sheetRowsToServices(rows, TODAY);
  const again = sheetRowsToServices(rows, TODAY);

  assert.equal(parsed.services[0].assignments.Presider, '');
  assert.equal(parsed.services[0].assignments['Prayer of Thanks'], 'Carol');
  assert.deepEqual(parsed.members, ['Alice', 'Bob', 'Carol']);
  assert.deepEqual(parsed.warnings, [
    'Duplicate sheet row for 2026-05-02 / Morning / Presider; later row wins.',
    'Duplicate sheet row for 2026-05-02 / Morning / Prayer of Thanks; later row wins.'
  ]);
  assert.deepEqual(again.warnings, parsed.warnings);
});

test('creates a new service from only its own sheet assignments', () => {
  const parsed = sheetRowsToServices([
    HEADER,
    row('May 02', 'Morning', 'Presider', 'Alice')
  ], TODAY);
  const service = parsed.services[0];
  const id = svcId(service);
  const plan = planMerge(parsed.services, {});

  assert.deepEqual(plan, {
    creates: [{
      id,
      svc: {
        date: '2026-05-02',
        time: '09:00',
        service: 'Morning',
        worship: 'Sabbath',
        choirSong: '',
        assignments: { Presider: 'Alice' },
        sheetSeen: { Presider: 'Alice' }
      }
    }],
    updates: []
  });
});

/* The app's change stays until the Sheet's cell changes. The Sheet's name
   at the last import (sheetSeen) tells the two apart. */
test('a duty changed in the app stays; a duty changed in the Sheet wins', () => {
  const parsed = sheetRowsToServices([
    HEADER,
    row('May 02', 'Morning', 'Presider', 'Alice'),
    row('May 02', 'Morning', 'Usher Door', 'Bob'),
    row('May 02', 'Morning', 'Usher Front', ''),
    row('May 02', 'Morning', 'Prayer of Thanks', 'Dana')
  ], TODAY);
  const service = parsed.services[0];
  const id = svcId(service);
  const stored = assignments => ({ date: service.date, service: service.service, time: service.time, worship: service.worship,
    assignments, sheetSeen: { Presider: 'Alice', 'Usher Door': 'Ann', 'Usher Front': '', 'Prayer of Thanks': 'Dana' } });
  const plan = planMerge(parsed.services, {
    // Presider and Usher Front were changed in the app; Usher Door in the Sheet.
    [id]: stored({ Presider: 'Carol', 'Usher Door': 'Eve', 'Usher Front': 'Fay', 'Prayer of Thanks': 'Dana' })
  });
  assert.deepEqual(plan.updates, [{ id, patch: { assignments: { 'Usher Door': 'Bob' }, sheetSeen: { 'Usher Door': 'Bob' } } }]);

  // Only the Sheet changed: the Sheet's name goes in.
  const sheetOnly = planMerge(parsed.services, { [id]: stored({ Presider: 'Alice', 'Usher Door': 'Ann', 'Prayer of Thanks': 'Dana' }) });
  assert.deepEqual(sheetOnly.updates, [{ id, patch: { assignments: { 'Usher Door': 'Bob' }, sheetSeen: { 'Usher Door': 'Bob' } } }]);
  // Nothing changed anywhere: nothing to write.
  const same = planMerge(parsed.services, { [id]: Object.assign(stored({ Presider: 'Alice', 'Usher Door': 'Bob', 'Usher Front': '', 'Prayer of Thanks': 'Dana' }), {
    sheetSeen: { Presider: 'Alice', 'Usher Door': 'Bob', 'Usher Front': '', 'Prayer of Thanks': 'Dana' } }) });
  assert.deepEqual(same.updates, []);
});

test('a name fixed since the last import is not a change in the Sheet', () => {
  const parsed = sheetRowsToServices([HEADER, row('May 02', 'Morning', 'Presider', 'Alice Smith')], TODAY);
  const service = parsed.services[0];
  const id = svcId(service);
  const canonical = name => (name === 'Alice' ? 'Alice Smith' : name);
  const plan = planMerge(parsed.services, {
    [id]: { date: service.date, service: service.service, time: service.time, worship: service.worship,
      assignments: { Presider: 'Carol' }, sheetSeen: { Presider: 'Alice' } }
  }, { canonical });
  assert.deepEqual(plan.updates, [], 'the app\'s change stays, and nothing needs writing');
});

test('a service the import has not compared yet takes the Sheet once, and remembers it', () => {
  const parsed = sheetRowsToServices([HEADER, row('May 02', 'Morning', 'Presider', 'Alice')], TODAY);
  const service = parsed.services[0];
  const id = svcId(service);
  const plan = planMerge(parsed.services, {
    [id]: { date: service.date, service: service.service, time: service.time, worship: service.worship, assignments: { Presider: 'Carol' } }
  });
  assert.deepEqual(plan.updates, [{ id, patch: { assignments: { Presider: 'Alice' }, sheetSeen: { Presider: 'Alice' } } }]);
});

/* Raw Data has no year column. The year was the closest one to today, so
   from midyear January's rows landed on next January, on the wrong weekday,
   and next year's rows could land on this year's dates. */
test('the year of a Raw Data row follows its weekday, or its worship\'s', () => {
  const october = new Date(2026, 9, 1, 12, 0, 0);
  const july = new Date(2026, 6, 15, 12, 0, 0);
  const date = (raw, worship, today = october) => {
    const parsed = sheetRowsToServices([HEADER, row(raw, 'Morning', 'Presider', 'Alice', worship)], today);
    return { date: parsed.services.map(service => service.date)[0] || null, warnings: parsed.warnings };
  };
  assert.equal(date('Sat, Jan 03', 'Sabbath Day').date, '2026-01-03', 'not 2027-01-03, a Sunday');
  assert.equal(date('Sat, Mar 28', 'Sabbath Day').date, '2026-03-28');
  assert.equal(date('Sat, Jan 03', 'Sabbath Day', july).date, '2026-01-03');
  assert.equal(date('Sat, Jan 02', 'Sabbath Day').date, '2027-01-02', 'next year\'s tab stays next year');
  assert.equal(date('Tue, Jan 05', 'Third Day').date, '2027-01-05');
  assert.equal(date('Jan 03', 'Sabbath Day').date, '2026-01-03', 'the worship gives the weekday');
  assert.equal(date('Sat, Jan 03', 'Pentecost').date, '2026-01-03');
  assert.deepEqual(date('Feast, Nov 14', ''), { date: '2026-11-14', warnings: [] }, 'a word before the comma that is no weekday keeps the row');
  const typo = date('Sun, Jan 03', 'Sabbath Day');
  assert.equal(typo.date, null);
  assert.deepEqual(typo.warnings, ['Rows for "Sun, Jan 03" were skipped: Sabbath Day is on a Saturday.']);
  const never = date('Wed, Jan 03', '');
  assert.equal(never.date, null);
  assert.match(never.warnings[0], /not a Wednesday last year, this year or next year/);
});

test('a repeated member column stops import instead of silently taking one', () => {
  const result = sheetRowsToServices([HEADER.concat(' MEMBER '), row('5/2', 'Morning', 'Presider', 'A').concat('B')], TODAY);
  assert.deepEqual(result.services, []);
  assert.match(result.warnings[0], /repeats the member column/);
});

test('Raw Data uses zero-based month indexes and rejects every month’s overflow date', () => {
  const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
  const days = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  months.forEach((month, index) => {
    assert.deepEqual(parseSheetDate(month + ' ' + days[index]), { month: index, day: days[index], weekday: null });
    assert.equal(parseSheetDate(month + ' ' + (days[index] + 1)), null);
  });
});

/* Names without their title. All names are made up. */
const MEMBERS = ['S. Briseis', 'B. Ansel', 'S. Hannah', 'E. Hannah', 'S. Petra', 'Petra', 'Quill', 'S. Ruth Vale'];
const sheetService = (assignments, extra) => ({ date: '2027-03-06', service: 'Morning', worship: 'Sabbath Day', assignments, ...extra });

test('a name without its title is the one member who fits, never a new one', () => {
  const service = sheetService({ 'Usher Door': 'briseis', 'Usher Front': 'Petra', 'Usher Back': 'Ruth Vale', Presider: 'B. New', 'Lobby Desk #1': 'Quill' });
  assert.deepEqual(resolveUntitled([service], MEMBERS), []);
  const dotted = sheetService({ Presider: 'Quill.' });
  resolveUntitled([dotted], MEMBERS);
  assert.equal(dotted.assignments.Presider, 'Quill');
  assert.deepEqual(service.assignments, {
    'Usher Door': 'S. Briseis', 'Usher Front': 'S. Petra', 'Usher Back': 'S. Ruth Vale',
    Presider: 'B. New', // with a title, a new member still comes in the normal way
    'Lobby Desk #1': 'Quill' // on the list without a title, and no one else fits
  });
});

test('a name without its title that fits several members, or none, leaves the duty as it is', () => {
  const service = sheetService({ 'Usher Door': 'Hannah', 'Usher Front': 'Nobody' });
  const warnings = resolveUntitled([service], MEMBERS);
  assert.deepEqual(service.assignments, {});
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /Usher Door on 2027-03-06 Morning .* more than one member/);
  assert.match(warnings[1], /Usher Front .* fits no member/);
  assert.doesNotMatch(warnings.join(), /Hannah|Nobody/);
  const stored = { '2027-03-06_morning': { worship: 'Sabbath Day', assignments: { 'Usher Door': 'E. Hannah' }, sheetSeen: { 'Usher Door': 'E. Hannah' } } };
  // The app keeps its name; the import only remembers what the cell says.
  const plan = planMerge([service], stored);
  assert.deepEqual(plan.updates[0].patch, { sheetSeen: { 'Usher Door': 'Hannah', 'Usher Front': 'Nobody' } });
  // A leader then changes the duty, and later only one Hannah is left.
  stored['2027-03-06_morning'].assignments['Usher Door'] = 'S. Petra';
  stored['2027-03-06_morning'].sheetSeen = plan.updates[0].patch.sheetSeen;
  const later = sheetService({ 'Usher Door': 'Hannah' });
  resolveUntitled([later], MEMBERS.filter(name => name !== 'S. Hannah'));
  assert.equal(later.assignments['Usher Door'], 'E. Hannah');
  assert.deepEqual(planMerge([later], stored).updates, []);
});

test('working out a name never undoes a change made in the app, and a corrected cell still counts', () => {
  const read = name => { const service = sheetService({ 'Usher Door': name }); resolveUntitled([service], MEMBERS); return service; };
  const stored = (name, seen) => ({ '2027-03-06_morning': { worship: 'Sabbath Day', assignments: { 'Usher Door': name }, sheetSeen: { 'Usher Door': seen } } });
  // The cell is as it was at the last import: whatever the app has stays.
  assert.deepEqual(planMerge([read('Briseis')], stored('B. Ansel', 'Briseis')).updates, []);
  assert.deepEqual(planMerge([read('Briseis')], stored('Briseis', 'Briseis')).updates, []);
  // Someone writes the title in the cell.
  assert.deepEqual(planMerge([read('S. Briseis')], stored('Briseis', 'Briseis')).updates[0].patch,
    { assignments: { 'Usher Door': 'S. Briseis' }, sheetSeen: { 'Usher Door': 'S. Briseis' } });
  // A new service remembers the cell, so the next import changes nothing.
  const made = planMerge([read('Briseis')], {}).creates[0].svc;
  assert.deepEqual([made.assignments, made.sheetSeen], [{ 'Usher Door': 'S. Briseis' }, { 'Usher Door': 'Briseis' }]);
  assert.deepEqual(planMerge([read('Briseis')], { '2027-03-06_morning': made }).updates, []);
});
