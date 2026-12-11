/* Little's inline hints (app/services/hints.js): each rule on made-up data.
   Run: node --test tests/unit/hints.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import { hintsFor } from '../../app/services/hints.js';
import { dutyName } from '../../app/config/duties.js';
import { wallTime } from '../../app/lib/dates.js';

const USHERS = ['Usher Door', 'Usher Front', 'Usher Back'];
const profile = (name, exceptions = {}) => ({
  memberUid: 'member:' + name, memberName: name, departmentId: 'Usher Sisters', status: 'active', schedulable: true,
  eligibleDuties: USHERS, availability: { recurring: {}, exceptions }
});
const morning = (date, assignments = {}, extra = {}) => Object.assign({ date, time: '09:00', service: 'Morning', worship: 'Sabbath Day', assignments }, extra);

function manage(service, people, extra = {}) {
  return hintsFor('manage-service', Object.assign({
    service, assignments: service.assignments, duties: USHERS, usual: USHERS,
    rosterFor: () => people, rosterReady: () => true, stats: {}, history: [service], mode: 'pattern', defaults: {}
  }, extra));
}

test('Manage, empty duty: Fill\'s own pick, said as "usually takes" only when they do', () => {
  const people = [profile('S. Leah'), profile('S. Naomi'), profile('S. Esther')];
  const service = morning('2026-07-18', { 'Usher Front': 'S. Leah', 'Usher Back': 'S. Esther' });
  const history = [morning('2026-07-04', { 'Usher Door': 'S. Naomi' }), morning('2026-07-11', { 'Usher Door': 'S. Naomi' }), service];
  const [hint] = manage(service, people, { history });
  assert.equal(hint.text, 'S. Naomi is free and usually takes ' + dutyName('Usher Door') + '. Give it to them?');
  assert.equal(hint.tone, 'check');
  assert.equal(hint.label, 'Give it');
  assert.deepEqual(hint.act, { kind: 'assign', service: '2026-07-18_morning', duty: 'Usher Door', uid: 'member:S. Naomi', name: 'S. Naomi' });
  assert.equal(hint.id, 'empty|2026-07-18_morning|Usher Door|S. Naomi');

  // No habit: still Fill's pick, without claiming a habit.
  const [plain] = manage(service, people);
  assert.equal(plain.text, 'S. Naomi is free for ' + dutyName('Usher Door') + '. Give it to them?');

  // Someone who marked the day off is never the pick; with no one free, no hint.
  const away = { '2026-07-18': { '*': 'unavailable' } };
  assert.deepEqual(manage(service, [profile('S. Leah'), profile('S. Naomi', away), profile('S. Esther')]), []);
  // A duty the service does not usually have, or one this leader cannot change, gives none.
  assert.deepEqual(manage(service, people, { usual: ['Usher Front', 'Usher Back'] }), []);
  assert.deepEqual(manage(service, people, { duties: ['Usher Front', 'Usher Back'] }), []);
  // A list still loading gives none.
  assert.deepEqual(manage(service, people, { rosterReady: () => false }), []);
});

test('Manage, double duty: the later duty goes to the best suggestion, unless a leader marked it OK', () => {
  const people = [profile('S. Leah'), profile('S. Naomi'), profile('S. Esther')];
  const service = morning('2026-07-18', { 'Usher Door': 'S. Leah', 'Usher Front': 'S. Leah', 'Usher Back': 'S. Esther' });
  const [hint] = manage(service, people);
  assert.equal(hint.text, 'S. Leah has two duties in this service. Swap ' + dutyName('Usher Front') + ' to S. Naomi?');
  assert.equal(hint.tone, 'warning');
  assert.equal(hint.label, 'Swap');
  assert.equal(hint.act.duty, 'Usher Front');
  assert.equal(hint.act.name, 'S. Naomi');

  const marked = Object.assign({}, service, { conflictOk: { 'S. Leah': ['Usher Door', 'Usher Front'] } });
  assert.deepEqual(manage(marked, people), []);
});

test('Manage, asked off: someone off that day, or flagged, is replaced with the best suggestion', () => {
  const people = [profile('S. Leah', { '2026-07-18': { '*': 'unavailable' } }), profile('S. Naomi'), profile('S. Esther')];
  const service = morning('2026-07-18', { 'Usher Door': 'S. Leah', 'Usher Back': 'S. Esther' });
  const hints = manage(service, people);
  assert.equal(hints[0].text, 'S. Leah asked off this day. Replace with S. Naomi?');
  assert.equal(hints[0].tone, 'x');
  assert.equal(hints[0].label, 'Replace');
  assert.deepEqual(hints[0].act, { kind: 'assign', service: '2026-07-18_morning', duty: 'Usher Door', uid: 'member:S. Naomi', name: 'S. Naomi', flagged: false });
  // Asked off comes before the empty Usher Front.
  assert.equal(hints[1].act.duty, 'Usher Front');

  // A duty flagged for replacement (the stored name may be an older spelling) goes through the server's replacement.
  const flagged = morning('2026-07-18', { 'Usher Door': 'S. Leah', 'Usher Front': 'S. Esther', 'Usher Back': 'S. Naomi' },
    { needsReplacement: { 'Usher Door': { memberName: 'S. Leah L' } } });
  const others = [profile('S. Leah'), profile('S. Naomi'), profile('S. Esther'), profile('S. Grace')];
  const [hint] = manage(flagged, others, { canonical: name => name.replace(/ L$/, '') });
  assert.equal(hint.text, 'S. Leah asked off this day. Replace with S. Grace?');
  assert.equal(hint.act.flagged, true);
});

test('My Duties: serving twice on a day, and next month\'s availability in a month\'s last 10 days', () => {
  const services = [
    morning('2026-07-18', { 'Usher Door': 'S. Leah' }),
    Object.assign(morning('2026-07-18', { 'Usher Back': 'S. Leah' }), { service: 'Evening', time: '20:00' }),
    morning('2026-07-25', { 'Usher Door': 'S. Leah' })
  ];
  const [twice] = hintsFor('duties', { me: 'S. Leah', services, today: '2026-07-07', own: null });
  assert.equal(twice.text, 'You serve twice on Sat, Jul 18.');
  assert.equal(twice.tone, 'bell');
  assert.deepEqual(twice.act, { kind: 'day', date: '2026-07-18' });
  assert.deepEqual(hintsFor('duties', { me: 'S. Naomi', services, today: '2026-07-07', own: null }), []);

  const own = [profile('S. Leah')];
  const late = hintsFor('duties', { me: 'S. Naomi', services, today: '2026-07-25', own });
  assert.equal(late.length, 1);
  assert.equal(late[0].text, 'You haven\'t marked availability for August yet.');
  assert.equal(late[0].label, 'Mark days off');
  assert.deepEqual(late[0].act, { kind: 'availability' });
  assert.equal(late[0].id, 'availability|S. Naomi|2026-08');
  // Day 22 of 31 is in the last 10 days; day 21 is not.
  assert.equal(hintsFor('duties', { me: 'S. Naomi', services, today: '2026-07-22', own }).length, 1);
  assert.deepEqual(hintsFor('duties', { me: 'S. Naomi', services, today: '2026-07-21', own }), []);
  // A day of August marked in any department, or profiles not loaded yet: no hint.
  assert.deepEqual(hintsFor('duties', { me: 'S. Naomi', services, today: '2026-07-25', own: [profile('S. Naomi', { '2026-08-08': { '*': 'available' } })] }), []);
  assert.deepEqual(hintsFor('duties', { me: 'S. Naomi', services, today: '2026-07-25', own: null }), []);
});

test('Presider: songs not picked for a service within 3 days', () => {
  const services = [morning('2026-07-18', { Presider: 'B. Adam' }), morning('2026-07-25', { Presider: 'B. Adam' })];
  const now = wallTime('2026-07-16', '10:00');
  const [hint] = hintsFor('presider', { me: 'B. Adam', services, now, picked: () => false });
  assert.equal(hint.text, 'Songs for Sat, Jul 18 aren\'t picked yet.');
  assert.equal(hint.label, 'Pick songs');
  assert.deepEqual(hint.act, { kind: 'songs', service: '2026-07-18_morning' });
  assert.deepEqual(hintsFor('presider', { me: 'B. Adam', services, now, picked: id => id === '2026-07-18_morning' }), [], 'the next is more than 3 days away');
  assert.deepEqual(hintsFor('presider', { me: 'B. Adam', services, now: wallTime('2026-07-14', '10:00'), picked: () => false }), [], 'too early');
  assert.deepEqual(hintsFor('presider', { me: 'E. Joseph', services, now, picked: () => false }), []);
  assert.deepEqual(hintsFor('nowhere', {}), []);
});
