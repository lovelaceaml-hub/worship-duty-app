/* Word reveal with a grey flash: Little's new replies and empty-state
   headings appear word by word (motion.js revealWords, motion.css .wf),
   read once by a screen reader; history on reopen and Reduce Motion stay
   still. Run: node --test tests/browser/word-flash.test.mjs */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn, tab, openAssistant } from './harness.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser?.close(); server?.stop(); });

const ANSWER = 'You serve on **Saturday morning** at the door.\n- Bring the usher badge';

async function fakeAssistant(page) {
  await page.evaluate(answer => import('/app/firebase.js').then(({ fb }) => {
    const callable = fb.callable;
    fb.callable = name => name !== 'plannerAssistant' ? callable(name) : async payload =>
      ({ data: payload.kind === 'question' ? { kind: 'answer', answer } : { messages: [] } });
  }), ANSWER);
}

async function ask(page) {
  const dialog = page.getByRole('dialog', { name: 'Little Assistant' });
  await dialog.getByRole('textbox', { name: 'Ask Little Assistant' }).fill('When am I serving?');
  await dialog.getByRole('button', { name: 'Send message' }).click();
  await dialog.locator('.assistant-answer li', { hasText: 'Bring the usher badge' }).waitFor();
  return dialog;
}

for (const dark of [false, true]) {
  test('word flash: a new reply and an empty-state heading reveal word by word (' + (dark ? 'dark' : 'light') + ')', async () => {
    const { context, page, errors } = await openPage(browser, server.url, { dark, fixture: { emptySchedule: true } });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await unlock(page);
    await signIn(page, 'S. Naomi');
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--flash-color').trim()), dark ? '#6e6e73' : '#8e8e93');

    // The empty-state heading.
    await tab(page, 'schedule');
    await tab(page, 'my');
    const title = page.locator('#view .sheep-empty-title');
    await title.locator('.wf').first().waitFor();
    // The words start once the tab's view transition hands over.
    await page.waitForFunction(() => document.querySelector('#view .sheep-empty-title .wf').getAnimations().length === 2);
    const heading = await title.evaluate(el => ({
      spoken: [...el.querySelectorAll('.reveal-text')].map(span => span.textContent).join(''),
      hidden: [...el.querySelectorAll('.wf')].every(word => word.closest('[aria-hidden="true"]')),
      words: [...el.querySelectorAll('.wf')].map(word => word.textContent).join(' '),
      names: el.querySelector('.wf').getAnimations().map(animation => animation.animationName).sort(),
      last: parseFloat(el.querySelector('.wf:last-of-type').style.getPropertyValue('--d'))
    }));
    assert.equal(heading.spoken, 'You have no upcoming duties.', 'a screen reader reads the phrase once');
    assert.equal(heading.words, 'You have no upcoming duties.');
    assert.ok(heading.hidden, 'the animated words are hidden from screen readers');
    assert.deepEqual(heading.names, ['color-flash', 'word-reveal']);
    assert.ok(heading.last <= 600 && heading.last > 0);
    const tree = await title.ariaSnapshot();
    assert.equal(tree.split('You have no upcoming duties.').length - 1, 1, 'a screen reader meets the phrase once: ' + tree);

    // A new reply from Little.
    await fakeAssistant(page);
    await openAssistant(page);
    let dialog = page.getByRole('dialog', { name: 'Little Assistant' });
    assert.ok(await dialog.locator('.assistant-hello .wf').count() >= 4, 'the welcome heading reveals too');
    await ask(page);
    const reply = await dialog.locator('.assistant-message:last-child .assistant-answer').evaluate(el => ({
      words: el.querySelectorAll('.wf').length,
      bold: !!el.querySelector('strong .wf'),
      spoken: [...el.querySelectorAll('.reveal-text')].map(span => span.textContent).join('|'),
      delays: [...el.querySelectorAll('.wf')].map(word => parseFloat(word.style.getPropertyValue('--d'))),
      ease: getComputedStyle(el.querySelector('.wf')).animationTimingFunction
    }));
    assert.equal(reply.words, 12);
    assert.ok(reply.bold, 'bold words keep their markup');
    assert.equal(reply.spoken, 'You serve on |Saturday morning| at the door.|Bring the usher badge');
    assert.equal(reply.delays[1] - reply.delays[0], 30, '30ms apart');
    assert.ok(Math.max(...reply.delays) <= 600);
    assert.match(reply.ease, /cubic-bezier\(0\.33, 1, 0\.68, 1\)/);

    // History on reopen stays still.
    await dialog.getByRole('button', { name: 'Close assistant' }).click();
    await page.locator('#schedule-assistant-dialog[open]').waitFor({ state: 'detached' }).catch(() => {});
    await openAssistant(page);
    dialog = page.getByRole('dialog', { name: 'Little Assistant' });
    await dialog.locator('.assistant-answer li', { hasText: 'Bring the usher badge' }).waitFor();
    assert.equal(await dialog.locator('.assistant-answer .wf').count(), 0, 'earlier replies do not replay');
    assert.deepEqual(errors, []);
    await context.close();
  });
}

test('word flash: off under Reduce Motion', async () => {
  const { context, page, errors } = await openPage(browser, server.url, { fixture: { emptySchedule: true } });
  await unlock(page);
  await signIn(page, 'S. Naomi');
  await tab(page, 'schedule');
  await tab(page, 'my');
  await page.locator('#view .sheep-empty-title').waitFor();
  assert.equal(await page.locator('#view .sheep-empty-title .wf').count(), 0);
  await fakeAssistant(page);
  await openAssistant(page);
  const still = await page.locator('#schedule-assistant-dialog .assistant-hello .wf').first().evaluate(el => getComputedStyle(el).animationName);
  assert.equal(still, 'none');
  const dialog = await ask(page);
  assert.equal(await dialog.locator('.assistant-answer .wf, .assistant-answer .reveal-text').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});
