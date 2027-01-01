/* Throwaway device check: runs the attachment cases in whatever browser opens
   the page with ?auto=1 and posts the results. Made-up data only. */
import { fb } from '/app/firebase.js';
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (test, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = test(); if (v) return v; await wait(60); } throw new Error('timed out: ' + test); };
const $ = s => document.querySelector(s);
const chat = () => $('#schedule-assistant-dialog');
const schedule = new URLSearchParams(location.search).get('auto') === 'schedule';
const choir = new URLSearchParams(location.search).get('auto') === 'choir';
const who = choir ? 'B. Adam' : 'S. Grace';
if (choir) { const Real = Date, off = Real.parse('2026-07-07T19:00:00Z') - Real.now(); window.Date = class extends Real { constructor(...a) { a.length ? super(...a) : super(Real.now() + off); } static now() { return Real.now() + off; } }; }
let sent = [], releaseHistory = null, slow = false;
until(() => fb.callable).then(() => {
  const real = fb.callable;
  fb.callable = name => name !== 'plannerAssistant' ? real(name) : async payload => {
    if (payload.kind === 'history') { if (slow) await new Promise(r => { releaseHistory = r; }); return { data: { kind: 'history', turns: [] } }; }
    if (schedule || choir) return askServer(payload);
    let what = payload.kind;
    if (payload.kind === 'image') {
      const image = new Image(); image.src = 'data:' + payload.source.mimeType + ';base64,' + payload.source.data; await image.decode();
      what += ' ' + payload.source.mimeType + ' ' + image.naturalWidth + 'x' + image.naturalHeight + ' ' + Math.round(payload.source.data.length * 3 / 4 / 1024) + ' KB';
    }
    sent.push(what);
    return { data: { kind: 'import', rows: [], skipped: 0, reasons: [], skippedDetails: [], documentType: 'unknown', documentNote: 'Received ' + what, items: [] } };
  };
  window.__deviceReady = true;
});
const fire = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true }));
async function signIn() {
  await until(() => $('#site-passcode') || $('#sign-in-member') || !$('nav.tabs').hidden);
  if (!$('#site-passcode') && !$('#sign-in-member')) return;
  if ($('#site-passcode')) { $('#site-passcode').value = '2468'; $('form[data-act="site-unlock"] button').click(); }
  const pick = await until(() => $('#sign-in-member')); pick.value = [...pick.options].find(o => o.textContent.includes(who)).value; fire(pick, 'change');
  $('#sign-in-pin').value = '1234'; $('form[data-act="sign-in"] button').click();
  await until(() => !$('nav.tabs').hidden); await wait(500);
}
async function one(name, option, { typed = false, refresh = false } = {}) {
  sent = []; slow = refresh; releaseHistory = null;
  (await until(() => $('.assistant-launch'))).click(); await until(() => chat().open); await wait(300);
  if (typed) { const q = $('#assistant-question'); q.focus(); q.value = 'Read this please'; fire(q, 'input'); }
  $('.assistant-add').click(); await wait(100);
  const input = $('#assistant-' + option);                       // the picker is now "open" on this input
  const type = { jpg: 'image/jpeg', heic: 'image/heic', csv: 'text/csv', pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }[name.split('.')[1]];
  const file = new File([await (await fetch('/tests/fake/files/' + name)).blob()], name, { type });
  if (refresh && releaseHistory) { releaseHistory(); await wait(400); }
  const before = chat().querySelectorAll('.assistant-message').length;
  const data = new DataTransfer(); data.items.add(file); input.files = data.files; fire(input, 'input'); fire(input, 'change');
  const shown = await until(() => {
    if (chat().querySelector('.assistant-header').hasAttribute('data-busy')) return '';
    const said = chat().querySelector('.assistant-error, .assistant-xlsx-picker strong');
    if (said) return said.textContent.trim();
    const all = chat().querySelectorAll('.assistant-message');
    return all.length > before && all[all.length - 1].querySelector('.assistant-result')?.textContent.replace(/\s+/g, ' ').trim();
  }, 25000).catch(() => 'NOTHING SHOWN');
  const kept = $('#assistant-question').value;
  if (chat().querySelector('[data-act="assistant-xlsx-cancel"]')) { chat().querySelector('[data-act="assistant-xlsx-cancel"]').click(); }
  $('[data-act="assistant-close"]').click(); await wait(400);
  return { name, option, typed, refresh, sizeKB: Math.round(file.size / 1024), sent: [...sent], shown, kept };
}
async function askServer(payload) {
  const docs = Object.fromEntries(['app/', 'schedule/'].flatMap(p => window.__fake.paths(p)).map(p => [p, window.__fake.get(p)]));
  const answer = await (await fetch('/device-planner', { method: 'POST', body: JSON.stringify({ payload, docs, who }) })).json();
  if (answer.error) throw Object.assign(new Error(answer.error.message), answer.error);
  return answer;
}
async function choirRun(out) {
  const check = (name, ok, seen = '') => out.results.push({ schedule: true, name, ok: !!ok, seen: String(seen).replace(/\s+/g, ' ').slice(0, 300) });
  const day = '2026-07-18_', feast = '2026-07-24_commemoration';
  const songAt = id => window.__fake.get('schedule/' + id).choirSong || '';
  const put = (id, value) => window.__fake.set('schedule/' + id, { ...window.__fake.get('schedule/' + id), ...value });
  put(day + 'morning', { choirSong: '' }); put(day + 'afternoon', { choirSong: '' }); put(day + 'evening', { choirSong: '99 The Old Song' });
  window.__fake.set('schedule/' + feast, { date: '2026-07-24', service: 'Commemoration', worship: 'Made Up Feast', assignments: {}, choirSong: '' });
  await wait(500);
  (await until(() => $('.assistant-launch'))).click(); await until(() => chat().open); await wait(300);
  const idle = async () => { await wait(150); await until(() => !chat().querySelector('.assistant-header').hasAttribute('data-busy')); };
  const last = () => [...chat().querySelectorAll('.assistant-result')].pop();
  const boxes = () => [...last().querySelectorAll('.assistant-changes input')];
  const button = () => last().querySelector('[data-act="assistant-songs-save"]');
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 40; canvas.getContext('2d').fillRect(0, 0, 40, 40);
  const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
  const data = new DataTransfer(); data.items.add(new File([blob], 'songs.png', { type: 'image/png' }));
  $('#assistant-photos').files = data.files; fire($('#assistant-photos'), 'change'); await idle();
  check('photo of a choir list: four songs, empty services ticked, the other two wait', boxes().map(b => b.checked).join() === 'true,true,false,false', last().textContent);
  const row = boxes()[3].closest('label').getBoundingClientRect(), save = button().getBoundingClientRect();
  check('rows and Save fit the screen and are easy to tap', row.right <= innerWidth + 1 && row.height >= 44 && save.right <= innerWidth + 1 && save.height >= 44, [row.width, row.height, save.height].map(Math.round).join('x'));
  check('the day with one service says so', /only service that day/.test(boxes()[3].closest('label').textContent));
  const q = $('#assistant-question'); q.focus(); q.value = 'Add to the schedule'; fire(q, 'input'); await wait(50); $('.assistant-send').click(); await idle();
  check('"Add to the schedule" shows the same review, nothing saved', boxes().length === 4 && /The review is below/.test(chat().textContent) && !songAt(day + 'morning'), last().textContent);
  boxes()[3].click(); await wait(100); button().click(); await wait(200); await idle();
  check('Save puts the ticked songs in and leaves the other', songAt(day + 'morning') === '001 Holy and Honorable Day' && songAt(day + 'afternoon') === 'A Song Without a Number' && songAt(feast) === 'App 7 A Made Up Feast Song' && songAt(day + 'evening') === '99 The Old Song', last().textContent);
  last().querySelector('[data-act="assistant-songs-undo"]').click(); await wait(200); await idle();
  check('Undo empties them again', !songAt(day + 'morning') && !songAt(day + 'afternoon') && !songAt(feast), last().textContent);
  const table = new DataTransfer(); table.items.add(new File(['Date,Service,Parking 1,Offering 2,Parking 9\n7/18/2026,Afternoon,B. Jonah,S. Dorcas,B. Amos'], 'duties.csv', { type: 'text/csv' }));
  $('#assistant-file').files = table.files; fire($('#assistant-file'), 'change'); await idle();
  check('numbered duties without the #, and a guess for a number that does not exist', /2 assignments ready, 1 guess to check/.test(last().textContent) && /File says “Parking 9”/.test(last().textContent), last().textContent);
}
async function scheduleRun(out) {
  const held = id => window.__fake.get('schedule/2026-07-18_' + id).assignments;
  const check = (name, ok, seen = '') => out.results.push({ schedule: true, name, ok: !!ok, seen: String(seen).replace(/\s+/g, ' ').slice(0, 300) });
  const open = async () => { if (!chat()?.open) { (await until(() => $('.assistant-launch'))).click(); await until(() => chat().open); await wait(300); } };
  const last = () => [...chat().querySelectorAll('.assistant-result')].pop();
  const type = value => { const q = $('#assistant-question'); q.focus(); q.value = value; fire(q, 'input'); };
  const idle = async () => { await wait(150); await until(() => !chat().querySelector('.assistant-header').hasAttribute('data-busy')); };
  const attach = async (name, mime, body) => { const data = new DataTransfer(); data.items.add(new File([body], name, { type: mime })); const input = $('#assistant-file'); input.files = data.files; fire(input, 'change'); await idle(); };
  const send = async value => { type(value); await wait(50); $('.assistant-send').click(); await idle(); };
  await open();
  for (const id of ['camera', 'photos', 'file']) fire($('#assistant-' + id), 'cancel');
  check('cancelling the camera, Photos and Files keeps Little open', chat().open);
  await attach('schedule.csv', 'text/csv', 'Date,Service,Usher Door,Usher Front,Usher Back\n7/18/2026,Morning,S. Esther,,S. Naomi\n7/18/2026,Afternoon,S. Leah,S. Zelda,');
  const boxes = () => [...last().querySelectorAll('.assistant-changes input')];
  check('CSV: two changes, none ticked, unknown name reported', boxes().length === 2 && boxes().every(b => !b.checked) && /did not match one roster member/i.test(last().textContent), last().textContent);
  const row = boxes()[0].closest('label').getBoundingClientRect();
  check('changes fit the screen and are easy to tap', row.right <= innerWidth + 1 && row.height >= 44, Math.round(row.width) + 'x' + Math.round(row.height));
  boxes()[0].click(); await wait(100);
  const before = JSON.stringify(held('morning'));
  last().querySelector('[data-act="assistant-stage"]').click(); await until(() => $('[data-act="plan-save"]'));
  check('nothing saved before Save', JSON.stringify(held('morning')) === before, before);
  $('[data-act="plan-save"]').click(); await until(() => $('[data-act="plan-saved-undo"]'));
  const saved = held('morning');
  check('Save: ticked change and empty duty saved, blank cleared nothing', saved['Usher Door'] === 'S. Esther' && saved['Usher Front'] === 'S. Leah' && saved['Usher Back'] === 'S. Naomi', JSON.stringify(saved));
  check('the change that was not ticked was left', held('afternoon')['Usher Door'] === 'S. Esther');
  $('[data-act="plan-saved-undo"]').click(); await until(() => !$('[data-act="plan-saved-undo"]')); await wait(300);
  const back = held('morning');
  check('Undo puts the names back', back['Usher Door'] === 'S. Naomi' && back['Usher Front'] === 'S. Leah' && !back['Usher Back'], JSON.stringify(back));
  await open(); type('Please add August');
  await attach('August.pdf', 'application/pdf', '%PDF-1.4 made up');
  check('PDF for another month', /This schedule is for August 2026/.test(last().textContent) && /blurry/.test(last().textContent) && $('#assistant-question').value === '', last().textContent);
  await attach('photo.jpg', 'image/jpeg', await (await fetch('/tests/fake/files/small.jpg')).blob());
  check('photo, partly unreadable', /1 assignment ready/.test(last().textContent) && /Could not read/i.test(last().textContent), last().textContent);
  await send('https://drive.google.com/file/d/MadeUpFile_1234567890/view');
  check('private link says so', /private/.test($('.assistant-error')?.textContent || ''), $('.assistant-error')?.textContent);
  const rows = () => [...last().querySelectorAll('.assistant-guesses li')];
  const tidy = () => window.__fake.set('schedule/2026-07-18_morning', { ...window.__fake.get('schedule/2026-07-18_morning'), assignments: { 'Usher Door': 'S. Naomi' } });
  tidy(); await wait(300);
  await attach('loose.csv', 'text/csv', 'Date,Service,Ushers,Ushers,Flowers\nSat July 18,AM,Lea,Esthr,S. Esther');
  check('loose file: guesses with the file’s words, ticked for empty duties', rows().length === 2 && rows().every(r => r.querySelector('input').checked) && /File says .*“Ushers”, “Lea”/.test(rows()[0].textContent) && /1 source row not added/.test(last().textContent), last().textContent);
  const picker = rows()[0].querySelector('select'), size = picker.getBoundingClientRect();
  check('the person picker fits the screen and is easy to tap', size.right <= innerWidth + 1 && size.height >= 44, Math.round(size.width) + 'x' + Math.round(size.height));
  const other = [...picker.options].find(option => !option.selected);
  check('the picker offers someone else', other, [...picker.options].map(option => option.text).join());
  rows()[1].querySelector('input').click(); picker.value = other.value; fire(picker, 'change'); await wait(150);
  const given = other.text, duty = rows()[0].querySelector('strong').textContent, skipped = rows()[1].querySelector('strong').textContent;
  last().querySelector('[data-act="assistant-stage"]').click(); await until(() => $('[data-act="plan-save"]')); await wait(300);
  $('[data-act="plan-save"]').click(); await until(() => $('[data-act="plan-saved-undo"]'));
  check('the picked person is saved, the unticked guess is not', held('morning')[duty] === given && !held('morning')[skipped] && held('morning')['Usher Door'] === 'S. Naomi', JSON.stringify(held('morning')));
  $('[data-act="plan-saved-undo"]').click(); await until(() => !$('[data-act="plan-saved-undo"]')); await open();
  await send('https://files.example.com/July.csv');
  check('link read like a file', /2 assignments ready/.test(last().textContent), last().textContent);
}
if (new URLSearchParams(location.search).has('auto')) (async () => {
  const out = { agent: navigator.userAgent, screen: innerWidth + 'x' + innerHeight, results: [] };
  try {
    await until(() => window.__deviceReady); await signIn();
    const refresh = new URLSearchParams(location.search).get('auto') === 'refresh';
    if (choir) await choirRun(out);
    else if (schedule) await scheduleRun(out);
    else if (refresh) out.results.push(await one('large.jpg', 'photos', { typed: true, refresh: true }));
    else for (const [file, option] of [['small.jpg', 'photos'], ['large.jpg', 'photos'], ['photo.heic', 'file'], ['rows.csv', 'file'], ['book.xlsx', 'file'], ['notes.pdf', 'file']])
      for (const typed of [false, true]) out.results.push(await one(file, option, { typed }));
  } catch (error) { out.error = String(error); }
  await fetch('/device-report', { method: 'POST', body: JSON.stringify(out) });
  document.title = 'DONE';
})();
