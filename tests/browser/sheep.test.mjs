import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn } from './harness.mjs';

/* The round Duty Assistant button is the notification light: a red sheep
   when a duty needs a replacement, with the reason as its description, while
   its name stays "Open Duty Assistant". */
test('the assistant sheep turns red when a duty needs a replacement', async t => {
  const server = await startServer('.');
  t.after(server.stop);
  const browser = await launch();
  t.after(() => browser.close());
  const id = '2026-07-18_morning';
  const { page, errors } = await openPage(browser, server.url, {
    fixture: { patch: { ['schedule/' + id]: {
      assignments: { 'Usher Door': 'S. Leah' },
      needsReplacement: { 'Usher Door': { memberName: 'S. Leah', at: 1 } }
    } } }
  });
  await unlock(page);
  await signIn(page, 'B. Adam');
  const sheep = page.getByRole('button', { name: 'Open Duty Assistant', exact: true });
  await sheep.waitFor({ state: 'visible' });
  await page.waitForFunction(() => document.querySelector('.assistant-launch')?.dataset.alert === 'x');
  const state = await sheep.evaluate(button => ({
    description: button.getAttribute('aria-description'),
    image: button.querySelector('img').getAttribute('src'),
    ring: getComputedStyle(button).getPropertyValue('--ring').trim()
  }));
  assert.equal(state.description, '1 duty needs a replacement');
  assert.match(state.image, /assets\/sheep\/x\.webp/);
  assert.equal(state.ring, '#e2413b');
  const loaded = await sheep.evaluate(button => new Promise(done => {
    const img = button.querySelector('img');
    if (img.complete) done(img.naturalWidth); else img.onload = () => done(img.naturalWidth);
  }));
  assert.equal(loaded, 192, 'the sheep image is served');
  assert.deepEqual(errors, []);
});
