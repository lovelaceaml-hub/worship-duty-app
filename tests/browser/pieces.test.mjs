/* Presentation pieces: Your serving (stats, heatmap, insights, the empty
   state), numbered steps and "On this page" on Help, Little's talking
   state, and the success marks that load the Lottie player only when one
   plays. Fake data only.
   Run: node --test tests/browser/pieces.test.mjs */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn, openAssistant } from './harness.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser?.close(); server?.stop(); });

async function as(member, options = {}) {
  const opened = await openPage(browser, server.url, options);
  await unlock(opened.page);
  await signIn(opened.page, member);
  return opened;
}

async function openFromMenu(page, view) {
  await page.locator('.header [data-act="open-side-menu"]').click();
  await page.locator(`[data-slot="menu"] [data-view="${view}"]`).click();
  await page.locator('#view .account-view.is-' + view).waitFor();
}

test('Your serving shows the numbers, the year and insights from the schedule', async () => {
  const { context, page, errors } = await as('S. Leah');
  await openFromMenu(page, 'serving');
  const view = page.locator('#view .serving');
  // What the page should say, worked out here from the same fake schedule.
  const expected = await page.evaluate(() => {
    const now = new Date('2026-07-07T10:00:00-07:00');
    let duties = 0; const services = new Set(); const days = new Set();
    window.__fake.paths('schedule/').forEach(path => {
      const service = window.__fake.get(path);
      const start = new Date(service.date + 'T' + service.time + ':00-07:00');
      if (start > now || !service.date.startsWith('2026')) return;
      Object.values(service.assignments).forEach(name => {
        if (name !== 'S. Leah') return;
        duties++; services.add(path); days.add(service.date);
      });
    });
    return { duties, services: services.size, days: days.size };
  });
  assert.ok(expected.duties > 0, 'the fake member has served');
  const numbers = await view.locator('.stats-strip .stat').evaluateAll(cells => cells.map(cell => [cell.querySelector('.stat-label').textContent, cell.querySelector('[data-count]').dataset.count]));
  assert.deepEqual(numbers.slice(0, 2), [['Duties this year', String(expected.duties)], ['Services', String(expected.services)]]);
  assert.equal(numbers[4][0], 'Department');
  assert.equal(numbers[4][1], '1');
  // The heatmap: a dot for every day of 2026, the days served filled in.
  assert.equal(await view.locator('.hm-cell').count(), 365);
  assert.equal(await view.locator('.hm-cell:is(.l1, .l2, .l3, .l4)').count(), expected.days);
  assert.equal(await view.locator('.hm-svg').getAttribute('aria-label'), expected.days + ' days served in 2026');
  // Tapping a served day says what it was.
  await view.locator('.hm-cell.l1').last().click();
  assert.match(await view.locator('.hm-tip').innerText(), /^[A-Z][a-z]{2}, [A-Z][a-z]{2} \d+: /);
  const insights = await view.locator('.insight dt').allInnerTexts();
  assert.ok(insights.includes('Most served') && insights.includes('Next duty'), insights.join(', '));
  assert.equal(await view.locator('.shimmer-card').count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Your serving says so plainly before a first duty', async () => {
  const { context, page, errors } = await as('S. Joanna');
  await openFromMenu(page, 'serving');
  const card = page.locator('#view .serving .shimmer-card');
  await card.getByText('Your serving shows here').waitFor();
  assert.match(await card.innerText(), /Nothing is counted yet\./);
  assert.equal(await page.locator('#view .stats-strip, #view .heatmap').count(), 0);
  await card.getByRole('button', { name: 'See My Duty' }).click();
  await page.locator('nav.tabs [data-tab="my"][aria-current="page"], nav.tabs [data-tab="my"].is-active').first().waitFor().catch(() => {});
  assert.deepEqual(errors, []);
  await context.close();
});

test('Help has numbered how-tos with callouts and a working "On this page"', async () => {
  const { context, page, errors } = await as('S. Leah');
  await openFromMenu(page, 'help');
  const view = page.locator('#view .help');
  const howTos = view.locator('.help-howto');
  assert.equal(await howTos.count(), 2);
  assert.deepEqual(await howTos.first().locator('.num-badge').allInnerTexts(), ['1', '2', '3']);
  assert.equal(await howTos.first().locator('.callout[data-intent="info"] .callout-icon').count(), 1);
  const rail = view.locator('[data-otp]');
  assert.deepEqual(await rail.locator('.otp-link').allInnerTexts(), ['Four things to know', 'How to', 'Ask off a duty', 'Choose songs as presider', 'Questions']);
  assert.equal(await rail.locator('.otp-bend').count(), 2, 'a curved line into and out of the nested how-tos');
  // On a phone the row slides in once the first section is passed.
  assert.equal(await rail.locator('.otp-pill').isVisible(), false);
  await page.evaluate(() => window.scrollTo(0, 900));
  await page.waitForFunction(() => document.querySelector('[data-otp]').hasAttribute('data-past'));
  await rail.locator('.otp-pill').click();
  assert.equal(await rail.locator('.otp-pill').getAttribute('aria-expanded'), 'true');
  await rail.locator('.otp-link', { hasText: 'Questions' }).click();
  // Scrolled to it (as far as the page goes), and focus moved there.
  await page.waitForFunction(() => { const top = document.getElementById('help-questions').getBoundingClientRect().top; return top >= 40 && top < innerHeight - 150 && document.activeElement?.id === 'help-questions'; });
  await page.waitForFunction(() => document.querySelector('.otp-link[aria-current="true"]')?.textContent === 'Questions');
  assert.equal(await rail.locator('.otp-current').innerText(), 'Questions');
  assert.equal(await rail.getAttribute('data-open'), null, 'the dropdown closes');
  assert.deepEqual(errors, []);
  await context.close();
});

test('Little talks while an answer arrives, then goes back to idle', async () => {
  const { context, page, errors } = await as('S. Grace');
  await page.evaluate(async () => {
    const { fb } = await import('/app/firebase.js');
    const callable = fb.callable;
    fb.callable = name => name !== 'plannerAssistant' ? callable(name) : async () => {
      await new Promise(resolve => setTimeout(resolve, 400));
      return { data: { kind: 'answer', answer: 'Your next service is Saturday morning at nine.' } };
    };
    window.__little = [];
    new MutationObserver(() => window.__little.push(document.documentElement.dataset.little))
      .observe(document.documentElement, { attributes: true, attributeFilter: ['data-little'] });
  });
  await openAssistant(page);
  const dialog = page.getByRole('dialog', { name: 'Little Assistant' });
  // The header sheep is the drawn one, with a talking mouth ready.
  await dialog.locator('.assistant-sheep.little-live .sheep-talk').waitFor({ state: 'attached' });
  const box = dialog.getByRole('textbox', { name: 'Ask Little Assistant' });
  await box.fill('When am I serving?');
  await box.press('Enter');
  await page.waitForFunction(() => document.documentElement.dataset.little === 'talking');
  assert.equal(await dialog.locator('.little-live .sheep-talk').isVisible(), true);
  assert.equal(await dialog.locator('.little-live .sheep-mouth-rest').isVisible(), false);
  await page.waitForFunction(() => document.documentElement.dataset.little !== 'talking', null, { timeout: 5000 });
  const seen = await page.evaluate(() => window.__little);
  assert.ok(seen.includes('thinking') && seen.indexOf('thinking') < seen.indexOf('talking'), seen.join(' > '));
  assert.equal(await dialog.locator('.little-live .sheep-talk').isVisible(), false);
  // The round button keeps its colour and ring, with the new wrapper.
  assert.equal(await page.locator('.assistant-launch .little-motion img.assistant-launch-sheep').count(), 1);
  assert.deepEqual(errors, []);
  await context.close();
});

test('the Lottie player and a success mark load only when the mark plays', async () => {
  const { context, page, errors } = await as('S. Leah');
  const requests = [];
  page.on('request', request => requests.push(new URL(request.url()).pathname));
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => typeof window.lottie), 'undefined');
  assert.equal(requests.some(path => /lottie_light|request-sent/.test(path)), false);
  await page.evaluate(async () => (await import('/app/ui/moments.js')).moment('request-sent'));
  const mark = page.locator('.motion-celebrate-mark[data-lottie="request-sent"]');
  await mark.locator('svg').waitFor({ state: 'attached' });
  assert.ok(requests.some(path => path.endsWith('/vendor/lottie_light.min.js')));
  assert.ok(requests.some(path => path.endsWith('/assets/motion/request-sent.json')));
  assert.equal(await page.evaluate(() => document.documentElement.dataset.little), 'cheer');
  assert.equal(await page.locator('.motion-celebrate').evaluate(el => getComputedStyle(el).pointerEvents), 'none');
  assert.deepEqual(errors, []);
  await context.close();
});
