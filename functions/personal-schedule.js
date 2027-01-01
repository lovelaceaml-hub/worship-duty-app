'use strict';

const { dutyName } = require('./names');
const { addDays, startClock, clockTime, isCalendarDate } = require('./time');

const clean = value => typeof value === 'string' ? value.trim() : '';

function isoDate(value) {
  const iso = clean(value);
  return iso.startsWith('20') && isCalendarDate(iso) ? iso : '';
}

function dateLabel(iso, long = false) {
  const date = new Date(iso + 'T12:00:00Z');
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC', weekday: long ? 'long' : 'short', month: long ? 'long' : 'short', day: 'numeric'
  }).format(date);
}

function monthLabel(month) {
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' })
    .format(new Date(month + '-01T12:00:00Z'));
}

function serviceLabel(value) {
  const label = clean(value).replace(/\s+service$/i, '');
  const normalized = ({ m: 'Morning', a: 'Afternoon', e: 'Evening' })[label.toLowerCase()] || label;
  return normalized ? normalized + ' Service' : 'Service';
}

function personalScheduleIntent(question) {
  const text = clean(question);
  if (/\b(?:who|available|availability|draft|assign|fill|swap|change|songs?|sing|hymns?|help|how|pick|choose|suggest|plan|why)\b/i.test(text)) return false;
  return /\bwhen\s+(?:am\s+i|do\s+i)\s+(?:serve|serving)\b/i.test(text) ||
    /\bwhere\s+(?:am\s+i|do\s+i)\s+(?:serve|serving)\b/i.test(text) ||
    /\bwhat\s+(?:are|is)\s+my\s+(?:upcoming\s+)?(?:duties|assignments|schedule)\b/i.test(text) ||
    /\bmy\s+(?:upcoming\s+)?(?:duties|assignments|schedule)\b/i.test(text) ||
    /\b(?:am\s+i|do\s+i)\s+(?:serving|serve|assigned)\b/i.test(text) ||
    /\bwhat\s+(?:is|are)\s+my\s+(?:next\s+)?service\b/i.test(text) ||
    /\bwhen\s+is\s+my\s+next\s+service\b/i.test(text);
}

function selectedDate(question, today) {
  if (/\bthis\s+saturday\b|\bthis\s+sabbath\b/i.test(question)) {
    const offset = (6 - new Date(today + 'T12:00:00Z').getUTCDay() + 7) % 7;
    return addDays(today, offset);
  }
  if (/\btoday\b/i.test(question)) return today;
  if (/\btomorrow\b/i.test(question)) return addDays(today, 1);
  return '';
}

function ownRows(services, memberName) {
  const who = clean(memberName).toLocaleLowerCase('en-US');
  return services.flatMap(service => Object.entries(service.assignments || {})
    .filter(([, assigned]) => clean(assigned).toLocaleLowerCase('en-US') === who)
    .map(([duty]) => ({ service, duty: dutyName(duty) })))
    .sort((a, b) => a.service.date.localeCompare(b.service.date) ||
      startMinutes(a.service) - startMinutes(b.service));
}

function startMinutes(service) {
  const [hour, minute] = startClock(service).split(':').map(Number);
  return hour * 60 + minute;
}

function rowLabel({ service, duty }, longDate = false) {
  const time = clockTime(startClock(service));
  return '- ' + duty + ' · ' + serviceLabel(service.service) + ', ' + dateLabel(service.date, longDate) +
    (time ? ' at ' + time : '');
}

function answerForRows(rows, scope) {
  if (!rows.length) return 'I don’t see any upcoming assignments for you ' + scope + '.';
  if (rows.length === 1) return 'You are assigned to ' + rows[0].duty + ' at ' + serviceLabel(rows[0].service.service) +
    ' on ' + dateLabel(rows[0].service.date, true) + ' at ' + clockTime(startClock(rows[0].service)) + '.';
  return 'You have ' + rows.length + ' upcoming duties ' + scope + ':\n' + rows.map(row => rowLabel(row, true)).join('\n');
}

/* Nothing in the month on screen: the next duty after it, if there is one. */
function later(month, rows, today) {
  if (!rows.length) return answerForRows(rows, 'in the selected month');
  const first = rows[0].service;
  const next = rows.filter(row => row.service.date === first.date && row.service.service === first.service);
  return (month < today.slice(0, 7) ? '' : 'You have no ' + (month === today.slice(0, 7) ? 'more duties' : 'duty') + ' in ' + monthLabel(month) + '. ') +
    (next.length === 1 ? 'Your next duty is ' + rowLabel(next[0], true).slice(2) + '.' : 'Your next duties are:\n' + next.map(row => rowLabel(row, true)).join('\n'));
}

function answerPersonalSchedule({ question, context }) {
  const text = clean(question);
  const today = isoDate(context?.today);
  const month = /^20\d\d-(?:0[1-9]|1[0-2])$/.test(clean(context?.month)) ? context.month : today.slice(0, 7);
  const memberName = clean(context?.memberName);
  if (!today || !month || !memberName || !personalScheduleIntent(text)) return null;

  const services = (Array.isArray(context.services) ? context.services : [])
    .filter(service => isoDate(service?.date) && service.date.startsWith(month) && service.date >= today);
  // Every service to come, also beyond the month on screen.
  const coming = (Array.isArray(context.coming) ? context.coming : []).filter(service => isoDate(service?.date) && service.date >= today);
  const rows = ownRows(services, memberName);
  const date = selectedDate(text, today);
  const hasUnsupportedTimeScope = /\b(?:yesterday|this\s+week|next\s+week|last\s+week|next\s+month|last\s+month|on\s+\d{1,2}(?:\/|\s)|(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2})\b/i.test(text) ||
    /\b(?:this|next|last)\s+(?:monday|tuesday|wednesday|thursday|friday|sunday)\b/i.test(text);
  if (hasUnsupportedTimeScope) return null;
  if (date) {
    // Past what was read: the lookups answer that.
    if (!date.startsWith(month) && !(coming.length && date <= coming.at(-1).date)) return null;
    const dayRows = (date.startsWith(month) ? rows : ownRows(coming, memberName)).filter(row => row.service.date === date);
    return { kind: 'answer', answer: answerForRows(dayRows, 'on ' + dateLabel(date, true)) };
  }

  if (/\bat\s+the\s+next\s+service\b/i.test(text)) {
    const service = services.slice().sort((a, b) => a.date.localeCompare(b.date) || startMinutes(a) - startMinutes(b))[0];
    if (!service) return { kind: 'answer', answer: 'There are no upcoming services in the selected month.' };
    const serviceRows = rows.filter(row => row.service.date === service.date && row.service.service === service.service);
    if (!serviceRows.length) return { kind: 'answer', answer: 'You have no assignment at the next service, ' + serviceLabel(service.service) +
      ' on ' + dateLabel(service.date, true) + ' at ' + clockTime(startClock(service)) + '.' };
    return { kind: 'answer', answer: answerForRows(serviceRows, 'at the next service') };
  }

  if (/\bmy\s+next\s+service\b/i.test(text) || /\bnext\s+service\s+i\s+(?:serve|am\s+serving)\b/i.test(text) ||
      /\b(?:when|where)\s+(?:am\s+i|do\s+i)\s+(?:serve|serving)\s+next\b/i.test(text)) {
    if (!rows.length) return { kind: 'answer', answer: later(month, ownRows(coming, memberName), today) };
    const first = rows[0].service;
    return { kind: 'answer', answer: answerForRows(rows.filter(row => row.service.date === first.date && row.service.service === first.service), 'at your next service') };
  }

  return { kind: 'answer', answer: rows.length ? answerForRows(rows, 'in the selected month') : later(month, ownRows(coming, memberName), today) };
}

module.exports = { answerPersonalSchedule };
