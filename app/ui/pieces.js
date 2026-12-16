/* Small presentation pieces shared by several screens (styles/ux-pieces.css):
     shimmerCard({ icon, art, title, body, action })
                       the soft moving gradient card for an empty state
                       that invites an action
     callout(text, { intent })
                       a calm grey note with a thin icon: info, tip, warn
                       or done (only the icon takes the colour)
     numberedSteps(steps, current)
                       numbered boxes on a vertical line; steps before
                       `current` are done (an ink box with a drawn check)
     railLayout(sections, body)
                       "On this page": a rail on the right on a computer,
                       on a phone a slim bar under the header naming the
                       section being read, with a compact list to jump;
                       IntersectionObserver follows the section being read
     statsStrip(cells) one bordered strip of numbers that count up once
   The screen draws them as markup; this file adds what markup cannot: the
   rail's place while scrolling, the count-up, and that an entrance plays
   once per visit to a page, not again on every live redraw.
   Reduce Motion: nothing moves; numbers and the rail show their final state. */
import { html, raw } from '../html.js';
import { icon } from './icons.js';

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/* Icon paths with pathLength 1, so CSS can draw them in. */
const drawn = name => raw(String(icon(name)).replace(/<(path|circle|rect)\b/g, '<$1 pathLength="1"'));

/* ---- 9. shimmer card ---- */

function actionMarkup(action) {
  if (!action) return '';
  if (typeof action !== 'object' || !('label' in action)) return action;
  const data = Object.entries(action.data || {}).map(([key, value]) => html` data-${key.replace(/[^a-z0-9-]/gi, '')}="${value}"`);
  return html`<button type="button" class="shimmer-action" data-act="${action.act}"${data}>${action.label}</button>`;
}

export function shimmerCard({ icon: name = '', art = '', title = '', body = '', action = null, className = '' } = {}) {
  return html`<section class="shimmer-card${className ? ' ' + className : ''}">
    ${art || (name ? html`<span class="shimmer-icon draw" aria-hidden="true">${drawn(name)}</span>` : '')}
    ${title ? html`<p class="shimmer-title">${title}</p>` : ''}
    ${body ? html`<p class="shimmer-body">${body}</p>` : ''}
    ${action ? html`<div class="shimmer-actions">${actionMarkup(action)}</div>` : ''}
  </section>`;
}

/* ---- 15. callouts ---- */

const CALLOUT_ICONS = {
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.8h.01"/>',
  tip: '<path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9-1.9 5.1-1.9-5.1-5.1-1.9 5.1-1.9z"/><path d="M18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
  warn: '<path d="M12 4l9 16H3z"/><path d="M12 10v4.5M12 17.3h.01"/>',
  done: '<circle cx="12" cy="12" r="9"/><path d="M8 12.4l2.8 2.8 5.2-5.4"/>'
};

export function callout(text, { intent = 'info', className = '', role = '' } = {}) {
  const kind = CALLOUT_ICONS[intent] ? intent : 'info';
  return html`<div class="callout${className ? ' ' + className : ''}" data-intent="${kind}"${role ? html` role="${role}"` : ''}>
    <svg class="callout-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${raw(CALLOUT_ICONS[kind])}</svg>
    <div class="callout-text">${text}</div>
  </div>`;
}

/* ---- 13. numbered steps ---- */

const CHECK = '<svg class="num-check" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path pathLength="1" d="M3.5 8.3l3 3 6-6.3"/></svg>';

/* `steps` is [{ title, body, key }]: body is markup (the current step's
   panel, or a short line). `current` is the index of the step in progress;
   pass -1 for a plain how-to where no step is done. */
export function numberedSteps(steps, current = -1, { label = 'Steps', className = '' } = {}) {
  return html`<ol class="num-steps${className ? ' ' + className : ''}" aria-label="${label}"${current >= 0 ? html` data-current="${current}"` : ''}>
    ${steps.map((step, index) => {
      const state = current < 0 ? 'plain' : index < current ? 'done' : index === current ? 'current' : 'upcoming';
      return html`<li class="num-step is-${state}"${step.key ? html` data-step-key="${step.key}"` : ''}${state === 'current' ? html` aria-current="step"` : ''}>
        <span class="num-badge" aria-hidden="true"><span class="num-digit">${index + 1}</span>${state === 'done' ? raw(CHECK) : ''}</span>
        <div class="num-body">
          <h3 class="num-title">${state === 'done' ? html`<span class="sr-only">Done: </span>` : ''}${step.title}</h3>
          ${step.body ? html`<div class="num-text">${step.body}</div>` : ''}
        </div>
      </li>`;
    })}
  </ol>`;
}

/* ---- 14. On this page ---- */

/* The curved line from one depth to the next, as in a docs page: it bends
   between the two tracks. */
function connector(from, to) {
  const w = Math.abs(to - from) * 12 + 2;
  const x1 = from > to ? w - 1 : 1, x2 = from > to ? 1 : w - 1;
  return raw(`<svg class="otp-bend" width="${w}" height="16" viewBox="0 0 ${w} 16" style="left:${-14 + Math.min(from, to) * 12}px" aria-hidden="true" focusable="false"><path d="M${x1} 0C${x1} 8 ${x2} 8 ${x2} 16"/></svg>`);
}

/* `sections` is [{ id, label, depth }]: the id of each heading's element. */
function pageRail(sections, { label = 'On this page' } = {}) {
  if (!sections.length) return '';
  return html`<nav class="otp" data-otp aria-label="${label}">
    <button type="button" class="otp-pill" aria-expanded="false" aria-controls="otp-panel">
      <span class="otp-kicker">${label}</span><span class="otp-dot" aria-hidden="true">·</span><span class="otp-current">${sections[0].label}</span>${icon('chevron-down', { className: 'otp-chevron' })}
    </button>
    <div class="otp-panel" id="otp-panel">
      <p class="otp-title">${label}</p>
      <ol class="otp-list">
        ${sections.map((section, index) => {
          const depth = section.depth || 0;
          const next = sections[index + 1];
          const nextDepth = next ? next.depth || 0 : depth;
          return html`<li class="otp-item" style="--depth:${depth}">
            <span class="otp-track" aria-hidden="true"></span>
            <button type="button" class="otp-link" data-otp-target="${section.id}"${index === 0 ? html` aria-current="true"` : ''}>${section.label}</button>
            ${nextDepth !== depth ? connector(depth, nextDepth) : ''}
          </li>`;
        })}
      </ol>
      <span class="otp-bar" aria-hidden="true"></span>
      <button type="button" class="otp-top" data-otp-top>Scroll to top ${icon('arrow-up')}</button>
    </div>
  </nav>`;
}

/* The page with its rail: on a computer the rail stands on the right. */
export function railLayout(sections, body) {
  return html`<div class="otp-layout"><div class="otp-grid">${pageRail(sections)}<div class="otp-main">${body}<span class="otp-end" data-otp-end aria-hidden="true"></span></div></div></div>`;
}

/* ---- 11. stats strip ---- */

/* `cells` is [{ value, unit, label }]; value is a whole number. */
export function statsStrip(cells, { label = 'Numbers' } = {}) {
  return html`<dl class="stats-strip" data-count-strip aria-label="${label}">
    ${cells.map(cell => html`<div class="stat">
      <dt class="stat-label">${cell.label}</dt>
      <dd class="stat-value"><span class="stat-number" data-count="${cell.value}">${cell.value}</span>${cell.unit ? html`<span class="stat-unit">${cell.unit}</span>` : ''}</dd>
    </div>`)}
  </dl>`;
}

/* ---- what markup cannot do ---- */

/* Entrances already seen on this visit to a page: a live redraw draws the
   page again and they would replay. A new page clears the list. */
const seen = new Set();
let page = '';

function once(el, key) {
  const screen = document.documentElement.dataset.screen || '';
  if (screen !== page) { page = screen; seen.clear(); }
  if (seen.has(key)) { el.classList.add('is-settled'); return false; }
  seen.add(key);
  return true;
}

const easeOut = t => 1 - Math.pow(1 - t, 4);

function countUp(strip) {
  const numbers = Array.from(strip.querySelectorAll('[data-count]'));
  if (!once(strip, 'count:' + numbers.map(el => el.dataset.count).join(','))) return;
  if (reduced() || typeof IntersectionObserver !== 'function') return;
  numbers.forEach(el => { el.textContent = '0'; });
  const watch = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    watch.disconnect();
    const start = performance.now();
    const step = now => {
      const t = Math.min(1, (now - start) / 700);
      numbers.forEach(el => { el.textContent = String(Math.round(Number(el.dataset.count) * easeOut(t))); });
      if (t < 1 && strip.isConnected) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, { threshold: 0.5 });
  watch.observe(strip);
}

/* The rail: which section is being read, and the ink bar on its row. */
let rail = null;
function placeBar(nav, at) {
  const links = Array.from(nav.querySelectorAll('.otp-link'));
  if (!links.length) return;
  const index = Math.max(0, Math.min(links.length - 1, at));
  links.forEach((link, i) => { if (i === index) link.setAttribute('aria-current', 'true'); else link.removeAttribute('aria-current'); });
  const current = nav.querySelector('.otp-current');
  if (current && current.textContent !== links[index].textContent) current.textContent = links[index].textContent;
  const item = links[index].closest('.otp-item');
  const bar = nav.querySelector('.otp-bar');
  if (!item || !bar || !item.offsetParent) return;
  const list = nav.querySelector('.otp-list');
  const depth = Number(getComputedStyle(item).getPropertyValue('--depth')) || 0;
  const top = item.offsetTop + list.offsetTop;
  bar.style.transform = `translate(${list.offsetLeft + depth * 12}px, ${top + 2}px) scaleY(${Math.max(8, item.offsetHeight - 12)})`;
}

/* Two lines on the screen: the header's bottom edge (the bar shows once the
   first section's heading has gone under it) and, a little lower, the line
   a heading crosses to become the section being read (below the bar). */
function lines(nav) {
  const header = parseFloat(getComputedStyle(nav).top) || 60;
  return { header, reading: header + 50 };
}

function readRail() {
  if (!rail || !rail.isConnected) { rail = document.querySelector('#view [data-otp]'); if (!rail) return; }
  const targets = Array.from(rail.querySelectorAll('.otp-link')).map(link => document.getElementById(link.dataset.otpTarget));
  const { header, reading } = lines(rail);
  let at = 0;
  targets.forEach((el, i) => { if (el && el.getBoundingClientRect().top < reading) at = i; });
  // At the very end of the page the last section is the one in view.
  if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) at = targets.length - 1;
  const first = targets[0];
  rail.toggleAttribute('data-past', !!first && first.getBoundingClientRect().top < header);
  placeBar(rail, at);
}

let ticking = false;
function onScroll() {
  if (ticking) return;
  ticking = true;
  requestAnimationFrame(() => { ticking = false; readRail(); });
}

/* The headings are watched rather than read on every scroll: a heading
   crossing either line reads again, and scrolling is read only while the
   page's end is in view (or where IntersectionObserver is missing). */
let watched = null;
let watchers = [];
function observeRail(nav) {
  const targets = Array.from(nav.querySelectorAll('.otp-link')).map(link => document.getElementById(link.dataset.otpTarget)).filter(Boolean);
  const end = nav.closest('.otp-grid')?.querySelector('[data-otp-end]');
  const same = watched && watched.nav === nav && watched.end === end && watched.targets.length === targets.length && watched.targets.every((el, i) => el === targets[i]);
  if (same) return;
  watchers.forEach(watcher => watcher.disconnect());
  watchers = [];
  watched = { nav, end, targets };
  window.removeEventListener('scroll', onScroll);
  if (typeof IntersectionObserver !== 'function') { window.addEventListener('scroll', onScroll, { passive: true }); return; }
  const { header, reading } = lines(nav);
  const read = () => onScroll();
  [header, reading].forEach(line => {
    const watcher = new IntersectionObserver(read, { rootMargin: `-${line}px 0px 0px 0px`, threshold: [0, 1] });
    targets.forEach(el => watcher.observe(el));
    watchers.push(watcher);
  });
  if (end) {
    // While the page's end is in view, the last bit of scrolling is read too,
    // so the last section is marked at the very bottom.
    const watcher = new IntersectionObserver(entries => {
      if (entries[entries.length - 1].isIntersecting) window.addEventListener('scroll', onScroll, { passive: true });
      else window.removeEventListener('scroll', onScroll);
      read();
    });
    watcher.observe(end);
    watchers.push(watcher);
  }
}

function setOpen(nav, open) {
  nav.toggleAttribute('data-open', open);
  nav.querySelector('.otp-pill')?.setAttribute('aria-expanded', String(open));
  if (open) readRail();
}

function enhance(view) {
  view.querySelectorAll('[data-count-strip]').forEach(countUp);
  view.querySelectorAll('[data-sweep]').forEach(el => once(el, 'sweep:' + el.dataset.sweep));
  const nav = view.querySelector('[data-otp]');
  if (nav) {
    once(nav, 'otp');
    rail = nav;
    observeRail(nav);
    readRail();
  }
}

if (typeof document !== 'undefined' && typeof MutationObserver === 'function') {
  const start = () => {
    const view = document.getElementById('view');
    if (!view) return;
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      queueMicrotask(() => { queued = false; enhance(view); });
    }).observe(view, { childList: true, subtree: true });
    enhance(view);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
  // The lines move between phone and computer, so the watch starts again.
  window.addEventListener('resize', () => { if (rail && rail.isConnected) { watched = null; observeRail(rail); } onScroll(); }, { passive: true });
  document.addEventListener('click', event => {
    const target = event.target.closest && event.target.closest('[data-otp-target], [data-otp-top], .otp-pill');
    const nav = event.target.closest && event.target.closest('[data-otp]');
    document.querySelectorAll('[data-otp][data-open]').forEach(open => { if (open !== nav || !target) setOpen(open, false); });
    if (!target || !nav) return;
    if (target.classList.contains('otp-pill')) { setOpen(nav, !nav.hasAttribute('data-open')); return; }
    setOpen(nav, false);
    const behavior = reduced() ? 'auto' : 'smooth';
    if (target.hasAttribute('data-otp-top')) { window.scrollTo({ top: 0, behavior }); return; }
    const section = document.getElementById(target.dataset.otpTarget);
    if (!section) return;
    section.scrollIntoView({ behavior, block: 'start' });
    if (!section.hasAttribute('tabindex')) section.setAttribute('tabindex', '-1');
    section.focus({ preventScroll: true });
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    document.querySelectorAll('[data-otp][data-open]').forEach(nav => { setOpen(nav, false); nav.querySelector('.otp-pill')?.focus(); });
  });
}
