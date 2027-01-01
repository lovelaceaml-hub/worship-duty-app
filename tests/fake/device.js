/* Temporary device check, made-up data only: ?auto=leader or ?auto=member. */
import { fb } from '/app/firebase.js';
const auto = new URLSearchParams(location.search).get('auto');
const who = auto === 'member' ? 'S. Naomi' : 'S. Grace';
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (test, ms = 25000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = test(); if (v) return v; await wait(60); } throw new Error('timed out: ' + test); };
const $ = s => document.querySelector(s);
const chat = () => $('#schedule-assistant-dialog');
const fire = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true }));
const ready = until(() => fb.callable).then(() => {
  const real = fb.callable;
  fb.callable = name => name !== 'plannerAssistant' ? real(name) : async payload => {
    if (payload.kind === 'history') return { data: { kind: 'history', turns: [] } };
    const docs = Object.fromEntries(['app/', 'schedule/', 'departments/', 'requests/'].flatMap(p => window.__fake.paths(p)).map(p => [p, window.__fake.get(p)]));
    const answer = await (await fetch('/device-planner', { method: 'POST', body: JSON.stringify({ payload, docs, who }) })).json();
    if (answer.error) throw Object.assign(new Error(answer.error.message), answer.error);
    return answer;
  };
});
async function signIn() {
  await until(() => $('#site-passcode') || $('#sign-in-member') || !$('nav.tabs').hidden);
  if ($('#site-passcode')) { $('#site-passcode').value = '2468'; $('form[data-act="site-unlock"] button').click(); }
  const pick = await until(() => $('#sign-in-member')); pick.value = [...pick.options].find(o => o.textContent.includes(who)).value; fire(pick, 'change');
  $('#sign-in-pin').value = '1234'; $('form[data-act="sign-in"] button').click();
  await until(() => !$('nav.tabs').hidden); await wait(500);
}
if (auto) (async () => {
  const out = { agent: navigator.userAgent, screen: innerWidth + 'x' + innerHeight, auto, results: [] };
  const check = (name, ok, seen = '') => out.results.push({ name, ok: !!ok, seen: String(seen).replace(/\s+/g, ' ').slice(0, 260) });
  const report = async (path, data) => fetch(path, { method: 'POST', body: JSON.stringify(data) });
  const shot = async name => { await wait(700); await report('/device-shot', { name: auto + '-' + name }); };
  const idle = async () => { await wait(200); await until(() => !chat().querySelector('.assistant-header').hasAttribute('data-busy')); };
  const ask = async text => { const q = $('#assistant-question'); q.focus(); q.value = text; fire(q, 'input'); await wait(60); $('.assistant-send').click(); await idle(); };
  const fits = el => { const r = el.getBoundingClientRect(), box = chat().getBoundingClientRect(); return r.height >= 44 && r.right <= Math.min(innerWidth, box.right) + 1 && r.left >= 0; };
  const held = () => window.__fake.get('schedule/2026-07-18_morning').assignments['Usher Door'];
  const text = () => chat().querySelector('.assistant-thread').textContent;
  try {
    await ready; await signIn();
    (await until(() => $('.assistant-launch'))).click(); await until(() => chat().open); await wait(400);
    if (auto === 'leader') {
      await ask('Who can replace S. Naomi on July 18?');
      const buttons = [...chat().querySelectorAll('.assistant-choose')];
      check('the people who can take it, each with a Choose that fits and is easy to tap', buttons.length && buttons.every(fits), chat().querySelector('.assistant-people')?.textContent);
      check('no sideways scroll in the chat', chat().querySelector('.assistant-chat').scrollWidth <= chat().querySelector('.assistant-chat').clientWidth + 1);
      const name = chat().querySelector('.assistant-people strong').textContent;
      await shot('list');
      buttons[0].click(); await until(() => $('[data-act="plan-save"]')); await until(() => !chat().open);
      check('Choose opens the month plan and saves nothing', held() === 'S. Naomi', $('.plan-actions').textContent);
      await shot('plan');
      $('[data-act="plan-save"]').click(); await until(() => $('[data-act="plan-saved-undo"]'));
      check('Save gives the duty to the chosen person', held() === name, held());
      $('[data-act="plan-saved-undo"]').click(); await until(() => !$('[data-act="plan-saved-undo"]')); await wait(300);
      check('Undo puts the name back', held() === 'S. Naomi', held());
    } else {
      await ask('Who can replace me on Saturday?');
      check('a member gets the change request offer, no names and no buttons', /change request/.test(text()) && !chat().querySelector('.assistant-choose'), text());
      await ask('I am away July 25 and August 1');
      const yes = chat().querySelector('.assistant-yes');
      const days = () => window.__fake.get('departments/Usher Sisters/members/member:S. Naomi').availability.exceptions;
      check('days off wait for Yes', fits(yes) && !days()['2026-07-25'], text());
      await shot('days');
      yes.click(); await wait(300); await idle(); await until(() => days()['2026-08-01']);
      check('Yes saves both days', days()['2026-07-25']['*'] === 'unavailable' && /Saved/.test(text()), JSON.stringify(days()));
    }
  } catch (error) { out.error = String(error); }
  await report('/device-report', out);
  document.title = 'DONE';
})();
