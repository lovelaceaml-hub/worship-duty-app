'use strict';

const clean = value => typeof value === 'string' ? value.trim() : '';

function isoDate(value) {
  return /^20\d\d-\d\d-\d\d$/.test(clean(value)) ? value : '';
}

function addDays(iso, days) {
  const date = new Date(iso + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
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

function timeLabel(value) {
  const time = clean(value);
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(time);
  if (!match) return time;
  const hour = Number(match[1]);
  const minute = match[2];
  return (hour % 12 || 12) + ':' + minute + ' ' + (hour < 12 ? 'AM' : 'PM');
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
    .map(([duty]) => ({ service, duty })))
    .sort((a, b) => a.service.date.localeCompare(b.service.date) ||
      startMinutes(a.service) - startMinutes(b.service));
}

function startMinutes(service) {
  const time = clean(service.time);
  const match = /^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i.exec(time);
  if (!match) return ({ morning: 0, afternoon: 1, evening: 2 })[clean(service.service).toLowerCase()] ?? 99;
  let hour = Number(match[1]);
  if (match[3]) hour = hour % 12 + (/PM/i.test(match[3]) ? 12 : 0);
  return hour * 60 + Number(match[2]);
}

function rowLabel({ service, duty }, longDate = false) {
  const time = timeLabel(service.time);
  return '- ' + duty + ' · ' + serviceLabel(service.service) + ', ' + dateLabel(service.date, longDate) +
    (time ? ' at ' + time : '');
}

function answerForRows(rows, scope) {
  if (!rows.length) return 'I don’t see any upcoming assignments for you ' + scope + '.';
  if (rows.length === 1) return 'You are assigned to ' + rows[0].duty + ' at ' + serviceLabel(rows[0].service.service) +
    ' on ' + dateLabel(rows[0].service.date, true) + (rows[0].service.time ? ' at ' + timeLabel(rows[0].service.time) : '') + '.';
  return 'You have ' + rows.length + ' upcoming duties ' + scope + ':\n' + rows.map(row => rowLabel(row, true)).join('\n');
}

function answerPersonalSchedule({ question, context }) {
  const text = clean(question);
  const today = isoDate(context?.today);
  const month = /^20\d\d-(?:0[1-9]|1[0-2])$/.test(clean(context?.month)) ? context.month : today.slice(0, 7);
  const memberName = clean(context?.memberName);
  if (!today || !month || !memberName || !personalScheduleIntent(text)) return null;

  const services = (Array.isArray(context.services) ? context.services : [])
    .filter(service => isoDate(service?.date) && service.date.startsWith(month));
  const rows = ownRows(services, memberName);
  const date = selectedDate(text, today);
  const hasUnsupportedTimeScope = /\b(?:yesterday|this\s+week|next\s+week|last\s+week|next\s+month|last\s+month|on\s+\d{1,2}(?:\/|\s)|(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2})\b/i.test(text) ||
    /\b(?:this|next|last)\s+(?:monday|tuesday|wednesday|thursday|friday|sunday)\b/i.test(text);
  if (hasUnsupportedTimeScope) return null;
  if (date) {
    if (!date.startsWith(month)) return { kind: 'answer', answer: 'That date is outside the selected ' + monthLabel(month) +
      ' plan. Select that month to check your assignments.' };
    const dayRows = rows.filter(row => row.service.date === date);
    return { kind: 'answer', answer: answerForRows(dayRows, 'on ' + dateLabel(date, true)) };
  }

  if (/\bat\s+the\s+next\s+service\b/i.test(text)) {
    const service = services.slice().sort((a, b) => a.date.localeCompare(b.date) || startMinutes(a) - startMinutes(b))[0];
    if (!service) return { kind: 'answer', answer: 'There are no upcoming services in the selected month.' };
    const serviceRows = rows.filter(row => row.service.date === service.date && row.service.service === service.service);
    if (!serviceRows.length) return { kind: 'answer', answer: 'You have no assignment at the next service, ' + serviceLabel(service.service) +
      ' on ' + dateLabel(service.date, true) + (service.time ? ' at ' + timeLabel(service.time) : '') + '.' };
    return { kind: 'answer', answer: answerForRows(serviceRows, 'at the next service') };
  }

  if (/\bmy\s+next\s+service\b/i.test(text) || /\bnext\s+service\s+i\s+(?:serve|am\s+serving)\b/i.test(text) ||
      /\b(?:when|where)\s+(?:am\s+i|do\s+i)\s+(?:serve|serving)\s+next\b/i.test(text)) {
    if (!rows.length) return { kind: 'answer', answer: answerForRows(rows, 'in the selected month') };
    const first = rows[0].service;
    return { kind: 'answer', answer: answerForRows(rows.filter(row => row.service.date === first.date && row.service.service === first.service), 'at your next service') };
  }

  return { kind: 'answer', answer: answerForRows(rows, 'in the selected month') };
}

module.exports = { answerPersonalSchedule };
