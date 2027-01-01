import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startServer, launch, openPage, unlock, signIn, openAssistant, NOW } from './harness.mjs';

/* What Little looks up, from the question to the saved month plan. The page
   talks to the real server code over its own made-up data; only the model is
   a stand-in, which asks for lookups as the real one does. */
const require = createRequire(import.meta.url);
const { createPlannerAssistant } = require('../../functions/planner-assistant.js');
const { memoryDb } = require('../../functions/test/memory-db.js');
const DUO = { width: 466, height: 678 };
const MORNING = '2026-07-18_morning', AFTERNOON = '2026-07-18_afternoon', AUGUST = '2026-08-01_morning', NONE = { person: '', date: '', service: '', duty: '' };

async function open(t, { ai, readLink, viewport = DUO, member = 'S. Grace', patch = {} } = {}) {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url, { viewport, fixture: { patch: {
    ['schedule/' + MORNING]: { assignments: { 'Usher Door': 'S. Naomi', 'Usher Front': 'S. Leah' } },
    ['schedule/' + AFTERNOON]: { assignments: { 'Usher Door': 'S. Esther' } },
    ['schedule/' + AUGUST]: { assignments: { 'Usher Door': 'S. Naomi' } },
    ...patch
  } } });
  const calls = [];
  await page.exposeFunction('__server', async (payload, docs) => {
    calls.push(payload);
    const run = createPlannerAssistant({ db: memoryDb(docs, { live: true }), now: () => Date.parse(NOW), readLink,
      ai: ai || (() => { throw new Error('no model call expected'); }), fetchSongs: async () => { throw new Error('no network'); } });
    try {
      return { data: await run({ auth: { uid: 'member:' + member, memberName: member }, data: payload }) };
    } catch (error) {
      return { error: { code: error.code, message: error.message, details: error.details } };
    }
  });
  await unlock(page);
  await signIn(page, member);
  await page.evaluate(async () => {
    const { fb } = await import('/app/firebase.js');
    const callable = fb.callable;
    fb.callable = name => name !== 'plannerAssistant' ? callable(name) : async payload => {
      if (payload.kind === 'history') return { data: { kind: 'history', turns: [] } };
      const docs = Object.fromEntries(['app/', 'schedule/', 'departments/', 'requests/'].flatMap(prefix => window.__fake.paths(prefix)).map(path => [path, window.__fake.get(path)]));
      const answer = await window.__server(payload, docs);
      if (answer.error) throw Object.assign(new Error(answer.error.message), answer.error);
      return answer;
    };
  });
  await openAssistant(page);
  const dialog = page.getByRole('dialog', { name: 'Little Assistant' });
  return {
    page, dialog, errors, calls,
    box: dialog.getByRole('textbox', { name: 'Ask Little Assistant' }),
    ask: async text => { await dialog.getByRole('textbox', { name: 'Ask Little Assistant' }).fill(text); await dialog.getByRole('button', { name: 'Send message' }).click(); },
    held: id => page.evaluate(path => window.__fake.get(path).assignments, 'schedule/' + id)
  };
}

const replacement = async (_parts, _prompt, _schema, lookups) => {
  const found = await lookups.run('find_replacements', { ...NONE, date: '2026-07-18', service: 'Morning', duty: 'Usher Door' });
  return { answer: found.duties[0].bestFirst[0].split(' · ')[0] + ' serves least lately.', action: 'answer' };
};

test('a leader chooses a replacement from Little, reviews it in the month plan and saves it; Undo puts it back', async t => {
  const { page, dialog, errors, ask, held } = await open(t, { ai: replacement });
  await ask('Who can replace S. Naomi on July 18?');
  const list = dialog.getByRole('region', { name: 'Who can take Usher Door' });
  await list.waitFor();
  const names = await list.locator('strong').allInnerTexts();
  assert.ok(names.length && !names.includes('S. Naomi') && !names.includes('S. Leah'), 'not who has it, nor who already serves there');
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  const button = list.getByRole('button').first();
  assert.ok((await button.boundingBox()).height >= 44);
  await button.click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal((await held(MORNING))['Usher Door'], 'S. Naomi', 'nothing is saved before Save');
  await page.getByText('Now S. Naomi').first().waitFor();
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-plan.png') });
  await page.locator('[data-act="plan-save"]').click();
  await page.locator('.plan-actions').getByText('1 duty saved.').waitFor();
  assert.equal((await held(MORNING))['Usher Door'], names[0]);
  await page.locator('[data-act="plan-saved-undo"]').click();
  await page.getByText(/Undone\./).first().waitFor();
  assert.equal((await held(MORNING))['Usher Door'], 'S. Naomi');
  assert.deepEqual(errors, []);
});

test('a duty that changed after the answer is not opened in the plan', async t => {
  const { page, dialog, errors, ask, held } = await open(t, { ai: replacement });
  await ask('Who can replace S. Naomi on July 18?');
  const list = dialog.getByRole('region', { name: 'Who can take Usher Door' });
  await list.waitFor();
  await page.evaluate(async id => {
    const { data } = await import('/app/store.js');
    data.services.find(item => item.id === id || item.date + '_' + item.service.toLowerCase() === id).assignments['Usher Door'] = 'S. Petra';
  }, MORNING);
  await list.getByRole('button').first().click();
  await dialog.locator('.assistant-error').getByText(/That duty changed meanwhile/).waitFor();
  assert.equal(await page.evaluate(async () => (await import('/app/services/planner.js')).proposalCount()), 0);
  assert.equal((await held(MORNING))['Usher Door'], 'S. Naomi');
  assert.deepEqual(errors, []);
});

test('a name asked for in words opens in the month plan too', async t => {
  const { page, dialog, errors, ask } = await open(t, { ai: async () => ({ answer: 'It is ready to review.', action: 'assign', date: '2026-07-18', service: 'Morning', duty: 'Usher Door', person: 'S. Esther' }) });
  // "Manual only" keeps Fill and files away from a duty, never the leader's own choice.
  await page.evaluate(async () => { const { data } = await import('/app/store.js'); data.settings = { ...data.settings, manualOnly: { 'Usher Sisters': ['S. Esther'] } }; });
  await ask('Give Usher Door on July 18 morning to S. Esther');
  await dialog.getByRole('button', { name: 'Review in month plan' }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByText('Now S. Naomi').first().waitFor();
  assert.deepEqual(errors, []);
});

test('a member marks days off after Yes, and sees no list of who could replace them', async t => {
  const own = 'departments/Usher Sisters/members/member:S. Naomi';
  const other = 'departments/Translation/members/member:S. Naomi';
  const replies = [replacement, async () => ({ answer: '', action: 'availability', dates: ['2026-07-25', '2026-08-01'], availability: 'unavailable', service: '' })];
  const { page, dialog, errors, ask } = await open(t, { member: 'S. Naomi', patch: { 'app/settings': { features: { swaps: false } },
    [other]: { uid: 'member:S. Naomi', memberUid: 'member:S. Naomi', department: 'Translation', departmentId: 'Translation', memberName: 'S. Naomi', role: 'member', status: 'active', eligibleDuties: ['Translation #1'], schedulable: true, revision: 1,
      availability: { recurring: { morning: 'unavailable' }, exceptions: { '2026-07-11': { '*': 'unavailable' } } } } }, ai: async (...args) => {
    const found = replies.length === 2 && await args[3].run('find_replacements', { ...NONE, person: 'me', date: '2026-07-18' });
    return found ? (replies.shift(), { answer: found.duties[0].notAllowed, action: 'answer' }) : replies[0](...args);
  } });
  await ask('Who can replace me on Saturday?');
  await dialog.getByText(/only shown to the department’s leaders while Swaps is off/).waitFor();
  assert.equal(await dialog.locator('.assistant-people').count(), 0);
  await ask('I am away July 25 and August 1');
  await dialog.getByText(/not available all day on/).waitFor();
  const before = await page.evaluate(path => window.__fake.get(path).availability.exceptions, own);
  assert.equal(before['2026-07-25'], undefined, 'nothing is saved before Yes');
  await dialog.getByRole('button', { name: 'Yes' }).click();
  await dialog.getByText(/Saved\. You are marked not available on/).waitFor();
  const after = await page.evaluate(path => window.__fake.get(path).availability.exceptions, own);
  assert.deepEqual([after['2026-07-25'], after['2026-08-01']], [{ '*': 'unavailable' }, { '*': 'unavailable' }]);
  const second = await page.evaluate(path => window.__fake.get(path).availability, other);
  assert.equal(second.recurring.morning, 'unavailable', 'the other department keeps its own week');
  assert.deepEqual(Object.keys(second.exceptions).sort(), ['2026-07-11', '2026-07-25', '2026-08-01']);
  assert.equal(after['2026-07-11'], undefined, 'and its other days off stay its own');
  assert.deepEqual(errors, []);
});
