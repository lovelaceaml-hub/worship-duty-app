/* Throwaway device check: runs the attachment cases in whatever browser opens
   the page with ?auto=1 and posts the results. Made-up data only. */
import { fb } from '/app/firebase.js';
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (test, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = test(); if (v) return v; await wait(60); } throw new Error('timed out: ' + test); };
const $ = s => document.querySelector(s);
const chat = () => $('#schedule-assistant-dialog');
let sent = [], releaseHistory = null, slow = false;
until(() => fb.callable).then(() => {
  const real = fb.callable;
  fb.callable = name => name !== 'plannerAssistant' ? real(name) : async payload => {
    if (payload.kind === 'history') { if (slow) await new Promise(r => { releaseHistory = r; }); return { data: { kind: 'history', turns: [] } }; }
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
  const who = await until(() => $('#sign-in-member')); who.value = [...who.options].find(o => o.textContent.includes('S. Grace')).value; fire(who, 'change');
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
if (new URLSearchParams(location.search).has('auto')) (async () => {
  const out = { agent: navigator.userAgent, screen: innerWidth + 'x' + innerHeight, results: [] };
  try {
    await until(() => window.__deviceReady); await signIn();
    const refresh = new URLSearchParams(location.search).get('auto') === 'refresh';
    if (refresh) out.results.push(await one('large.jpg', 'photos', { typed: true, refresh: true }));
    else for (const [file, option] of [['small.jpg', 'photos'], ['large.jpg', 'photos'], ['photo.heic', 'file'], ['rows.csv', 'file'], ['book.xlsx', 'file'], ['notes.pdf', 'file']])
      for (const typed of [false, true]) out.results.push(await one(file, option, { typed }));
  } catch (error) { out.error = String(error); }
  await fetch('/device-report', { method: 'POST', body: JSON.stringify(out) });
  document.title = 'DONE';
})();
