import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startServer, launch, openPage, unlock, signIn, openAssistant, NOW } from './harness.mjs';

/* A file or link that updates the schedule, from Little to the saved month
   (Anthony, 2026-12-26). The page talks to the real server code
   (functions/planner-assistant.js) over the page's own made-up data; only the
   model's reading and the web are stand-ins. */
const require = createRequire(import.meta.url);
const { createPlannerAssistant } = require('../../functions/planner-assistant.js');
const { memoryDb } = require('../../functions/test/memory-db.js');
const { DEPARTMENT_DUTIES } = require('../../permissions-data.js');
const DUO = { width: 466, height: 678 };
const MORNING = '2026-07-18_morning', AFTERNOON = '2026-07-18_afternoon', AUGUST = '2026-08-01_morning';
const csv = lines => ({ name: 'schedule.csv', mimeType: 'text/csv', buffer: Buffer.from(lines.join('\n')) });

async function open(t, { ai, readLink, viewport = DUO, member = 'S. Grace', patch = {}, accounts } = {}) {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const { page, errors } = await openPage(browser, server.url, { viewport, fixture: { patch: {
    ['schedule/' + MORNING]: { assignments: { 'Usher Door': 'S. Naomi', 'Usher Front': 'S. Leah' } },
    ['schedule/' + AFTERNOON]: { assignments: { 'Usher Door': 'S. Esther' } },
    ['schedule/' + AUGUST]: { assignments: { 'Usher Door': 'S. Naomi' } },
    ...patch
  }, ...(accounts ? { accounts } : {}) } });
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
      const docs = Object.fromEntries(['app/', 'schedule/'].flatMap(prefix => window.__fake.paths(prefix)).map(path => [path, window.__fake.get(path)]));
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
    attach: file => dialog.locator('#assistant-file').setInputFiles(file),
    review: () => dialog.getByRole('button', { name: 'Review in month plan' }),
    held: id => page.evaluate(path => window.__fake.get(path).assignments, 'schedule/' + id)
  };
}

test('changes to filled duties show old and new names, wait for a tick and Save, and Undo puts them back', async t => {
  const { page, dialog, errors, attach, review, held } = await open(t);
  await attach(csv(['Date,Service,Usher Door,Usher Front,Usher Back', '7/18/2026,Morning,S. Esther,,S. Naomi', '7/18/2026,Afternoon,S. Leah,S. Petra,']));
  const changes = dialog.locator('.assistant-changes');
  await changes.waitFor();
  assert.match(await dialog.locator('.assistant-matches').innerText(), /2 changes to filled duties/);
  assert.deepEqual((await changes.locator('.assistant-swap').allInnerTexts()).map(text => text.split(/\s*\n\s*/).filter(Boolean)),
    [['Now', 'S. Naomi', 'New', 'S. Esther'], ['Now', 'S. Esther', 'New', 'S. Leah']]);
  await dialog.getByText(/Name did not match one roster member/).first().waitFor();
  const boxes = changes.getByRole('checkbox');
  assert.deepEqual([await boxes.nth(0).isChecked(), await boxes.nth(1).isChecked()], [false, false], 'nothing is chosen for the leader');

  // S. Naomi can only take the empty Usher Back once Usher Door is given away.
  assert.equal(await changes.locator('h4').count(), 1);
  await review().click();
  await dialog.locator('.assistant-error').getByText(/S\. Naomi still has another duty/).waitFor();
  await boxes.nth(0).check();
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-duo.png') });
  await review().click();
  await dialog.waitFor({ state: 'hidden' });
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-plan.png') });
  const before = await held(MORNING);
  assert.deepEqual(before, { 'Usher Door': 'S. Naomi', 'Usher Front': 'S. Leah' }, 'nothing is saved before Save');
  await page.locator('.plan-actions').getByText('1 filled duty changes hands.', { exact: false }).waitFor();
  await page.getByText('Now S. Naomi').first().waitFor();

  await page.locator('[data-act="plan-save"]').click();
  await page.locator('.plan-actions').getByText('2 duties saved from the file.').waitFor();
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-saved.png') });
  assert.deepEqual(await held(MORNING), { 'Usher Door': 'S. Esther', 'Usher Front': 'S. Leah', 'Usher Back': 'S. Naomi' }, 'a blank in the file clears nothing');
  assert.deepEqual(await held(AFTERNOON), { 'Usher Door': 'S. Esther' }, 'a change that was not ticked is not made');

  await page.locator('[data-act="plan-saved-undo"]').click();
  await page.getByText('Undone. 2 duties are as before.').waitFor();
  const back = await held(MORNING);
  assert.deepEqual([back['Usher Door'], back['Usher Front'], back['Usher Back'] || ''], ['S. Naomi', 'S. Leah', '']);
  assert.equal(await page.locator('.plan-actions').count(), 0);
  assert.deepEqual(errors, []);
});

test('an empty duty that needs an unticked change is left out and named; the rest go on', async t => {
  const { page, errors, attach, review } = await open(t);
  await attach(csv(['Date,Service,Usher Door,Usher Front,Usher Back', '7/18/2026,Morning,S. Esther,,S. Naomi', '7/18/2026,Afternoon,,S. Leah,']));
  await review().click();
  await page.getByText(/Left out: Usher Back on .* \(S\. Naomi still has another duty\)/).first().waitFor();
  assert.equal(await page.evaluate(async () => (await import('/app/services/planner.js')).proposalCount()), 1);
  assert.deepEqual(errors, []);
});

test('two people can trade duties, and Undo trades them back', async t => {
  const { page, dialog, errors, attach, review, held } = await open(t);
  await attach(csv(['Date,Service,Usher Door,Usher Front', '7/18/2026,Morning,S. Leah,S. Naomi']));
  await dialog.getByRole('button', { name: 'Choose all' }).click();
  assert.equal(await dialog.getByRole('button', { name: 'Clear all' }).count(), 1);
  await review().click();
  await page.locator('[data-act="plan-save"]').click();
  await page.locator('.plan-actions').getByText('2 duties saved from the file.').waitFor();
  assert.deepEqual(await held(MORNING), { 'Usher Door': 'S. Leah', 'Usher Front': 'S. Naomi' });
  await page.locator('[data-act="plan-saved-undo"]').click();
  await page.getByText('Undone. 2 duties are as before.').waitFor();
  assert.deepEqual(await held(MORNING), { 'Usher Door': 'S. Naomi', 'Usher Front': 'S. Leah' });
  assert.deepEqual(errors, []);
});

test('a trade between two departments is left for the administrator to do by hand', async t => {
  const { dialog, errors, attach } = await open(t, { member: 'B. Adam', patch: {
    ['schedule/' + MORNING]: { assignments: { Presider: 'E. Joseph', 'Media Booth #1': 'B. Caleb' } },
    'departments/Media/members/member:B. Caleb': { uid: 'member:B. Caleb', memberUid: 'member:B. Caleb', department: 'Media', departmentId: 'Media', memberName: 'B. Caleb', role: 'member', status: 'active', eligibleDuties: ['Media Booth #1'], schedulable: true, revision: 1,
      availability: { recurring: { 'early-morning': 'available', morning: 'available', afternoon: 'available', evening: 'available', commemoration: 'available' }, exceptions: {} } }
  } });
  await attach(csv(['Date,Service,Presider,Media Booth #1', '7/18/2026,Morning,B. Caleb,E. Joseph']));
  await dialog.locator('p.assistant-skips').getByText(/Trades places with another department\. Change it by hand · 2/).waitFor();
  assert.equal(await dialog.locator('.assistant-changes').count(), 0);
  assert.deepEqual(errors, []);
});

/* Runs `before(call number)` ahead of each save, or loses its answer. */
const watchSaves = page => page.evaluate(async () => {
  const { fb } = await import('/app/firebase.js');
  const callable = fb.callable;
  let count = 0;
  fb.callable = name => name !== 'saveDepartmentAssignments' ? callable(name) : async payload => {
    const plan = window.__saves?.[count++] || {};
    if (plan.put) await fb.setDoc(fb.doc(fb.db, ...plan.put.path.split('/')), { assignments: plan.put.assignments }, { merge: true });
    if (plan.offline) throw new Error('offline');
    const answer = await callable(name)(payload);
    if (plan.lost) throw new Error('offline');
    return answer;
  };
});

test('a trade the server refuses half way puts both people back and says why', async t => {
  const { page, dialog, errors, attach, review, held } = await open(t);
  await watchSaves(page);
  await page.evaluate(path => { window.__saves = [{}, { put: { path, assignments: { Interpreter: 'S. Naomi', Presider: 'S. Naomi' } } }]; }, 'schedule/' + MORNING);
  await attach(csv(['Date,Service,Usher Door,Usher Front', '7/18/2026,Morning,S. Leah,S. Naomi']));
  await dialog.getByRole('button', { name: 'Choose all' }).click();
  await review().click();
  await page.locator('[data-act="plan-save"]').click();
  await page.getByText(/Nothing was saved|Saved 1 of 2|now empty/).first().waitFor();
  const after = await held(MORNING);
  const text = await page.locator('body').innerText();
  for (const duty of ['Usher Door', 'Usher Front']) assert.ok(after[duty] || text.includes(duty + ' on Sat, Jul 18 Morning (now empty'), duty + ' is never emptied without a word: ' + JSON.stringify(after));
  assert.deepEqual(errors, []);
});

test('Undo covers every Save of one import, also when an answer was lost', async t => {
  const { page, dialog, errors, attach, review, held } = await open(t);
  await watchSaves(page);
  await page.evaluate(() => { window.__saves = [{ lost: true }]; });
  await attach(csv(['Date,Service,Usher Door', '7/18/2026,Morning,S. Esther']));
  await dialog.locator('.assistant-changes').getByRole('checkbox').check();
  await review().click();
  await page.locator('[data-act="plan-save"]').click();
  await page.getByText(/press Save to try again/).waitFor();
  assert.equal((await held(MORNING))['Usher Door'], 'S. Esther', 'the server had saved it');
  await page.locator('[data-act="plan-save"]').click();
  await page.locator('.plan-actions').getByText('1 duty saved from the file.').waitFor();
  await page.locator('[data-act="plan-saved-undo"]').click();
  await page.getByText('Undone. 1 duty is as before.').waitFor();
  assert.equal((await held(MORNING))['Usher Door'], 'S. Naomi');
  assert.deepEqual(errors, []);
});

test('someone else’s later change is never written over, by Save or by Undo', async t => {
  const { page, dialog, errors, attach, review, held } = await open(t);
  const change = name => page.evaluate(async ([path, name]) => {
    const { fb } = await import('/app/firebase.js');
    await fb.setDoc(fb.doc(fb.db, ...path.split('/')), { assignments: { 'Usher Door': name } }, { merge: true });
  }, ['schedule/' + MORNING, name]);
  await attach(csv(['Date,Service,Usher Door', '7/18/2026,Morning,S. Esther']));
  await dialog.locator('.assistant-changes').getByRole('checkbox').check();
  await review().click();
  await page.locator('[data-act="plan-save"]').waitFor();
  await change('S. Grace');
  await page.locator('[data-act="plan-save"]').click();
  await page.getByText(/Nothing was saved\..*someone else changed it first/).waitFor();
  assert.equal((await held(MORNING))['Usher Door'], 'S. Grace');
  assert.deepEqual(errors, []);
});

test('a PDF for another month opens that month, with the typed words and what could not be read', async t => {
  const { page, dialog, errors, calls, box, attach, review, held } = await open(t, { ai: async () => ({
    documentType: 'duties', documentNote: 'The bottom row is too blurry to read.', sourceMonth: '2026-08', items: [], rows: [
      { date: '8/1', service: 'Morning', duty: 'Usher Front', memberName: 'S. Leah' },
      { date: '8/1', service: 'Morning', duty: 'Usher Back', memberName: '' }] }) });
  await box.fill('Please add August');
  await attach({ name: 'August.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 made up') });
  await dialog.getByText('Please add August · August.pdf').locator('visible=true').first().waitFor();
  await dialog.getByText('This schedule is for August 2026', { exact: false }).waitFor();
  await dialog.getByText('The bottom row is too blurry to read.').waitFor();
  await dialog.locator('p.assistant-skips').getByText(/Could not read the member name/).waitFor();
  assert.deepEqual([calls.at(-1).kind, calls.at(-1).note, calls.at(-1).month], ['pdf', 'Please add August', '2026-07']);
  await review().click();
  await page.locator('[data-act="plan-save"]').click();
  await page.locator('.plan-actions').getByText('1 duty saved from the file.').waitFor();
  assert.deepEqual(await held(AUGUST), { 'Usher Door': 'S. Naomi', 'Usher Front': 'S. Leah' });
  assert.deepEqual(errors, []);
});

test('a link is opened and read like an attached file, a private one says so, and other links stay questions', async t => {
  const refusal = Object.assign(new Error('That Google file is private, so Little can’t open it.'), { code: 'failed-precondition', details: { reason: 'link-private' } });
  const opened = [];
  const { dialog, errors, calls, box, review } = await open(t, {
    ai: async parts => /leaderRequest/.test(parts[0].table || '') ? { rows: [0] } : { answer: 'Made-up answer.', action: 'answer', songIds: [] },
    readLink: async url => {
      opened.push(url);
      if (url.includes('drive.google.com')) throw refusal;
      return { name: 'July.csv', mimeType: 'text/csv', data: Buffer.from('Date,Service,Usher Back\n7/18/2026,Morning,S. Esther\n7/18/2026,Afternoon,S. Leah').toString('base64') };
    } });
  await box.fill('Use the morning only: https://files.example.com/July.csv.');
  await box.press('Enter');
  await review().waitFor();
  assert.deepEqual(opened, ['https://files.example.com/July.csv']);
  assert.deepEqual([calls.at(-1).kind, calls.at(-1).note], ['table', 'Use the morning only:']);
  await dialog.getByText('Use the morning only: · July.csv').locator('visible=true').first().waitFor();
  await dialog.getByText('From your message, Little used 1 of 2 rows.').waitFor();
  assert.equal(await dialog.locator('.assistant-matches').innerText(), '1 assignment ready');
  const link = 'https://drive.google.com/file/d/MadeUpFile_1234567890/view?usp=sharing';
  await box.fill(link);
  await box.press('Enter');
  await dialog.locator('.assistant-error').getByText(/That Google file is private/).waitFor();
  assert.equal(await box.inputValue(), link, 'the message stays to be fixed');
  await box.fill('Why does https://example.com/help look odd?');
  await box.press('Enter');
  await dialog.getByText('Made-up answer.').waitFor();
  assert.equal(calls.at(-1).kind, 'question');
  assert.deepEqual(errors, []);
});

test('on a small phone the names stay readable and nothing runs off the side', async t => {
  const { page, dialog, errors, attach } = await open(t, { viewport: { width: 320, height: 640 } });
  await attach(csv(['Date,Service,Usher Door,Usher Front', '7/18/2026,Morning,S. Leah,S. Naomi']));
  await dialog.locator('.assistant-changes').waitFor();
  const wide = await dialog.evaluate(sheet => Array.from(sheet.querySelectorAll('.assistant-changes *')).filter(el => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline').length);
  assert.equal(wide, 0);
  for (const label of await dialog.locator('.assistant-changes label').all()) assert.ok((await label.boundingBox()).height >= 44);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  assert.deepEqual(errors, []);
});

/* A choir song list (Anthony, 2027-01-01): a photo of dates, M/A/E, numbers
   and titles goes into the services, and "add it" means that photo. */
const PHOTO = { name: 'songs.png', mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWBkAAAAASUVORK5CYII=', 'base64') };
const song = (date, service, songNumber, songTitle) => ({ date, service, songNumber, songTitle });
const SONGS = [song('7/18', 'M', '001', 'Holy and Honorable Day'), song('7/18', 'A', '-', 'A Song Without a Number'), song('7/18', 'E', 'App 39', 'A Made Up Song'),
  song('7/17', 'A', '12', 'No Service That Day')];
const reading = items => ({ documentType: 'songs', documentNote: '', sourceMonth: '2026-07', rows: [], items });
const choirPatch = { ['schedule/' + MORNING]: { choirSong: '' }, ['schedule/' + AFTERNOON]: { choirSong: '' }, 'schedule/2026-07-18_evening': { choirSong: '99 The Old Song' } };
const songAt = (page, id) => page.evaluate(path => window.__fake.get(path).choirSong, 'schedule/' + id);

test('a photo of a choir song list is matched to its services, saved on the leader’s tap, and undone', async t => {
  const { page, dialog, errors, attach } = await open(t, { member: 'B. Adam', patch: choirPatch, ai: async () => reading(SONGS) });
  await attach(PHOTO);
  await dialog.getByRole('heading', { name: '3 choir songs to review' }).waitFor();
  const boxes = dialog.locator('.assistant-changes').getByRole('checkbox');
  assert.deepEqual(await Promise.all([0, 1, 2].map(index => boxes.nth(index).isChecked())), [true, true, false], 'a service with a song waits for a tick');
  await dialog.getByText('Service could not be matched').waitFor({ state: 'attached' });
  assert.equal(await songAt(page, MORNING), '', 'nothing is saved before the tap');
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await dialog.getByRole('button', { name: 'Save 2 choir songs' }).click();
  await dialog.locator('.assistant-result').getByText('2 choir songs saved to the schedule.').waitFor();
  assert.deepEqual([await songAt(page, MORNING), await songAt(page, AFTERNOON), await songAt(page, '2026-07-18_evening')],
    ['001 Holy and Honorable Day', 'A Song Without a Number', '99 The Old Song']);
  await dialog.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Save 1 choir song', exact: true }).click();
  await dialog.getByRole('heading', { name: '3 choir songs saved' }).waitFor();
  assert.equal(await songAt(page, '2026-07-18_evening'), 'App 39 A Made Up Song');
  // Someone changes one before Undo: theirs stays.
  await page.evaluate(path => window.__fake.set(path, { ...window.__fake.get(path), choirSong: '5 Their Song' }), 'schedule/' + AFTERNOON);
  await dialog.getByRole('button', { name: 'Undo' }).click();
  await dialog.getByRole('heading', { name: '3 choir songs to review' }).waitFor();
  assert.deepEqual([await songAt(page, MORNING), await songAt(page, AFTERNOON), await songAt(page, '2026-07-18_evening')], ['', '5 Their Song', '99 The Old Song']);
  assert.deepEqual(errors, []);
});

test('a follow-up message uses the file already given, and words can limit it', async t => {
  let reads = 0;
  const seen = [];
  const { page, dialog, errors, attach, box, calls } = await open(t, { member: 'B. Adam', patch: choirPatch, ai: async (parts, _instructions, schema) => {
    if (schema.properties.items) { reads++; const items = JSON.parse(parts[1].text).leaderRequest ? SONGS.slice(0, 1) : SONGS; return reading(items); }
    const context = JSON.parse(parts.at(-1).text);
    seen.push(context.attachedFile);
    return { answer: 'The review is below. Tick what you want, then save.', action: context.attachedFile ? 'useFile' : 'answer', requestNote: /only/.test(context.question) ? 'only the morning' : '' };
  } });
  const ask = async text => { await box.fill(text); await box.press('Enter'); };
  await attach(PHOTO);
  await dialog.getByRole('button', { name: 'Save 2 choir songs' }).waitFor();
  await ask('Add to the schedule');
  const last = dialog.locator('.assistant-message').last();
  await last.getByText('The review is below.').waitFor();
  await last.getByRole('button', { name: 'Save 2 choir songs' }).waitFor();
  assert.equal(await dialog.getByRole('button', { name: /^Save \d/ }).count(), 1, 'one review at a time');
  assert.equal(reads, 1, 'the photo is not read again');
  assert.deepEqual(seen[0], { holds: 'choir songs', month: '2026-07', ready: 2, changes: 1, notAdded: 1, saved: 0 });
  assert.equal(await songAt(page, MORNING), '');
  await ask('only the morning one');
  await last.getByRole('button', { name: 'Save 1 choir song', exact: true }).waitFor();
  assert.equal(reads, 2);
  assert.equal(calls.at(-1).note, 'only the morning');
  assert.deepEqual(errors, []);
});

test('a leader who may not change choir songs sees why, and can save none', async t => {
  const { dialog, errors, attach } = await open(t, { patch: choirPatch, ai: async () => reading(SONGS) });
  await attach(PHOTO);
  await dialog.getByRole('heading', { name: 'No choir songs to add' }).waitFor();
  await dialog.getByText('Only the Presider or a song editor can change this song').first().waitFor({ state: 'attached' });
  assert.equal(await dialog.getByRole('button', { name: /^Save/ }).count(), 0);
  assert.deepEqual(errors, []);
});

test('a song for another time than the only service that day waits for the leader to confirm it', async t => {
  const date = '2026-07-24', id = date + '_commemoration';
  const patch = { ['schedule/' + id]: { date, service: 'Commemoration', worship: 'Made Up Feast', assignments: {}, choirSong: '' } };
  const items = [song('7/24', 'A', 'App 7', 'A Made Up Feast Song'), song('7/18', 'M', '001', 'Holy and Honorable Day')];
  const { page, dialog, errors, attach } = await open(t, { member: 'B. Adam', patch: { ...choirPatch, ...patch }, ai: async () => reading(items) });
  await attach(PHOTO);
  await dialog.getByRole('heading', { name: '2 choir songs to review' }).waitFor();
  const row = dialog.locator('.assistant-changes li').filter({ hasText: 'App 7 A Made Up Feast Song' });
  await row.getByText('Commemoration').waitFor();
  await row.getByText('The file says Afternoon. This is the only service that day').waitFor();
  assert.equal(await row.getByRole('checkbox').isChecked(), false);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  await dialog.getByRole('button', { name: 'Save 1 choir song', exact: true }).waitFor();
  await row.getByRole('checkbox').check();
  await dialog.getByRole('button', { name: 'Save 2 choir songs' }).click();
  await dialog.locator('.assistant-result').getByText('2 choir songs saved to the schedule.').waitFor();
  assert.equal(await songAt(page, id), 'App 7 A Made Up Feast Song');
  await dialog.getByRole('button', { name: 'Undo' }).click();
  await dialog.getByRole('heading', { name: '2 choir songs to review' }).waitFor();
  assert.equal(await songAt(page, id), '');
  assert.deepEqual(errors, []);
});

test('Undo brings back the song that was there at the last Save, not an older one', async t => {
  const { page, dialog, errors, attach } = await open(t, { member: 'B. Adam', patch: choirPatch, ai: async () => reading(SONGS) });
  const save = async label => { await dialog.getByRole('button', { name: label, exact: true }).click(); };
  await attach(PHOTO);
  await save('Save 2 choir songs');
  await dialog.getByText('2 choir songs saved to the schedule.').first().waitFor();
  await page.evaluate(path => window.__fake.set(path, { ...window.__fake.get(path), choirSong: '5 Their Song' }), 'schedule/' + MORNING);
  // The next Save checks the schedule again, so the morning is offered as a change.
  await dialog.getByRole('checkbox').check();
  await save('Save 1 choir song');
  await dialog.locator('.assistant-swap').getByText('5 Their Song').waitFor();
  await dialog.getByRole('checkbox').check();
  await save('Save 1 choir song');
  await dialog.getByRole('heading', { name: '3 choir songs saved' }).waitFor();
  await dialog.getByRole('button', { name: 'Undo' }).click();
  await dialog.getByRole('heading', { name: '3 choir songs to review' }).waitFor();
  assert.deepEqual([await songAt(page, MORNING), await songAt(page, AFTERNOON), await songAt(page, '2026-07-18_evening')], ['5 Their Song', '', '99 The Old Song']);
  assert.deepEqual(errors, []);
});

test('a choir song whose save answer was lost can still be undone', async t => {
  const { page, dialog, errors, attach } = await open(t, { member: 'B. Adam', patch: choirPatch, ai: async () => reading(SONGS.slice(0, 2)) });
  await attach(PHOTO);
  await page.evaluate(async () => {
    const { fb } = await import('/app/firebase.js');
    const real = fb.runTransaction;
    fb.runTransaction = async (...args) => { fb.runTransaction = real; await real(...args); throw Object.assign(new Error('offline'), { code: 'unavailable' }); };
  });
  await dialog.getByRole('button', { name: 'Save 2 choir songs' }).click();
  await dialog.locator('.assistant-error').waitFor();
  await dialog.getByRole('button', { name: 'Save 1 choir song', exact: true }).click();
  await dialog.getByRole('heading', { name: '2 choir songs saved' }).waitFor();
  assert.deepEqual([await songAt(page, MORNING), await songAt(page, AFTERNOON)], ['001 Holy and Honorable Day', 'A Song Without a Number']);
  await dialog.getByRole('button', { name: 'Undo' }).click();
  await dialog.getByRole('heading', { name: '2 choir songs to review' }).waitFor();
  assert.deepEqual([await songAt(page, MORNING), await songAt(page, AFTERNOON)], ['', '']);
  assert.deepEqual(errors, []);
});

/* Every department (Anthony, 2027-01-01): its leader gives a table or a photo
   that writes numbered duties without the #, and all its duties are saved. */
const POOL = ['S. Leah', 'S. Naomi', 'S. Esther', 'B. Daniel', 'B. Isaac', 'B. Levi', 'B. Micah'];
const ALWAYS = Object.fromEntries(['early-morning', 'morning', 'afternoon', 'evening', 'commemoration'].map(time => [time, 'available']));
for (const [department, duties] of Object.entries(DEPARTMENT_DUTIES)) {
  test('a file for ' + department + ' reaches review, Save and Undo', async t => {
    const leader = 'S. Grace', everyone = [...POOL, leader];
    const profiles = Object.fromEntries(everyone.map(name => ['departments/' + department + '/members/member:' + name, { uid: 'member:' + name, memberUid: 'member:' + name,
      department, departmentId: department, memberName: name, role: name === leader ? 'departmentLeader' : 'member', status: 'active', eligibleDuties: duties.slice(),
      schedulable: true, revision: 1, updatedAt: 1, availability: { recurring: ALWAYS, exceptions: {} } }]));
    const names = duties.map((_duty, index) => POOL[index + 1]), written = duties.map(duty => duty.replace(' #', ' '));
    let sent = null;
    const { page, dialog, errors, attach, review, held } = await open(t, { member: leader,
      accounts: { [leader]: { pin: '1234', claims: { memberId: leader, memberName: leader, role: 'departmentLeader', roles: ['departmentLeader'], departments: [department], mustChangePin: false, roleVersion: 1 } } },
      patch: { ...profiles, 'app/departments': { map: { [department]: everyone } }, ['schedule/' + MORNING]: { assignments: { [duties[0]]: POOL[0] } },
        'app/leaderConfig': { admin: ['B. Adam'], globalLeaderManager: ['B. Adam'], departmentLeaders: { [department]: [leader] }, songEditors: [] } },
      ai: async parts => {
        sent = JSON.parse(parts[1].text);
        return { documentType: 'duties', documentNote: '', sourceMonth: '2026-07', items: [], rows: written.map((duty, index) => ({ date: '7/18', service: 'Morning', duty, memberName: names[index] })) };
      } });
    for (const file of [csv(['Date,Service,' + written.join(','), '7/18/2026,Morning,' + names.join(',')]), { ...PHOTO, name: 'duties.png' }]) {
      if (!await dialog.isVisible()) await openAssistant(page);
      await attach(file);
      await dialog.locator('.assistant-message').last().locator('.assistant-changes').getByRole('checkbox').check();
      await review().last().click();
      await page.locator('[data-act="plan-save"]').click();
      await page.locator('[data-act="plan-saved-undo"]').waitFor();
      const after = await held(MORNING);
      assert.deepEqual(duties.map(duty => after[duty]), names, file.name);
      await page.locator('[data-act="plan-saved-undo"]').click();
      await page.getByText(/^Undone\./).first().waitFor();
      const back = await held(MORNING);
      assert.deepEqual(duties.map(duty => back[duty] || ''), duties.map((_duty, index) => index ? '' : POOL[0]), file.name);
    }
    // Written loosely: no number, no title before a name, another date form.
    if (!await dialog.isVisible()) await openAssistant(page);
    const loose = duties.map(duty => ({ Sermon: 'Opening', 'Prayer of Thanks': 'Thanksgiving' })[duty] || duty.replace(/ #\d$/, ''));
    await attach(csv(['Date,Service,' + loose.join(','), 'Sat 18 July,AM,' + names.map(name => name.slice(3)).join(',')]));
    const guesses = dialog.locator('.assistant-message').last().locator('.assistant-guesses');
    await guesses.waitFor();
    assert.deepEqual([await guesses.getByRole('checkbox').count(), await guesses.locator('input:checked').count()], [duties.length, duties.length - 1], 'a guess for the filled duty waits');
    await guesses.locator('input:not(:checked)').check();
    await review().last().click();
    await page.locator('[data-act="plan-save"]').click();
    await page.locator('[data-act="plan-saved-undo"]').waitFor();
    const filled = await held(MORNING);
    assert.deepEqual(duties.map(duty => filled[duty]).sort(), names.slice().sort());
    const numbered = duties.filter(duty => duty.includes('#'));
    assert.deepEqual(Object.keys(sent.dutyAliases).filter(duty => duty.includes('#')), numbered);
    numbered.forEach(duty => assert.ok(sent.dutyAliases[duty].includes(duty.replace(' #', ' ').toLowerCase())));
    assert.deepEqual(errors, []);
  });
}

/* The leader approves every row (Anthony, 2027-01-01), so Little offers its
   best match for what a file writes loosely instead of leaving it out. */
const sisters = names => Object.fromEntries(names.map(name => ['departments/Usher Sisters/members/member:' + name, { uid: 'member:' + name, memberUid: 'member:' + name, department: 'Usher Sisters',
  departmentId: 'Usher Sisters', memberName: name, role: 'member', status: 'active', eligibleDuties: DEPARTMENT_DUTIES['Usher Sisters'].slice(), schedulable: true, revision: 1, updatedAt: 1, availability: { recurring: ALWAYS, exceptions: {} } }]));
test('a guess shows what the file said, and the leader can skip it or pick another person', async t => {
  const { page, dialog, errors, attach, review, held } = await open(t, { viewport: { width: 320, height: 568 }, patch: sisters(['S. Petra']) });
  await attach(csv(['Date,Service,Ushers,Ushers,Flowers,Door', '7/18/2026,Morning,Petra,Nobody Here,S. Esther,Esthr', 'Jul 18,2:30 PM,Lea,,,S. Petra']));
  const guesses = dialog.locator('.assistant-guesses');
  await guesses.waitFor();
  const text = (await guesses.innerText()).replace(/\s+/g, ' ');
  for (const part of [/Usher Back/, /Guess\. File says “Ushers”, “Petra”/, /Guess\. File says “Door”, “Esthr” Now S\. Naomi/, /File says “Jul 18”, “2:30 PM”, “Ushers”, “Lea”/]) assert.match(text, part);
  assert.match(await dialog.locator('.assistant-matches').innerText(), /^4 guesses to check$/);
  await dialog.getByText('See 2 source rows not added').click();
  assert.match(await dialog.locator('.assistant-skipped').innerText(), /Nobody Here[\s\S]*Flowers|Flowers[\s\S]*Nobody Here/);
  const row = name => guesses.locator('li').filter({ has: page.getByRole('checkbox', { name }) });
  const ticks = () => guesses.getByRole('checkbox').evaluateAll(boxes => boxes.map(box => box.dataset.row + ' ' + box.checked).sort());
  assert.deepEqual(await ticks(), [AFTERNOON + '|Usher Door false', AFTERNOON + '|Usher Front true', MORNING + '|Usher Back true', MORNING + '|Usher Door false']);
  assert.equal(await page.evaluate(() => { const box = document.querySelector('#schedule-assistant-dialog .assistant-chat'); return box.scrollWidth <= box.clientWidth; }), true);
  if (process.env.SHOT) { await guesses.scrollIntoViewIfNeeded(); await page.screenshot({ path: process.env.SHOT.replace('.png', '-guess.png') }); }
  // Another person for one, skip one.
  const back = guesses.getByRole('combobox', { name: /Person for Usher Back/ });
  assert.ok(!(await back.locator('option').allInnerTexts()).includes('S. Leah'), 'nobody with another duty then');
  const other = (await back.locator('option').allInnerTexts()).find(name => name !== 'S. Petra');
  await back.selectOption({ label: other });
  await row(/Usher Front/).getByRole('checkbox').uncheck();
  await review().click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal((await held(MORNING))['Usher Back'] || '', '', 'nothing is saved before Save');
  await page.locator('[data-act="plan-save"]').click();
  await page.locator('[data-act="plan-saved-undo"]').waitFor();
  assert.deepEqual(await held(MORNING), { 'Usher Door': 'S. Naomi', 'Usher Front': 'S. Leah', 'Usher Back': other });
  assert.deepEqual(await held(AFTERNOON), { 'Usher Door': 'S. Esther' });
  assert.deepEqual(errors, []);
});

test('a guess whose duty is filled meanwhile loses its tick', async t => {
  const { page, dialog, errors, attach, review } = await open(t, { patch: sisters(['S. Petra']) });
  await attach(csv(['Date,Service,Back', '7/18/2026,Morning,Petra']));
  const box = dialog.locator('.assistant-guesses').getByRole('checkbox');
  assert.equal(await box.isChecked(), true);
  await page.evaluate(async path => { const now = window.__fake.get(path); window.__fake.set(path, { ...now, assignments: { ...now.assignments, 'Usher Back': 'S. Esther' } }); }, 'schedule/' + MORNING);
  await page.waitForFunction(async id => (await import('/app/store.js')).data.services.some(item => item.date + '_morning' === id && item.assignments['Usher Back'] === 'S. Esther'), MORNING);
  await review().click();
  await dialog.locator('.assistant-error').getByText('The schedule changed.').waitFor();
  assert.equal(await box.isChecked(), false);
  assert.match(await dialog.locator('.assistant-guesses').innerText(), /Now S\. Esther/);
  assert.equal(await review().isDisabled(), true);
  assert.deepEqual(errors, []);
});
