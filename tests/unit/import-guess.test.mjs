import test from 'node:test';
import assert from 'node:assert/strict';
import { guessDuties, guessPeople, guessRows, guessService, looseDate, loosePeriod, nearly, splitNames } from '../../app/lib/import-guess.js';
import { ALL_DUTIES, DEPARTMENTS } from '../../app/config/duties.js';

const duties = (text, allowed = ALL_DUTIES) => guessDuties(text, allowed).map(place => place.duties.join(', '));
const of = name => DEPARTMENTS.find(item => item.name === name).duties;
const all = (base, count) => Array.from({ length: count }, (_, index) => base + ' #' + (index + 1)).join(', ');

test('a heading finds its duty, or the places to fill in order', () => {
  for (const [text, expected] of [
    ['Parking', [all('Parking', 5)]], ['Parking Lot', [all('Parking', 5)]], ['Parkng', [all('Parking', 5)]], ['Parking volunteers AM', [all('Parking', 5)]],
    ['Parking two', ['Parking #2']], ['Parking No. 3', ['Parking #3']], ['2nd Parking', ['Parking #2']], ['Parking 9', [all('Parking', 5)]], ['Park 1', ['Parking #1']],
    ['Media', [all('Media Booth', 2)]], ['Media2', ['Media Booth #2']], ['Translator', [all('Translation', 2)]], ['Lobby', [all('Lobby Desk', 2)]],
    ['Security', ['Lobby Security']], ['Offerings', [all('Offering', 6)]], ['Small Sanct', []], ['Main sanctuary', [all('Main Sanctuary', 2)]],
    ['Teachers', [all('Small Sanctuary', 2) + ', ' + all('Main Sanctuary', 2)]], ['Guidance Teacher', [all('Small Sanctuary', 2) + ', ' + all('Main Sanctuary', 2)]],
    ['Prayer (Opening)', ['Sermon']], ['Openning Prayer', ['Sermon']], ['Closing', ['Closing Prayer']], ['Thanksgiving Prayer', ['Prayer of Thanks']], ['Presidr', ['Presider']],
    ['Door', ['Usher Door']], ['Ushers', ['Usher Door, Usher Front, Usher Back', 'Usher #1, Usher #2']], ['Usher Sisters', ['Usher Door, Usher Front, Usher Back']], ['Brothers ushers', ['Usher #1, Usher #2']],
    ['Opening Song', []], ['Choir', []], ['Sermon Title', []], ['Notes', []], ['Prayer', []], ['Flowers', []], ['Offering total', []], ['', []], ['2', []]
  ]) assert.deepEqual(duties(text), expected, text);
  assert.deepEqual(duties('Ushers', of('Usher Sisters')), ['Usher Door, Usher Front, Usher Back']);
  assert.deepEqual(duties('Parking', of('Media')), [], 'only duties this leader may change');
  assert.deepEqual(duties('Usher #1', of('Usher Sisters')), [], 'another department’s duty is not moved to this one');
});

const people = names => names.map(memberName => ({ memberName }));
const who = (text, names) => guessPeople(text, people(names)).map(item => item.memberName);
test('a name finds one member, or everyone it fits equally', () => {
  const team = ['Owen', 'Anya', 'S. Grace', 'B. Adam Hill', 'B. Adam Hart', 'B. Daniel', 'S. Abigail Lee', 'D. Joseph'];
  for (const [text, expected] of [
    ['Grace', ['S. Grace']], ['Sis. Grace', ['S. Grace']], ['Grce', ['S. Grace']], ['GRACE', ['S. Grace']], ['Grace Kim', ['S. Grace']], ['Hart, Adam', ['B. Adam Hart']],
    ['Adam', ['B. Adam Hill', 'B. Adam Hart']], ['Adam Hil', ['B. Adam Hill']], ['Dan', ['B. Daniel']], ['Abby', ['S. Abigail Lee']], ['B. Joseph', ['D. Joseph']], ['Adam H.', ['B. Adam Hill', 'B. Adam Hart']],
    ['S.', []], ['G', []], ['Petra', []], ['Abigail Park', []], ['', []], ['TBD', []], ['Open', []], ['Any', []], ['constructor', []], ['S. Daniel', []], ['B. Grace', []]
  ]) assert.deepEqual(who(text, team), expected, text);
  assert.equal(nearly('ruth', 'beth'), false);
  assert.deepEqual(splitNames('S. Grace / B. Adam\nE. Joseph and M. Ruth, 은혜'), ['S. Grace', 'B. Adam', 'E. Joseph', 'M. Ruth', '은혜']);
});

const service = (date, label) => ({ date, service: label });
const MONTH = [service('2026-07-07', 'Evening'), ...['Morning', 'Afternoon', 'Evening'].map(label => service('2026-07-18', label)), service('2026-07-21', 'Evening'), service('2026-07-28', 'Commemoration')];
const found = (date, label = '') => { const hit = guessService(date, label, MONTH, '2026-07'); return hit ? hit.date.slice(8) + ' ' + hit.service : ''; };
test('a date and service written loosely find one service, and never another month', () => {
  for (const [date, label, expected] of [
    ['Sat 18', 'AM', '18 Morning'], ['July 18th', '10:00', '18 Morning'], ['18 July', '2:30 PM', '18 Afternoon'], ['18/7', 'Night', '18 Evening'], ['7/18/2025', 'Mornning', '18 Morning'],
    ['Jul 21', '', '21 Evening'], ['7/21', 'Third Day', '21 Evening'], ['7/20', 'Evening', '21 Evening'], ['Sat 7/19', 'Morning', '18 Morning'], ['Sunday 7/19', 'Morning', ''], ['7/28', 'Evening', '28 Commemoration'],
    ['7/18', '', ''], ['7/21', 'Morning', ''], ['8/18', 'Morning', ''], ['Aug 18', 'Morning', ''], ['7/18/2024', 'Morning', ''], ['7/20/2025', 'Evening', ''], ['7/25', 'Morning', ''], ['', 'Morning', ''], ['TBD', 'Morning', ''],
    ['7/18', 'A.M.', '18 Morning'], ['7/18', 'P.M.', ''], ['7/21', 'P.M.', '21 Evening'], ['7/21', '12:00 PM', ''], ['Sabbath 18th', 'am', '18 Morning'], ['18', 'am', '18 Morning'],
    ['7/18', 'Evening 6:00 PM', '18 Evening'], ['7/18', 'Morning 8:30', '18 Morning'], ['7/18', '10:00 A.M.', '18 Morning'], ['Week 18', 'Morning', ''], ['18/2026', 'Morning', ''], ['2026-07-18', 'AM', '18 Morning']
  ]) assert.equal(found(date, label), expected, date + ' ' + label);
  assert.equal(looseDate('7/32', '2026-07'), null);
  assert.deepEqual(['5:00 AM', '05:00', '5:00', '10:00', '14:30', '2:30', '19:30', '7:30', '5:00 PM'].map(loosePeriod), ['Early Morning', 'Early Morning', 'Early Morning', 'Morning', 'Afternoon', 'Afternoon', 'Evening', 'Evening', 'Other']);
});

const row = (duty, memberName, more = {}) => ({ reason: 'duty-unmatched', serviceId: '2026-07-18|Morning', sourceDate: '7/18/2026', sourceService: 'Morning', sourceDuty: duty, sourceName: memberName, ...more });
function run(issues, { held = {}, busy = [], claimed = [], names = ['B. Adam', 'B. Caleb', 'B. Daniel'], why } = {}) {
  const services = MONTH.map(item => ({ ...item, assignments: item.date === '2026-07-18' && item.service === 'Morning' ? held : {} }));
  return guessRows(issues, { services, month: '2026-07', idOf: item => item.date + '|' + item.service, open: (_, duty) => duty.startsWith('Parking'),
    people: () => names.map(memberName => ({ memberName, memberUid: 'u:' + memberName })), same: (a, b) => a === b, held: new Map(), claimed: new Set(claimed),
    why: why || ((profile, _, duty, duties) => busy.includes(profile.memberName) ? 'target-unavailable' : Object.entries(duties || {}).some(([other, name]) => other !== duty && name === profile.memberName) ? 'already-serving' : '') });
}
const placed = result => result.rows.map(item => [item.duty, item.memberName, item.current]);

test('people under one heading fill its places in order, beside who is there', () => {
  assert.deepEqual(placed(run([row('Parking', 'B. Adam'), row('Parking', 'Caleb')])), [['Parking #1', 'B. Adam', ''], ['Parking #2', 'B. Caleb', '']]);
  assert.deepEqual(placed(run([row('Parking', 'B. Adam / Caleb & Dan')])), [['Parking #1', 'B. Adam', ''], ['Parking #2', 'B. Caleb', ''], ['Parking #3', 'B. Daniel', '']]);
  assert.deepEqual(placed(run([row('Parking', 'Hart, Adam'), row('Parking', 'Caleb, Dan')], { names: ['B. Adam Hart', 'B. Caleb', 'B. Daniel'] })).map(item => item[1]), ['B. Adam Hart', 'B. Caleb', 'B. Daniel']);
  const kept = run([row('Parking', 'B. Caleb'), row('Parking', 'B. Adam')], { held: { 'Parking #1': 'B. Adam' } });
  assert.deepEqual(placed(kept), [['Parking #2', 'B. Caleb', '']]);
  assert.deepEqual(kept.left.map(item => item.reason), ['already-assigned']);
  const full = Object.fromEntries(of('Parking Lot').map((duty, index) => [duty, 'B. Other' + index]));
  assert.deepEqual(placed(run([row('Parking', 'B. Adam')], { held: full, claimed: ['2026-07-18|Morning|Parking #1'] })), [['Parking #2', 'B. Adam', 'B. Other1']]);
});

test('a guess says what the file said, and what has no match stays with its reason', () => {
  const result = run([row('Parking', 'B. Adam'), row('Flowers', 'B. Caleb'), row('Parking', 'B. Nobody'), row('Parking', 'B. Caleb'), { ...row('Parking 1', 'B. Adam'), reason: 'already-filled' }], { busy: ['B. Caleb'] });
  assert.deepEqual(result.rows[0].guess, { said: ['Parking'], unsure: '' });
  assert.deepEqual(result.left.map(item => item.reason), ['duty-unmatched', 'member-unmatched', 'already-filled', 'target-unavailable']);
  const loose = run([row('Parking #2', 'Addam, B. Nobody', { reason: 'service-unmatched', serviceId: undefined, sourceDate: 'Sat 18', sourceService: 'AM' })]);
  assert.deepEqual(loose.rows[0].guess.said, ['Sat 18', 'AM', 'Addam, B. Nobody']);
  assert.equal(loose.rows[0].duty, 'Parking #2');
  assert.deepEqual(loose.left.map(item => [item.reason, item.source.memberName]), [['member-unmatched', 'B. Nobody']]);
  assert.deepEqual(run([row('Flowers', 'B. Adam', { reason: 'service-unmatched', serviceId: undefined, sourceService: 'AM' })]).left.map(item => item.reason), ['duty-unmatched']);
  const two = run([row('Parking', 'Adam')], { names: ['B. Adam Hill', 'B. Adam Hart'] });
  assert.equal(two.rows[0].guess.unsure, 'several');
  assert.deepEqual(placed(run([row('Parking', 'Adam')], { names: ['B. Adam Hill', 'B. Adam Hart'], busy: ['B. Adam Hill'] })), [['Parking #1', 'B. Adam Hart', '']]);
});

test('a date of another month never lands in the open month', () => {
  const open = '2027-01', services = ['02', '05', '09', '12', '16', '19', '23', '26', '30'].map(day => service(open + '-' + day, 'Evening'));
  for (const date of ['5/1/2027', '2027-05-01', '2/1/2027', '9/1', '12/1', '01/2027', 'Week 2', 'Group 9', '2nd Sabbath', '2nd Saturday', 'Saturday week 2']) assert.equal(guessService(date, 'Evening', services, open), null, date);
  assert.equal(guessService('16/1', 'Evening', services, open).date, '2027-01-16');
});

test('a sure name goes before one that fits several, and "or" is one place', () => {
  const adams = ['B. Adam Hill', 'B. Adam Hart'];
  const both = run([row('Parking', 'Adam'), row('Parking', 'B. Adam Hill')], { names: adams });
  assert.deepEqual(both.rows.map(item => [item.duty, item.memberName, item.guess.unsure]), [['Parking #2', 'B. Adam Hart', ''], ['Parking #1', 'B. Adam Hill', '']]);
  const either = run([row('Parking', 'Adam or Caleb')]);
  assert.deepEqual(either.rows.map(item => [item.duty, item.memberName, item.guess.unsure]), [['Parking #1', 'B. Adam', 'several']]);
  assert.equal(run([row('Parking', 'Mark')], { names: ['S. Mary'] }).rows[0].guess.unsure, 'close');
  assert.deepEqual(run([row('Parking', 'B. Nobody')]).left.map(item => item.reason), ['member-unmatched']);
});
