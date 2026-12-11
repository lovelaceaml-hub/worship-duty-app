/* Reading a day out of a few typed words, for the app's search: "sat",
   "tuesday", "today", "tomorrow", "dec 12", "12 december", "12/13",
   "2026-12-13", each optionally with a service label ("sat evening").
   parseDay returns { dates, label, words } or null when the text names no
   day. A weekday is the next one from today (today included); a date
   without a year is this year's, or next year's once it is more than two
   months past. `words` is the text that named the day, for bold. */
import { addDays } from './dates.js';

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const LABELS = [['early morning', 'Early Morning'], ['morning', 'Morning'], ['afternoon', 'Afternoon'], ['evening', 'Evening'], ['commemoration', 'Commemoration']];

const pad = n => String(n).padStart(2, '0');

function weekday(word) {
  if (word.length < 3) return -1;
  const short = { tues: 2, thur: 4, thurs: 4, weds: 3 };
  if (word in short) return short[word];
  return WEEKDAYS.findIndex(name => name.startsWith(word));
}

function month(word) {
  if (word.length < 3) return -1;
  return MONTHS.findIndex(name => name.startsWith(word.replace(/\.$/, '')));
}

function validDate(year, m, d) {
  const iso = year + '-' + pad(m + 1) + '-' + pad(d);
  const date = new Date(iso + 'T12:00:00Z');
  return date.getUTCMonth() === m && date.getUTCDate() === d ? iso : '';
}

/* This year's date, or next year's once this year's is over two months past. */
function nearest(m, d, today) {
  const year = Number(today.slice(0, 4));
  const iso = validDate(year, m, d);
  if (!iso) return '';
  return iso < addDays(today, -62) ? validDate(year + 1, m, d) : iso;
}

function dayOf(text, today) {
  if (!text) return '';
  if (text === 'today' || text === 'tonight') return today;
  if (text === 'tomorrow' || text === 'tmrw' || text === 'tmr') return addDays(today, 1);
  if (text === 'yesterday') return addDays(today, -1);
  let match = /^(this |next )?([a-z]+)$/.exec(text);
  if (match) {
    const day = weekday(match[2]);
    if (day !== -1) {
      const now = new Date(today + 'T12:00:00Z').getUTCDay();
      let ahead = (day - now + 7) % 7;
      if (match[1] === 'next ' && ahead === 0) ahead = 7;
      return addDays(today, ahead);
    }
  }
  match = /^([a-z]+\.?) (\d{1,2})(st|nd|rd|th)?$/.exec(text);
  if (match && month(match[1]) !== -1) return nearest(month(match[1]), Number(match[2]), today);
  match = /^(\d{1,2})(st|nd|rd|th)? (of )?([a-z]+\.?)$/.exec(text);
  if (match && month(match[4]) !== -1) return nearest(month(match[4]), Number(match[1]), today);
  match = /^(\d{1,2})\/(\d{1,2})(\/(\d{2}|\d{4}))?$/.exec(text);
  if (match) {
    const [m, d] = [Number(match[1]) - 1, Number(match[2])];
    if (!match[4]) return nearest(m, d, today);
    const year = match[4].length === 2 ? 2000 + Number(match[4]) : Number(match[4]);
    return validDate(year, m, d);
  }
  match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (match) return validDate(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return '';
}

export function parseDay(input, today) {
  let text = String(input || '').toLowerCase().replace(/[,]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  let label = '';
  for (const [word, name] of LABELS) {
    const at = (' ' + text + ' ').indexOf(' ' + word + ' ');
    if (at !== -1) {
      label = name;
      text = (text.slice(0, at) + text.slice(at + word.length)).replace(/\s+/g, ' ').trim();
      break;
    }
  }
  if (!label && / (am|pm)$/.test(text)) {
    label = text.endsWith('am') ? 'Morning' : 'Evening';
    text = text.slice(0, -3).trim();
  }
  const date = dayOf(text, today);
  if (!date) return null;
  return { dates: [date], label, words: text };
}
