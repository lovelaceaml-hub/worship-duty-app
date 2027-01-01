'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { answerPersonalSchedule } = require('../personal-schedule');

const services = [
  { date: '2026-12-12', service: 'Morning', time: '09:00', assignments: { 'Usher #1': 'B. Dunstan', 'Usher #2': 'B. Ansel' } },
  { date: '2026-12-12', service: 'Afternoon', time: '14:30', assignments: { 'Opening Prayer': 'B. Ansel' } },
  { date: '2026-12-15', service: 'Evening', time: '19:00', assignments: { Presider: 'B. Ansel' } },
  { date: '2026-12-19', service: 'Morning', time: '09:00', assignments: { 'Closing Prayer': 'B. Ansel' } }
];

function answer(question, additions = {}) {
  return answerPersonalSchedule({ question, context: {
    memberName: 'B. Ansel', today: '2026-12-08', month: '2026-12', services, ...additions
  } });
}

test('this Saturday answer uses only the signed-in member assignments at exact services', () => {
  assert.deepEqual(answer('When am I serving this Saturday?'), {
    kind: 'answer', answer: 'You have 2 upcoming duties on Saturday, December 12:\n' +
      '- Usher #2 · Morning Service, Saturday, December 12 at 9:00 AM\n' +
      '- Opening Prayer · Afternoon Service, Saturday, December 12 at 2:30 PM'
  });
});

test('today and tomorrow return grounded no-assignment answers when the member has no duties', () => {
  assert.match(answer('What are my duties today?').answer, /don’t see any upcoming assignments for you on Tuesday, December 8/);
  assert.match(answer('Am I assigned tomorrow?').answer, /don’t see any upcoming assignments for you on Wednesday, December 9/);
});

test('next service and selected month list the signed-in member exact upcoming assignments', () => {
  const next = answer('When is my next service?');
  assert.match(next.answer, /Usher #2 at Morning Service on Saturday, December 12/);
  assert.doesNotMatch(next.answer, /Usher #1|B\. Dunstan|Opening Prayer/);
  const month = answer('Show me my schedule this month.');
  assert.match(month.answer, /4 upcoming duties in the selected month/);
  assert.doesNotMatch(month.answer, /B\. Dunstan/);
});

test('at the next service checks that exact service, not a later service the member serves', () => {
  const context = { memberName: 'B. Ansel', today: '2026-12-08', month: '2026-12', services: [
    { date: '2026-12-12', service: 'Morning', time: '09:00', assignments: { Presider: 'B. Dunstan' } },
    { date: '2026-12-12', service: 'Afternoon', time: '14:30', assignments: { 'Usher #2': 'B. Ansel' } }
  ] };
  assert.match(answerPersonalSchedule({ question: 'Am I assigned at the next service?', context }).answer,
    /You have no assignment at the next service, Morning Service on Saturday, December 12/);
});

test('unrelated questions and questions about other people fall through to the model', () => {
  assert.equal(answerPersonalSchedule({ question: 'Who am I serving with this Saturday?', context: {
    memberName: 'B. Ansel', today: '2026-12-08', month: '2026-12', services
  } }), null);
  assert.equal(answerPersonalSchedule({ question: 'Who is serving this Saturday?', context: {
    memberName: 'B. Ansel', today: '2026-12-08', month: '2026-12', services
  } }), null);
  assert.equal(answerPersonalSchedule({ question: 'Can you draft my department’s service?', context: {
    memberName: 'B. Ansel', today: '2026-12-08', month: '2026-12', services
  } }), null);
  assert.equal(answerPersonalSchedule({ question: 'Am I available this Friday?', context: {
    memberName: 'B. Ansel', today: '2026-12-08', month: '2026-12', services
  } }), null);
  assert.equal(answerPersonalSchedule({ question: 'When am I serving next month?', context: {
    memberName: 'B. Ansel', today: '2026-12-08', month: '2026-12', services
  } }), null);
});

test('dates and duties outside the month on screen are answered from the services to come', () => {
  const coming = [{ date: '2026-12-08', service: 'Evening', time: '20:00', assignments: { Presider: 'B. Ansel' } }];
  assert.match(answer('When am I serving today?', { month: '2026-11', services: [], coming }).answer, /December 8/);
  assert.equal(answer('When am I serving today?', { month: '2026-11', services: [] }), null, 'what was not read is not denied');
  assert.match(answer('When am I serving?', { month: '2026-11', services: [], coming }).answer, /^Your next duty is .*Presider/);
});

test('every duty at the next service is named when the month on screen has none', () => {
  const coming = [{ date: '2027-01-02', service: 'Morning', time: '09:00', assignments: { Presider: 'B. Ansel', 'Usher #1': 'B. Ansel' } },
    { date: '2027-01-09', service: 'Morning', time: '09:00', assignments: { 'Usher #2': 'B. Ansel' } }];
  for (const question of ['When am I serving next?', 'When am I serving?']) {
    const said = answer(question, { services: [], coming }).answer;
    assert.match(said, /next duties are:\n- Presider .*January 2.*\n- Usher #1 .*January 2/);
    assert.doesNotMatch(said, /Usher #2/);
  }
});

test('Little uses the same missing and invalid start times as the schedule and skips impossible dates', () => {
  const row = { date: '2026-12-10', assignments: { Presider: 'B. Ansel' } };
  const result = answer('When is my next service?', { services: [
    { ...row, service: 'Evening' }, { ...row, service: 'Morning', time: '29:00' },
    { ...row, date: '2026-12-01', service: 'Afternoon' }
  ] });
  assert.match(result.answer, /Morning Service.*10:00 AM/);
  assert.doesNotMatch(answer('Show me my schedule this month.', { month: '2027-02', services: [
    { ...row, date: '2027-02-29', service: 'Morning' }
  ] }).answer, /Presider/);
});

test('personal answers use the same prayer names members see on the schedule', () => {
  const result = answer('When am I serving this Saturday?', { services: [
    { date: '2026-12-12', service: 'Morning', assignments: { Sermon: 'B. Ansel', 'Prayer of Thanks': 'B. Ansel' } }
  ] });
  assert.match(result.answer, /Opening Prayer/);
  assert.match(result.answer, /Thanks Prayer/);
  assert.doesNotMatch(result.answer, /Sermon|Prayer of Thanks/);
});
