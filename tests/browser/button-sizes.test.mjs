/* One button size everywhere: a 36px face in a 44px touch box. And on a closed
   iPhone Duo nothing to tap starts under its status column. Fake data only. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openPage, unlock, signIn, tab, section, manageDepartment } from './harness.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser?.close(); server?.stop(); });

const DUO_CLOSED = { width: 466, height: 678 };
// Its clock, Wi-Fi and battery: a column at the top right, over the page.
const STATUS = { left: 391, bottom: 160 };
const BUTTONS = 'button.primary, button.ghost, .duty-pill, .plan-chip, .plan-quick-name, .mc-step, .manage-back, .sch-circle, .guide-filter, select.leader-add';

async function member(t, viewport, dark = false) {
  const { context, page, errors } = await openPage(browser, server.url, { viewport, dark });
  t.after(async () => { await context.close(); assert.deepEqual(errors, []); });
  page.setDefaultTimeout(7000);
  await unlock(page); await signIn(page, 'B. Adam');
  return page;
}

async function openMyDuty(page) {
  await tab(page, 'my');
  await page.locator('#view .duty-item:not(.is-past) [data-act="duty-row"]').first().click({ position: { x: 12, y: 12 } });
  await page.locator('#view .duty-row-actions').first().waitFor();
}

// Each visible button: its touch box, and the face drawn inside the clear edge.
const sizes = page => page.evaluate(selector => [...document.querySelectorAll(selector)]
  .filter(el => el.closest('#view') && el.offsetWidth > 1 && el.checkVisibility({ visibilityProperty: true }))
  .map(el => {
    const css = getComputedStyle(el), box = el.getBoundingClientRect();
    const submit = el.matches('.primary[type="submit"]') && el.parentElement.matches('form');
    return { name: (el.className + ' ' + el.textContent.trim()).slice(0, 50), submit, box: Math.round(box.height),
      face: Math.round(box.height - parseFloat(css.borderTopWidth) - parseFloat(css.borderBottomWidth)), clip: css.backgroundClip, edge: css.borderTopColor };
  }), BUTTONS);

function check(found, where) {
  assert.ok(found.length, where + ' has buttons');
  for (const item of found) {
    const label = where + ': ' + item.name;
    if (item.submit) { assert.equal(item.face, 44, label); continue; }
    assert.deepEqual([item.box, item.face, item.clip, item.edge], [44, 36, 'padding-box', 'rgba(0, 0, 0, 0)'], label);
  }
}

test('every button has the same face and the same touch box', async t => {
  for (const viewport of [{ width: 390, height: 844 }, DUO_CLOSED]) {
    const page = await member(t, viewport);
    await openMyDuty(page); check(await sizes(page), 'My Duty');
    await tab(page, 'schedule');
    await page.locator('#view [data-act*="service"]').first().click(); await page.locator('#view .sch-circle').first().waitFor();
    check(await sizes(page), 'One service');
    await tab(page, 'manage');
    for (const name of ['home', 'requests', 'planning', 'leaders', 'data']) {
      await section(page, 'manage-section', name);
      const found = await sizes(page);
      if (found.length) check(found, 'Manage ' + name);
    }
    await manageDepartment(page, 'Lobby');
    await page.locator('[data-act="plan-filters"]').click(); check(await sizes(page), 'Month plan');
  }
});

test('no state of a button paints its clear edge', async t => {
  const page = await member(t, { width: 390, height: 844 });
  await openMyDuty(page);
  await page.locator('#view .duty-row-actions [data-act="request-open"]').first().hover(); check(await sizes(page), 'My Duty, hover');
  await tab(page, 'songs');
  const filter = page.locator('#view .guide-filter');
  await filter.click(); check(await sizes(page), 'Presider, filter open');
  await page.locator('#view .guide-filter-choices button').nth(1).click(); check(await sizes(page), 'Presider, filter on');
});

test('at twice the text size the buttons never cover the team name', async t => {
  for (const width of [320, 390]) {
    const page = await member(t, { width, height: 844 });
    await tab(page, 'my');
    await page.locator('#view .duty-item:not(.is-past) [data-act="duty-row"]').filter({ hasText: 'Closing Prayer' }).first().click({ position: { x: 12, y: 12 } });
    const top = page.locator('#view .duty-top.is-alone').first(); await top.waitFor();
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    const [name, button] = await Promise.all([top.locator('.duty-top-name').boundingBox(), top.locator('.duty-pill').first().boundingBox()]);
    assert.ok(name.y + name.height <= button.y + 4 || name.x + name.width <= button.x, width + ': ' + JSON.stringify([name, button]));
  }
});

test('a select keeps its size in every engine: the arrow is our own', async t => {
  const page = await member(t, DUO_CLOSED);
  await tab(page, 'manage');
  const look = await page.locator('#view select').first().evaluate(el => { const css = getComputedStyle(el); return [css.appearance, css.backgroundImage.startsWith('url('), el.offsetHeight]; });
  assert.deepEqual(look, ['none', true, 44]);
});

test('"Can\'t make it" is a small button on the card, and still opens the sheet', async t => {
  for (const width of [320, 390, 466]) {
    const page = await member(t, { width, height: 800 });
    await openMyDuty(page);
    const button = page.locator('#view .duty-row-actions [data-act="request-open"]').first();
    const box = await button.boundingBox();
    assert.ok(box.height >= 44 && box.width < 140, width + ': ' + JSON.stringify(box));
    assert.ok(await button.evaluate(el => el.scrollWidth <= el.clientWidth), 'whole label');
    await button.click();
    await page.locator('dialog[open]').getByText('Send request').waitFor();
  }
});

test('the start time is never cut, and My Duty does not repeat its first card', async t => {
  const page = await member(t, DUO_CLOSED);
  await tab(page, 'my');
  const cut = await page.locator('#view .duty-timeline .duty-time').evaluateAll(all => all.map(el => {
    el.textContent = '10:00 AM'; return el.scrollWidth > el.clientWidth;
  }));
  assert.ok(cut.length && !cut.includes(true));
  assert.equal(await page.locator('#banners [data-banner="reminder"]').count(), 0);
});

test('a closed Duo keeps every control clear of its status column', async t => {
  const page = await member(t, DUO_CLOSED);
  // The live app has no sample-data bar, so the page starts higher there.
  const covered = () => page.evaluate(({ left, bottom }) => {
    scrollTo(0, 0);
    document.querySelectorAll('.preview-notice').forEach(el => el.remove());
    return [...document.querySelectorAll('.header button, #banners button, #view :is(button, input, select, .sch-weekdays span, .manage-stat, .duty-chevron)')]
      .filter(el => el.offsetWidth > 1 && el.checkVisibility({ visibilityProperty: true }) && el.matches(':is(.header *, #banners *, .mc-step, .tool-button, .manage-new, .guide-runsheet, .dp-step, .plan-search input, .sch-weekdays span, .sch-cell, .manage-stat, .duty-chevron)'))
      .filter(el => { const box = el.getBoundingClientRect(); return box.top < bottom && box.bottom > 20 && box.right - 4 > left; })
      .map(el => el.className + ' ' + (el.getAttribute('aria-label') || el.textContent).trim().slice(0, 30));
  }, STATUS);
  for (const name of ['my', 'schedule', 'songs', 'manage']) { await tab(page, name); assert.deepEqual(await covered(), [], name); }
  await manageDepartment(page, 'Lobby');
  assert.deepEqual(await covered(), [], 'Month plan');
});

test('other phones keep their own right edge', async t => {
  for (const viewport of [{ width: 390, height: 844 }, { width: 412, height: 915 }, { width: 480, height: 1040 }]) {
    const page = await member(t, viewport);
    await tab(page, 'my');
    const right = await page.locator('#view .mc-step').last().evaluate(el => innerWidth - el.getBoundingClientRect().right);
    assert.ok(right < 24, viewport.width + ': ' + right);
  }
});
