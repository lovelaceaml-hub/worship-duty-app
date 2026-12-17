/* Layout contracts for the account screens and Manage, using only fake records. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, tab, section, DESKTOP } from './harness.mjs';
import { account, axe, signedIn } from './a11y-screens.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser?.close(); server?.stop(); });

async function open(t, options) {
  const { context, page, errors } = await signedIn(browser, server.url, options);
  t.after(async () => { await context.close(); assert.deepEqual(errors, []); });
  page.setDefaultTimeout(7000);
  return page;
}

async function checkTitle(page, expected) {
  const titles = await page.locator('.header .brand-screen, #view .account-head .screen-title, #view .manage-title, #view .manage-bar-title')
    .evaluateAll(nodes => nodes.filter(node => node.offsetWidth > 1 && getComputedStyle(node).visibility === 'visible')
      .map(node => node.innerText));
  assert.deepEqual(titles, [expected], expected + ' at ' + page.viewportSize().width + 'px');
}

async function fits(page, selector) {
  const clipped = await page.evaluate(selector => {
    const problems = [];
    if (document.documentElement.scrollWidth > innerWidth) problems.push('page exceeds viewport');
    for (const item of document.querySelectorAll(selector)) {
      if (item.scrollWidth > item.clientWidth + 1 || item.scrollHeight > item.clientHeight + 1) {
        problems.push(item.className + ' ' + item.textContent.slice(0, 32));
      }
    }
    return problems;
  }, selector);
  assert.deepEqual(clipped, [], selector + ' at ' + page.viewportSize().width + 'px');
}

for (const dark of [false, true]) {
  test('Tasks and What\'s new show a single title, legible details and full actions in ' + (dark ? 'dark' : 'light'), async t => {
    const page = await open(t, { dark, viewport: { width: 320, height: 750 } });
    await page.locator('.header [data-slot="header-tasks"]').click();
    await page.locator('.tasks-page').waitFor();
    for (const screen of ['Tasks', "What's new"]) {
      if (screen !== 'Tasks') {
        await page.locator('.tk-row [data-view="whats-new"]').click();
        await page.locator('.wn-page').waitFor();
      }
      await checkTitle(page, screen);
      assert.deepEqual((await axe(page)).filter(v => ['serious', 'critical'].includes(v.impact)), []);
      const heights = await page.locator('#view :is(.tk-head, .try-pill)').evaluateAll(nodes => nodes.map(node => node.offsetHeight));
      assert.ok(heights.length && heights.every(h => h >= 44), screen + ' touch targets ' + heights);
      if (screen === 'Tasks') {
        await page.locator('.tk-copy small').first().evaluate(el => { el.textContent += ' VeryLongUnbrokenReference'.repeat(4); });
      }
      await page.evaluate(() => { document.documentElement.style.fontSize = '22px'; });
      await fits(page, '.tk-head, .tk-copy > *, .tk-row, .wn-body, .try-pill');
      await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
    }
    for (const width of [641, 767, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      // Let both the resize handler and the browser's media queries settle.
      await page.waitForFunction(w => window.innerWidth === w, width);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await checkTitle(page, "What's new");
      const box = await page.locator('.wn-page').boundingBox();
      assert.ok(Math.abs(box.x + box.width / 2 - width / 2) < 2 && box.width <= 640);
    }
  });
}

test('Manage keeps one visible title, wraps the controls and separates both names on a phone', async t => {
  const page = await open(t);
  await tab(page, 'manage');
  await checkTitle(page, 'Manage');
  const scope = await page.locator('.manage-switch').boundingBox();
  const create = await page.locator('.manage-new').boundingBox();
  assert.ok(scope.x + scope.width < create.x && Math.abs(scope.y - create.y) <= 1 && create.height >= 44);
  await page.setViewportSize({ width: 320, height: 653 });
  const change = await page.locator('.manage-queue-card [data-act="request-give"]').first().boundingBox();
  const nav = await page.locator('nav.tabs').boundingBox();
  const notice = page.locator('.preview-notice');
  assert.match(await notice.innerText(), /Sample data only/);
  const areas = await page.locator('.preview-notice, .manage-home-head, .manage-queue-card.is-request, nav.tabs')
    .evaluateAll(els => els.map(el => [el.className, el.getBoundingClientRect().top, el.offsetHeight]));
  assert.ok(change.y + change.height + 8 <= nav.y, 'the first suggested decision stays above navigation '+JSON.stringify([change,areas]));
  const narrowScope = await page.locator('.manage-switch').boundingBox();
  const narrowNew = await page.locator('.manage-new').boundingBox();
  assert.ok(narrowScope.x + narrowScope.width < narrowNew.x && Math.abs(narrowScope.y - narrowNew.y) <= 1);
  await page.setViewportSize({ width: 320, height: 720 });
  await page.evaluate(() => { document.documentElement.style.fontSize = '20px'; });
  await fits(page, '.manage-home-head, .manage-switch button, .manage-new, .manage-queue-card');
  // Different platform fonts can put the suggested member on a second line.
  const give = page.locator('.manage-queue-card [data-act="request-give"]').first();
  await give.evaluate(button => { button.textContent = 'Approve and give to S. ' + 'VeryLongSurname'.repeat(3); });
  await page.evaluate(() => { document.documentElement.style.fontSize = '22px'; });
  await fits(page, '.manage-grid-name, .manage-queue-card, .request-answer, .request-answer .action-pair, [data-act="request-give"]');
  const members = page.locator('.manage-stat span', { hasText: 'Members' });
  const lines = await members.evaluate(label => {
    const range = document.createRange();
    range.selectNodeContents(label);
    return range.getClientRects().length;
  });
  assert.equal(lines, 1, 'the member count label stays together');
  const bounds = await give.boundingBox();
  assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 320 && bounds.height > 44);
  await section(page, 'manage-section', 'data');
  await checkTitle(page, 'Data');
  const from = await page.getByRole('combobox', { name: 'Current name' }).boundingBox();
  const to = await page.getByRole('textbox', { name: 'Correct name' }).boundingBox();
  assert.ok(from.y + from.height < to.y && Math.abs(from.width - to.width) <= 1);
  await fits(page, '[data-act="member-rename"]');
  await page.setViewportSize(DESKTOP);
  await page.locator('#view .manage-bar-title').waitFor({state:'visible'});
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await checkTitle(page, 'Data');
});

test('Settings, Availability and Features use the same switch and keep its color on keyboard focus', async t => {
  const page = await open(t, { viewport: DESKTOP });
  for (const view of ['settings', 'availability', 'features']) {
    if (view === 'features') {
      await tab(page, 'manage');
      await section(page, 'manage-section', view);
    } else await account(page, view);
    const item = page.locator('#view input[role="switch"]:checked').first();
    await item.waitFor();
    await page.keyboard.press('Tab');
    await item.focus();
    const metrics = await item.evaluate(node => {
      const style = getComputedStyle(node);
      return [node.offsetWidth, node.offsetHeight, getComputedStyle(node, '::after').width,
        style.backgroundColor, style.outlineStyle !== 'none'];
    });
    assert.deepEqual(metrics, [51, 31, '27px', 'rgb(63, 170, 74)', true], view);
  }
});

test('Your serving scales with text size while the heatmap scrolls inside the page', async t => {
  const page = await open(t, { viewport: { width: 320, height: 720 } });
  await account(page, 'serving');
  const size = () => page.locator('.serving-heading').first().evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  const initial = await size();
  await page.evaluate(() => { document.documentElement.style.fontSize = '22px'; });
  assert.ok(await size() >= initial * 1.35);
  await fits(page, '.serving-heading, .insight, .serving-who');
  assert.ok(await page.locator('.hm-scroll').evaluate(el => el.scrollWidth > el.clientWidth));
});

test('The active Help card stays readable after increasing text size without a resize', async t => {
  const page = await open(t);
  await account(page, 'help');
  await page.locator('.help-dot').nth(2).click();
  await page.evaluate(() => { document.documentElement.style.fontSize = '22px'; });
  await page.waitForFunction(() => {
    const card = document.querySelector('#view .help-slide:not([inert])');
    return card?.querySelector('.help-colors') && card.offsetHeight <= document.querySelector('.help-viewport').clientHeight + 1;
  }, null, { timeout: 2000 });
  await fits(page, '.help-slide:not([inert]), .help-colors li');
});

test('a save stays in view across the desktop tabs and the phone header', async t => {
  const page = await open(t, { viewport: DESKTOP });
  await page.evaluate(async () => {
    const { saving } = await import('/app/services/saving.js');
    const pending = Promise.withResolvers();
    window.finishSave = pending.resolve;
    window.saved = saving(() => pending.promise);
  });
  for (const width of [1280, 900, 768, 390, 1280]) {
    await page.setViewportSize({ width, height: 840 });
    await page.waitForFunction(() => {
      const marker = document.querySelector('.save-marker:not([hidden])');
      if (!marker) return false;
      const box = marker.getBoundingClientRect();
      const tabs = document.querySelector('.tabs').getBoundingClientRect();
      return box.width > 0 && box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight &&
        (box.bottom <= tabs.top || box.top >= tabs.bottom || box.left >= tabs.right || box.right <= tabs.left);
    }, null, { timeout: 2500 });
    assert.equal(await page.locator('.save-marker').getAttribute('data-state'), 'saving');
  }
  await page.evaluate(() => { window.finishSave(); return window.saved; });
  await page.locator('.save-marker[data-state="saved"]').waitFor();
});

test('a narrow request keeps its decisions together and preserves the selected replacement', async t => {
  const page = await open(t, { viewport: {width: 320, height: 700} });
  await tab(page, 'manage');
  await section(page, 'manage-section', 'requests');
  const card = page.locator('.card.request').first();
  await card.locator('[data-change="request-choice"] option[value="member:S. Esther"]').waitFor({state:'attached'});
  await card.locator('select').selectOption('member:S. Esther');
  await card.getByRole('button', { name: 'Approve and give to S. Esther' }).waitFor();
  assert.equal(await card.locator('.action-pair .primary').innerText(), 'Approve');
  for (const type of [16, 24, 32]) {
    await page.evaluate(size => { document.documentElement.style.fontSize = size + 'px'; }, type);
    for (const pair of ['.action-pair', '.cover-buttons']) {
      const [a,b] = await card.locator(pair+' button').evaluateAll(items => items.map(button => {
        const r=button.getBoundingClientRect();
        return {top:r.top,height:r.height,radius:getComputedStyle(button).borderRadius,left:r.left,right:r.right};
      }));
      assert.deepEqual([a.top,a.height,a.radius], [b.top,b.height,b.radius]);
      assert.ok(a.height>=44 && a.right < b.left && b.right<=320);
    }
    assert.equal(await card.locator('select').inputValue(), 'member:S. Esther');
    assert.ok(await card.locator('[data-act="planning-open"]').isVisible());
  }
});

test('a song can be moved without dragging and the service actions are keyboard accessible', async t => {
  const page = await open(t);
  await tab(page, 'songs');
  const grips = page.locator('.guide-prep .guide-grip');
  const titles = page.locator('.guide-prep .guide-song');
  await grips.first().waitFor();
  const start = await titles.allInnerTexts();
  await grips.first().click();
  const dialog = page.getByRole('dialog', {name:'Move song'});
  await dialog.locator('select').selectOption({index:1});
  await dialog.getByRole('button', {name:'Move'}).click();
  await dialog.waitFor({state:'detached'});
  assert.deepEqual(await titles.allInnerTexts(), [start[1],start[0],...start.slice(2)]);
  await section(page, 'song-section', 'services');
  const menu = page.locator('.svc-options').first();
  await menu.locator('summary').press('Enter');
  await menu.getByRole('button', {name:'Delete'}).waitFor();
  await menu.locator('summary').press('Escape');
  assert.ok(!(await menu.getByRole('button', {name:'Delete'}).isVisible()));
  assert.equal(await menu.locator('summary').evaluate(el=>document.activeElement===el), true);
});

test('Features exposes every configured switch exactly once', async t => {
  const page = await open(t);
  await tab(page, 'manage');
  await section(page, 'manage-section', 'features');
  const keys = await page.evaluate(async () => (await import('/app/config/features.js')).FEATURES.map(item=>item.id));
  const shown = await page.locator('.feature-groups [data-change="feature"]').evaluateAll(nodes=>nodes.map(node=>node.dataset.id));
  assert.deepEqual(shown.sort(),keys.sort());
});

test('Manage keeps the decision row stable with reduced transparency and a different replacement', async t => {
  const page = await open(t, { viewport: {width:320, height:653} });
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setEmulatedMedia', {media:'screen', features:[
    {name:'prefers-reduced-transparency',value:'reduce'},
    {name:'prefers-reduced-motion',value:'reduce'}
  ]});
  await tab(page, 'manage');
  const card = page.locator('.manage-queue-card.is-request').first();
  const actions = card.locator('.request-answer .action-pair');
  const start = await actions.boundingBox();
  assert.equal(await page.evaluate(()=>matchMedia('(prefers-reduced-transparency: reduce)').matches),true);
  assert.equal(await page.locator('.manage-stat').first().evaluate(el=>getComputedStyle(el).animationName), 'none');
  await card.locator('select[data-change="request-choice"]').selectOption('__open');
  await card.locator('button[type=submit]').waitFor();
  const changed = await actions.boundingBox();
  assert.ok(Math.abs(start.y - changed.y) <= 1 && start.height === changed.height);
  const nav = await page.locator('nav.tabs').boundingBox();
  assert.ok(changed.y + changed.height + 8 <= nav.y, JSON.stringify({changed,nav}));
  assert.equal(await card.evaluate(el=>getComputedStyle(el).backdropFilter),'none');
});

test('Checks keeps assignment choices with their conflict and one-time approval separate', async t => {
  const page = await open(t);
  await tab(page, 'manage');
  await section(page, 'manage-section', 'planning');
  const row = page.locator('.conflict').first();
  const toggle = row.locator('[aria-expanded]');
  assert.equal(await toggle.innerText(), 'Reassign');
  assert.equal(await row.locator('[data-act="planning-assign"]').count(), 0);
  assert.ok((await row.boundingBox()).height < 170);
  await toggle.press('Enter');
  await row.locator('[data-act="planning-assign"]').first().waitFor();
  assert.equal(await row.locator('[aria-expanded="true"]').count(), 1);
  assert.equal(await row.locator('[data-act="double-duty"]').innerText(), 'Allow once');
  assert.equal(await row.locator('[data-act="ok-pair"]').count(), 0);
  assert.equal(await page.locator('.conflict-options:visible').count(), 1);
  await page.setViewportSize({ width: 320, height: 710 });
  await page.evaluate(() => document.documentElement.style.fontSize = '32px');
  await fits(page, '.conflict-when, .conflict .action-pair, .conflict .action-pair > button');
  await toggle.press('Enter');
  assert.equal(await page.locator('.conflict-options:visible').count(), 0);
});

test('Leaders keeps Add visible and names readable while Settings keeps one row of colors', async t => {
  const page = await open(t);
  await tab(page, 'manage');
  await section(page, 'manage-section', 'leaders');
  const rows = page.locator('.leader-row');
  await rows.first().waitFor();
  assert.ok((await rows.last().boundingBox()).y + (await rows.last().boundingBox()).height < (await page.locator('nav.tabs').boundingBox()).y);
  for (const width of [320,390,768,1280]) {
    await page.setViewportSize({ width, height: 820 });
    await page.waitForFunction(w => innerWidth === w, width);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const boxes = await page.locator('.leader-add').evaluateAll(inputs => inputs.map(el => {
      const rect=el.getBoundingClientRect();
      return [Math.round(rect.right), el.offsetWidth, el.offsetHeight, el.selectedOptions[0].textContent];
    }));
    assert.equal(boxes.length,10);
    assert.ok(boxes.every(([x,w,h,text]) => Math.abs(x-boxes[0][0]) < 2 && w >= 64 && h >= 44 && text === '+ Add'), JSON.stringify({width,boxes}));
  }
  await page.setViewportSize({width:320,height:730});
  await page.locator('.leader-chip span').first().evaluate(el=>el.textContent='LongMemberName'.repeat(5));
  await fits(page, '.leader-chip span,.leader-names,.leader-row');
  await tab(page, 'schedule');
  await account(page, 'settings');
  const positions=await page.locator('.pastel-swatch').evaluateAll(els=>els.map(el=>el.offsetTop));
  assert.equal(positions.length,8);
  assert.equal(new Set(positions).size,1);
});
