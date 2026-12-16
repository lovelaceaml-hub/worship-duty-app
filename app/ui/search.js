/* One search for everything: the search button in the header (shown on the
   Tasks page, where it takes the Tasks button's place), or Cmd+K or Ctrl+K
   from any screen with no sheet open, opens a full-height sheet with a
   field. It looks, on this device, through what the
   app has already loaded: people, services (by day or name: "sat",
   "dec 12", "tuesday evening"), duties ("usher"), songs by number or title
   (presiders and song editors), and the app's pages. Results come in small
   groups with the matching text in bold; the arrow keys move and Enter
   opens. The last five searches are kept on this device for each member.

   It shows only what the member could already see: a member page only to a
   leader of that member's department, songs only with the Presider tab, and
   for a Children's Teachers-only member, only that department's duties.

   Leaders also get Actions: "fill sat" opens that service and runs Fill
   gaps, "who's free sat" lists who is free from the department lists, and
   "new service" opens the New service form. Each uses the app's own path. */
import { html, raw, esc } from '../html.js';
import { defineActions } from '../actions.js';
import { loadSongSeed } from '../presider/assets.js';
import { notice } from './banners.js';
import { problem } from '../firebase.js';
import { data, ui, session, nameOf, readJSON, writeJSON, onMemberChange } from '../store.js';
import { goTo, render } from '../render.js';
import { openTab } from '../navigation.js';
import { draftOnly } from '../preview.js';
import { ACCOUNT_VIEWS } from './header.js';
import { DEPARTMENTS, ALL_DUTIES, dutyName, departmentOf, departmentNamed } from '../config/duties.js';
import { serviceId, byStart, upcoming, isUpcoming, serviceClock, dutiesOf } from '../lib/services.js';
import { todayISO, shortDate } from '../lib/dates.js';
import { parseDay } from '../lib/day-query.js';
import { hasDuty } from '../lib/worship.js';
import { fillDuties } from '../lib/fill.js';
import { availabilityOn, timeKey, candidates } from '../lib/availability.js';
import { managedDepartments, canCreateService, canEditDuty, onlyDepartment } from '../services/access.js';
import { roster, loadRoster, profileNamed } from '../services/rosters.js';
import { openService } from '../screens/manage/services.js';
import { draftEmptyDuties } from '../screens/manage/plan-fill.js';
import { setManagedDepartment } from '../screens/manage/scope.js';
import { planner } from '../presider/state.js';
import { songNumber } from '../presider/catalog.js';
import { icon } from './icons.js';
import { scheduleAt } from '../screens/schedule/index.js';

const RECENT_KEY = 'wds-search-recent';
const RECENT_MAX = 5;
const PER_GROUP = 5;

const state = { query: '', groups: [], items: [], active: -1, detail: null, sheet: null, token: 0 };

/* ---- who may see what ---- */

const verified = () => session.status === 'verified';
const tabShown = name => { const button = document.querySelector(`nav.tabs [data-tab="${name}"]`); return !!button && !button.hidden; };
const leader = () => verified() && !draftOnly && tabShown('manage') && managedDepartments().length > 0;
const leaderDepartments = () => managedDepartments().filter(name => name !== 'All');
/* Duties this member sees anywhere in the app. */
function visibleDuties() {
  const only = onlyDepartment();
  return only ? (departmentNamed(only) || { duties: [] }).duties : ALL_DUTIES;
}

/* ---- matching and bold ---- */

const plain = text => String(text || '').toLowerCase().replace(/[.’']/g, '').replace(/\s+/g, ' ').trim();
const wordsOf = query => plain(query).split(' ').filter(Boolean);
const hasAll = (text, words) => { const value = plain(text); return words.length > 0 && words.every(word => value.includes(word)); };
const reEscape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/* `text` with each of `words` in bold (dots and apostrophes may sit inside a name). */
function mark(text, words) {
  const value = String(text == null ? '' : text);
  if (!words.length) return esc(value);
  const pattern = new RegExp('(' + words.map(word => word.split('').map(reEscape).join('[.’\']?')).join('|') + ')', 'ig');
  return raw(value.split(pattern).map((part, index) => index % 2 ? '<b>' + esc(part) + '</b>' : esc(part)).join(''));
}
const bold = text => raw('<b>' + esc(text) + '</b>');

const serviceLine = service => shortDate(service.date) + ' · ' + service.service;

/* ---- going places ---- */

function openScheduleAt(service) {
  scheduleAt(service);
  if (ui.tab === 'schedule') render(); else goTo('schedule');
}

function openAccount(view) {
  if (!goTo('my', { account: view })) return;
  document.querySelector('#view h2')?.focus({ preventScroll: true });
}

/* The department page of a member, for a leader of their department. */
function manageableDepartment(name) {
  const allowed = leaderDepartments();
  return allowed.find(department => (data.rosters[department] || []).includes(name) || roster(department).some(profile => profile.memberName === name)) || '';
}

function openMember(name, department) {
  if (!setManagedDepartment(department)) return;
  ui.manage = 'departments';
  ui.manageBack = '';
  if (!goTo('manage')) return;
  loadRoster(department).then(() => {
    const profile = profileNamed(department, name);
    if (!profile || ui.tab !== 'manage' || ui.manage !== 'departments') return;
    ui.departmentView = { department, uid: profile.memberUid };
    render();
    window.scrollTo({ top: 0 });
  });
}

function whenMounted(selector, wait = 5000) {
  const start = Date.now();
  return new Promise(resolve => {
    const look = () => {
      const el = document.querySelector(selector);
      if (el) resolve(el);
      else if (Date.now() - start > wait) resolve(null);
      else setTimeout(look, 50);
    };
    look();
  });
}

async function openSong(song) {
  if (!goTo('songs')) return;
  if (!await whenMounted('#song-root[data-mounted]') || ui.tab !== 'songs') return;
  // Home is where songs are found: the song, with who sang it and when open.
  (await import('../presider/index.js')).showSong(songNumber(song), song.id);
}

/* ---- songs (the New Song list, loaded once when a presider searches) ---- */

let seedLoading = null;
function songs() {
  if (planner.songs.length) return planner.songs;
  return (window.SONG_SEED && window.SONG_SEED.songs) || [];
}
function loadSongs() {
  if (songs().length || seedLoading) return;
  seedLoading = loadSongSeed().then(() => { if (state.sheet?.open) paint(); },
    () => { seedLoading = null; });
}

/* ---- the results ---- */

function upcomingOn(dates, label) {
  return data.services.filter(service => dates.includes(service.date) && (!label || service.service === label)).sort(byStart);
}

/* "fill sat", "who's free tuesday", "new service". */
function actions(query) {
  if (!leader()) return [];
  const text = plain(query);
  const out = [];
  const today = todayISO();
  const fillable = DEPARTMENTS.some(department => department.duties.some(canEditDuty));
  const fill = /^fill(?: (.*))?$/.exec(text);
  const free = /^(?:whos|who is) free(?: (.*))?$/.exec(text);
  if (fill && fillable) {
    const day = fill[1] && parseDay(fill[1], today);
    if (!fill[1]) out.push({ title: html`<b>fill</b> a day`, sub: 'Type a day, like "fill sat"', complete: 'fill ' });
    (day ? upcomingOn(day.dates, day.label).filter(isUpcoming) : []).forEach(service => out.push({
      title: html`<b>Fill gaps</b> · ${serviceLine(service)}`, sub: 'Opens the service and proposes people for its empty duties',
      run: () => { if (openService(serviceId(service))) draftEmptyDuties({ date: service.date, service: service.service }).catch(error => notice('Fill did not finish: ' + problem(error), true)); }
    }));
  }
  if (free) {
    const day = free[1] && parseDay(free[1], today);
    if (!free[1]) out.push({ title: html`<b>who's free</b> on a day`, sub: 'Type a day, like "who\'s free sat"', complete: 'who\'s free ' });
    (day ? upcomingOn(day.dates, day.label) : []).forEach(service => out.push({
      title: html`<b>Who's free</b> · ${serviceLine(service)}`, sub: 'From your department lists and their availability',
      detail: () => whoIsFree(service)
    }));
  }
  if (!fill && !free) {
    if (text.length >= 2 && 'fill'.startsWith(text)) out.push({ title: mark('fill a day', [text]), sub: 'Fill gaps for a service', complete: 'fill ' });
    if (text.length >= 2 && ('whos free'.startsWith(text) || 'who is free'.startsWith(text))) out.push({ title: mark('who\'s free on a day', wordsOf(query)), sub: 'Members free for a service', complete: 'who\'s free ' });
  }
  if (text.length >= 2 && 'new service'.startsWith(text) && canCreateService()) {
    out.push({ title: mark('New service', wordsOf(query)), sub: 'Opens the New service form in Manage', run: () => {
      ui.manage = 'home';
      ui.manageBack = '';
      ui.departmentView = null;
      ui.plan.adding = true;
      if (ui.tab === 'manage') render(); else goTo('manage');
    } });
  }
  return out;
}

function people(query) {
  const words = wordsOf(query);
  if (!words.length) return [];
  const only = onlyDepartment();
  const duties = visibleDuties();
  const seen = name => !only || (data.rosters[only] || []).includes(name) ||
    data.services.some(service => duties.some(duty => (service.assignments || {})[duty] === name));
  const next = upcoming(data.services);
  return data.members.filter(name => hasAll(nameOf(name), words) && seen(name)).slice(0, PER_GROUP + 1).map(name => {
    const department = leader() ? manageableDepartment(name) : '';
    const mine = dutiesOf(name, next).filter(item => duties.includes(item.duty));
    const sub = department ? department + ' · member page'
      : mine.length ? 'Next: ' + dutyName(mine[0].duty) + ' · ' + serviceLine(mine[0].service) : 'No duties coming up';
    if (name === ui.me) return { title: mark(nameOf(name), words), sub: 'You · My Duty', run: () => openTab('my') };
    if (department) return { title: mark(nameOf(name), words), sub, run: () => openMember(name, department) };
    return { title: mark(nameOf(name), words), sub, detail: () => ({
      title: nameOf(name), note: mine.length ? 'Coming up' : 'No duties coming up',
      groups: [{ label: 'Serves', items: mine.slice(0, 10).map(item => ({ title: html`${serviceLine(item.service)}`, sub: dutyName(item.duty), run: () => openScheduleAt(item.service) })) }]
    }) };
  });
}

function services(query) {
  const text = plain(query);
  if (!text) return [];
  const day = parseDay(text, todayISO());
  if (day) {
    return upcomingOn(day.dates, day.label).map(service => ({
      title: html`${bold(shortDate(service.date))} · ${day.label ? bold(service.service) : service.service}`,
      sub: [service.worship, serviceClock(service)].filter(Boolean).join(' · '),
      run: () => openScheduleAt(service)
    }));
  }
  const words = wordsOf(query);
  if (text.length < 3) return [];
  return upcoming(data.services).filter(service => hasAll(service.service + ' ' + (service.worship || ''), words)).slice(0, PER_GROUP).map(service => ({
    title: html`${shortDate(service.date)} · ${mark(service.service, words)}`,
    sub: html`${mark(service.worship || '', words)}${service.worship ? ' · ' : ''}${serviceClock(service)}`,
    run: () => openScheduleAt(service)
  }));
}

function duties(query) {
  const words = wordsOf(query);
  if (!words.length || plain(query).length < 2) return [];
  const next = upcoming(data.services);
  return visibleDuties().filter(duty => hasAll(dutyName(duty), words)).slice(0, PER_GROUP).map(duty => {
    const rows = next.filter(service => hasDuty(service, duty)).slice(0, 10);
    const first = rows.find(service => (service.assignments || {})[duty]);
    return {
      title: mark(dutyName(duty), words),
      sub: first ? 'Next: ' + nameOf(first.assignments[duty]) + ' · ' + serviceLine(first) : (departmentOf(duty) || {}).name,
      detail: () => ({
        title: dutyName(duty), note: (departmentOf(duty) || {}).name,
        groups: [{ label: 'Coming up', items: rows.map(service => ({
          title: html`${serviceLine(service)}`, sub: (service.assignments || {})[duty] ? nameOf(service.assignments[duty]) : 'Open',
          run: () => openScheduleAt(service)
        })) }]
      })
    };
  });
}

function songResults(query) {
  if (!verified() || !tabShown('songs')) return [];
  loadSongs();
  const text = plain(query).replace(/^#/, '');
  if (!text) return [];
  const words = wordsOf(text);
  const number = /^a?\d+$/.test(text);
  const list = songs().filter(song => number
    ? songNumber(song).toLowerCase().replace(/^0+/, '').startsWith(text.replace(/^0+/, '')) || String(song.number).replace(/^0+/, '') === text.replace(/^0+/, '')
    : text.length >= 3 && hasAll(song.title, words));
  return list.slice(0, PER_GROUP).map(song => ({
    title: number ? html`${bold(songNumber(song))} ${song.title}` : html`${songNumber(song)} ${mark(song.title, words)}`,
    sub: song.category || 'Song', run: () => openSong(song)
  }));
}

function pages(query) {
  const words = wordsOf(query);
  if (!words.length) return [];
  // [label, open, other words that find it]
  const list = [['My Duty', () => openTab('my'), 'my duties'], ['Schedule', () => openTab('schedule'), 'calendar department']];
  if (verified() && !draftOnly) {
    list.push(['Availability', () => openAccount('availability')], ['Settings', () => openAccount('settings')]);
    if (ACCOUNT_VIEWS.help) list.push(['How the app works', () => openAccount('help'), 'help guide tour questions']);
  }
  if (tabShown('songs')) list.push(['Presider', () => openTab('songs')]);
  if (tabShown('manage')) list.push(['Manage', () => openTab('manage')]);
  return list.filter(([label, , more = '']) => hasAll(label + ' ' + more, words)).map(([label, run]) => ({ title: mark(label, words), sub: 'Page', run }));
}

/* Members free for one service, from the lists of the departments this
   leader looks after: active, schedulable, available at that time (their
   availability) and not serving there yet, with the open duties Fill could
   give them there. */
function whoIsFree(service) {
  const departments = leaderDepartments();
  const pending = departments.some(name => !roster(name).length);
  const build = () => {
    const wanted = fillDuties(data.services, todayISO())(service);
    const assignments = service.assignments || {};
    const serving = new Set(Object.values(assignments).filter(Boolean));
    const groups = departments.map(department => {
      const open = wanted.filter(duty => (departmentOf(duty) || {}).name === department && !assignments[duty] && canEditDuty(duty));
      const free = roster(department).filter(profile => profile.status === 'active' && profile.schedulable === true &&
        availabilityOn(profile, service.date, timeKey(service)) === 'available' && !serving.has(profile.memberName));
      return { label: department, items: free.map(profile => {
        const can = open.filter(duty => candidates(service, duty, [profile], assignments).length);
        // Everyone listed is free; only what they could take is worth a line.
        return { title: html`${nameOf(profile.memberName)}`, sub: can.length ? 'Can take ' + can.map(dutyName).join(', ') : '', run: () => openMember(profile.memberName, department) };
      }) };
    }).filter(group => group.items.length);
    return { title: 'Who\'s free', note: serviceLine(service) + (groups.length ? '' : ' · no one on your lists is free'), groups };
  };
  if (!pending) return build();
  const token = ++state.token;
  Promise.all(departments.map(name => loadRoster(name))).then(() => {
    if (token !== state.token || !state.detail || !state.sheet?.open) return;
    state.detail = build();
    paint();
  });
  return { title: 'Who\'s free', note: serviceLine(service) + ' · reading the lists…', groups: [] };
}

/* ---- recent searches, per member on this device ---- */

function recent() {
  const all = readJSON(RECENT_KEY, {});
  return Array.isArray(all[ui.me]) ? all[ui.me] : [];
}
function remember(query) {
  const text = String(query || '').trim();
  if (!text || !ui.me) return;
  const all = readJSON(RECENT_KEY, {});
  all[ui.me] = [text].concat(recent().filter(item => item.toLowerCase() !== text.toLowerCase())).slice(0, RECENT_MAX);
  writeJSON(RECENT_KEY, all);
}

function results(query) {
  if (!String(query).trim()) {
    const items = recent().map(text => ({ title: html`${text}`, sub: '', complete: text, recent: true }));
    return items.length ? [{ label: 'Recent', items }] : [];
  }
  return [
    ['Actions', actions(query)],
    ['People', people(query).slice(0, PER_GROUP)],
    ['Services', services(query)],
    ['Duties', duties(query)],
    ['Songs', songResults(query)],
    ['Pages', pages(query)]
  ].filter(([, items]) => items.length).map(([label, items]) => ({ label, items }));
}

/* ---- the sheet ---- */

const ICON = String(icon('search'));

function sheet() {
  if (state.sheet) return state.sheet;
  const dialog = document.createElement('dialog');
  dialog.className = 'search-sheet';
  dialog.setAttribute('aria-label', 'Search');
  dialog.innerHTML = String(html`<div class="search-bar" role="search">
      <label class="search-field">${raw(ICON)}<span class="sr-only">Search</span>
        <input type="search" id="search-field" role="combobox" aria-expanded="false" aria-controls="search-results" aria-autocomplete="list"
          placeholder="People, services, duties, songs" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go"></label>
      <button type="button" class="search-cancel" data-search="close">Cancel</button>
    </div>
    <div class="search-body"><div class="search-detail-head" hidden></div><div id="search-results" class="search-results" role="listbox" aria-label="Results" hidden></div><div class="search-prompt"></div></div>
    <p class="sr-only" role="status" aria-live="polite" data-search="status"></p>`);
  document.body.appendChild(dialog);
  const field = dialog.querySelector('#search-field');
  field.addEventListener('input', () => { state.query = field.value; state.detail = null; state.active = -1; paint(); });
  field.addEventListener('keydown', onKey);
  dialog.addEventListener('cancel', event => { if (state.detail) { event.preventDefault(); back(); } });
  dialog.addEventListener('close', () => { state.detail = null; state.token++; document.documentElement.removeAttribute('data-search-open'); });
  dialog.addEventListener('click', event => {
    if (event.target === dialog || event.target.closest('[data-search="close"]')) { dialog.close(); return; }
    if (event.target.closest('[data-search="back"]')) { back(); return; }
    const option = event.target.closest('[role="option"]');
    if (option) choose(Number(option.dataset.index));
  });
  state.sheet = dialog;
  return dialog;
}

function back() {
  state.detail = null;
  state.active = -1;
  state.token++;
  paint();
  state.sheet.querySelector('#search-field').focus();
}

function paint() {
  const dialog = state.sheet;
  if (!dialog) return;
  const groups = state.detail ? state.detail.groups : results(state.query);
  state.groups = groups;
  state.items = groups.flatMap(group => group.items);
  if (state.active >= state.items.length) state.active = state.items.length - 1;
  const head = dialog.querySelector('.search-detail-head');
  head.hidden = !state.detail;
  head.innerHTML = state.detail ? String(html`<button type="button" class="search-back" data-search="back" aria-label="Back to results">
      ${icon('chevron-left')}</button>
    <div><h2>${state.detail.title}</h2>${state.detail.note ? html`<p>${state.detail.note}</p>` : ''}</div>`) : '';
  let index = 0;
  const list = dialog.querySelector('#search-results');
  const query = String(state.query).trim();
  list.hidden = !state.items.length;
  list.innerHTML = String(state.items.length ? html`${groups.map((group, g) => html`<div class="search-group" role="group" aria-labelledby="search-group-${g}">
      <p class="search-group-label" id="search-group-${g}" role="presentation">${group.label}</p>
      ${group.items.map(item => {
        const at = index++;
        return html`<div class="search-option${item.recent ? ' is-recent' : ''}" role="option" id="search-option-${at}" data-index="${at}" aria-selected="${at === state.active}">
          <span class="search-title">${item.title}</span>${item.sub ? html`<span class="search-sub">${item.sub}</span>` : ''}
          ${item.detail || item.complete ? icon('chevron-right', { className: 'search-chevron' }) : ''}</div>`;
      })}</div>`)}` : '');
  dialog.querySelector('.search-prompt').innerHTML = String(state.items.length || state.detail ? '' : query
      ? html`<p class="search-empty">Nothing matches “${query}”.</p>`
      : html`<p class="search-empty">Try a name, “sat”, “dec 12”, “usher”${tabShown('songs') ? ' or a song number' : ''}.${leader() ? html`<br>Leaders: “fill sat”, “who’s free sat”, “new service”.` : ''}</p>`);
  const field = dialog.querySelector('#search-field');
  field.setAttribute('aria-expanded', String(!list.hidden));
  if (state.active >= 0) field.setAttribute('aria-activedescendant', 'search-option-' + state.active);
  else field.removeAttribute('aria-activedescendant');
  const status = dialog.querySelector('[data-search="status"]');
  const words = state.items.length ? state.items.length + (state.items.length === 1 ? ' result' : ' results') : (query ? 'No results' : '');
  if (status.textContent !== words) status.textContent = words;
}

function move(step) {
  if (!state.items.length) return;
  const count = state.items.length;
  state.active = state.active < 0 ? (step > 0 ? 0 : count - 1) : (state.active + step + count) % count;
  paint();
  state.sheet.querySelector('#search-option-' + state.active)?.scrollIntoView({ block: 'nearest' });
}

function onKey(event) {
  if (event.key === 'ArrowDown') { event.preventDefault(); move(1); }
  else if (event.key === 'ArrowUp') { event.preventDefault(); move(-1); }
  else if (event.key === 'Enter') {
    event.preventDefault();
    if (state.items.length) choose(state.active < 0 ? 0 : state.active);
  }
}

function choose(index) {
  const item = state.items[index];
  if (!item) return;
  const field = state.sheet.querySelector('#search-field');
  if (item.complete != null) {
    field.value = state.query = item.complete;
    state.detail = null;
    state.active = -1;
    paint();
    field.focus();
    return;
  }
  if (!state.detail) remember(state.query);
  if (item.detail) {
    state.detail = item.detail();
    state.active = -1;
    paint();
    field.focus();
    return;
  }
  state.sheet.close();
  item.run();
}

function openSearch() {
  if (!ui.me) return;
  const dialog = sheet();
  const field = dialog.querySelector('#search-field');
  state.detail = null;
  state.active = -1;
  state.query = field.value = '';
  paint();
  if (!dialog.open) dialog.showModal();
  document.documentElement.setAttribute('data-search-open', '');
  field.focus();
}

/* Another member on this device starts with the sheet closed. */
onMemberChange(() => { if (state.sheet?.open) state.sheet.close(); state.query = ''; });

defineActions({
  'search-open': { public: true, allowed: () => !!ui.me, run: () => openSearch() }
});

/* Ctrl+K or ⌘K opens it from anywhere; the pill's keycaps say Ctrl off a Mac. */
if (!/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)) document.querySelectorAll('[data-search-mod]').forEach(key => { key.textContent = 'Ctrl'; });
document.addEventListener('keydown', event => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k' && ui.me && !state.sheet?.open) {
    event.preventDefault();
    openSearch();
  }
});
