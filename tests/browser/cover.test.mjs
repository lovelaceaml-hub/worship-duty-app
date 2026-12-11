/* Asks to cover a duty, end to end on the fake data: a leader asks from a
   change request, the member asked sees the card at the top of My Duties
   and accepts (the duty is theirs and the request approved); with "Ask the
   next best", a decline asks the next member, and the leader's card says so.
   Run: node --test tests/browser/cover.test.mjs */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn, tab, manageDepartment } from './harness.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser?.close(); server?.stop(); });

async function as(member) {
  const opened = await openPage(browser, server.url);
  await unlock(opened.page);
  await signIn(opened.page, member);
  return opened;
}

/* Another member signs in on the same device; the fake data stays. */
async function switchTo(page, member) {
  // The same action as Sign out in the menu.
  await page.evaluate(() => {
    const button = Object.assign(document.createElement('button'), { type: 'button', hidden: true });
    button.dataset.act = 'sign-out';
    document.body.append(button);
    button.click();
    button.remove();
  });
  await page.locator('#sign-in-member').waitFor();
  await signIn(page, member);
}

const fakeDoc = (page, path) => page.evaluate(where => window.__fake.get(where), path);
const leahRequest = page => page.evaluate(() => window.__fake.paths('requests/').map(path => window.__fake.get(path)).find(item => item.name === 'S. Leah'));
const banner = (page, text) => page.locator('.toast, .banner, [role="status"]', { hasText: text }).first().waitFor();

async function requestCard(page) {
  await tab(page, 'manage');
  await manageDepartment(page, 'Usher Sisters', 'requests');
  const card = page.locator('#view article.request', { hasText: 'S. Leah' });
  await card.waitFor();
  return card;
}

test('ask one member to cover; they accept from My Duty and the duty is theirs', async () => {
  const { context, page, errors } = await as('S. Grace');
  const request = await leahRequest(page);
  const card = await requestCard(page);
  const ask = card.locator('[data-act="cover-ask"][data-mode="one"]');
  await ask.waitFor();
  const asked = (await ask.innerText()).replace(/^Ask /, '').replace(/ to cover$/, '');
  assert.notEqual(asked, 'S. Leah');
  await ask.click();
  await card.locator('.cover-status', { hasText: 'Asked ' + asked + ', waiting' }).waitFor();
  const stored = await fakeDoc(page, 'coverAsks/' + request.svcId + '__' + request.duty.replace(/[^A-Za-z0-9]+/g, '-'));
  assert.deepEqual([stored.status, stored.askedName, stored.requestId, stored.mode], ['asking', asked, request.id, 'one']);
  assert.equal((await fakeDoc(page, 'schedule/' + request.svcId)).assignments[request.duty], 'S. Leah', 'S. Leah stays on until someone accepts');

  await switchTo(page, asked);
  await tab(page, 'my');
  const cover = page.locator('#view .cover-card');
  await cover.waitFor();
  assert.match(await cover.innerText(), /Can you cover\?/);
  assert.match(await cover.innerText(), new RegExp('S\\. Grace asks if you can take this duty for S\\. Leah'));
  assert.equal(await page.locator('#view .duty-waiting').evaluate(el => el.previousElementSibling.classList.contains('sch-period') && el.nextElementSibling.classList.contains('duty-lists')), true, 'at the top of My Duty, under the month, above the cards');
  await cover.locator('[data-act="cover-accept"]').click();
  await banner(page, 'is yours now');
  await cover.waitFor({ state: 'detached' });
  assert.equal((await fakeDoc(page, 'schedule/' + request.svcId)).assignments[request.duty], asked);
  assert.equal((await leahRequest(page)).status, 'approved');
  assert.equal((await fakeDoc(page, 'coverAsks/' + stored.id)).status, 'accepted');
  const [payload] = await page.evaluate(() => window.__fakeCalls.filter(item => item.name === 'answerCoverAsk').map(item => item.payload));
  assert.deepEqual(payload, { askId: stored.id, decision: 'accept' });
  assert.deepEqual(errors, []);
  await context.close();
});

test('ask the next best: a decline asks the next member, and the leader sees it', async () => {
  const { context, page, errors } = await as('S. Grace');
  const request = await leahRequest(page);
  let card = await requestCard(page);
  await card.locator('[data-act="cover-ask"][data-mode="next"]').click();
  const waiting = card.locator('.cover-status.is-waiting');
  await waiting.waitFor();
  const id = request.svcId + '__' + request.duty.replace(/[^A-Za-z0-9]+/g, '-');
  const first = await fakeDoc(page, 'coverAsks/' + id);
  assert.equal(first.mode, 'next');
  assert.ok(first.queue.length >= 1, 'someone after the first');
  const second = first.queue[0].name;
  assert.match(await waiting.innerText(), new RegExp('^Asked ' + first.askedName.replace('.', '\\.') + ', waiting · ' + first.queue.length + ' more after'));

  await switchTo(page, first.askedName);
  await tab(page, 'my');
  await page.locator('#view .cover-card [data-act="cover-decline"]').click();
  await banner(page, 'Declined.');
  await page.locator('#view .cover-card').waitFor({ state: 'detached' });
  const moved = await fakeDoc(page, 'coverAsks/' + id);
  assert.deepEqual([moved.status, moved.askedName, moved.tried.map(item => [item.name, item.outcome])], ['asking', second, [[first.askedName, 'declined']]]);

  await switchTo(page, second);
  await tab(page, 'my');
  const cover = page.locator('#view .cover-card');
  await cover.waitFor();
  assert.match(await cover.innerText(), /Can you cover\?/);

  await switchTo(page, 'S. Grace');
  card = await requestCard(page);
  await card.locator('.cover-status', { hasText: 'Asked ' + second + ', waiting' }).waitFor();
  assert.equal((await leahRequest(page)).status, 'pending');
  // The leader stops asking; the request can be asked about again.
  await card.locator('[data-act="cover-stop"]').click();
  await card.locator('[data-act="cover-ask"][data-mode="one"]').waitFor();
  assert.equal((await fakeDoc(page, 'coverAsks/' + id)).status, 'canceled');
  assert.deepEqual(errors, []);
  await context.close();
});

test('an empty duty can be asked about from the service details', async () => {
  const { context, page, errors } = await as('S. Grace');
  const id = '2026-07-11_morning';
  await page.evaluate(path => {
    const service = window.__fake.get(path);
    window.__fake.set(path, Object.assign({}, service, { assignments: Object.assign({}, service.assignments, { 'Usher Front': '' }) }));
  }, 'schedule/' + id);
  await tab(page, 'manage');
  await manageDepartment(page, 'Usher Sisters');
  await page.locator(`#view [data-act="plan-open"][data-service="${id}"]`).first().click();
  const ask = page.locator(`#view .plan-detail [data-act="cover-ask"][data-duty="Usher Front"][data-mode="one"]`);
  await ask.waitFor();
  await ask.click();
  await page.locator('#view .plan-detail .cover-status.is-waiting').waitFor();
  const stored = await fakeDoc(page, 'coverAsks/' + id + '__Usher-Front');
  assert.deepEqual([stored.status, stored.requestId, stored.expectedMemberName], ['asking', '', '']);
  assert.deepEqual(errors, []);
  await context.close();
});
