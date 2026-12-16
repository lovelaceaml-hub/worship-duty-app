/* How the app works (from the side menu and Settings):
   four cards that page with Back and Next, a few questions that open in
   place, and a way to ask Little. The pictures are drawn from plain markup
   with grey bars where names would be, so they never show a real member.
   Paging moves the cards without a redraw, so the slide can be seen.
   Two how-tos follow as numbered steps on a line, and "On this page"
   (ui/pieces.js) leads to each part. */
import { html } from '../html.js';
import { defineActions } from '../actions.js';
import { ui } from '../store.js';
import { requestAction, requestPath } from '../lib/requests.js';
import { SHEEP } from '../services/alerts.js';
import { planAssistantAvailable } from './manage/plan-assistant.js';
import { icon } from '../ui/icons.js';
import { turning } from '../ui/motion.js';
import { reducedMotion } from '../ui/transitions.js';
import { numberedSteps, callout, railLayout } from '../ui/pieces.js';

const bar = (width, extra = '') => html`<span class="help-bar${extra}" style="width:${width}%"></span>`;

/* 01: a service card with the duties as bars, and "You" in bold. */
const scheduleArt = html`<div class="help-art" aria-hidden="true">
  <div class="help-mini-card">
    <div class="help-mini-row">${bar(46, ' is-ink')}${bar(20, ' is-right')}</div>
    <div class="help-mini-row">${bar(34)}${bar(24, ' is-right')}</div>
    <div class="help-mini-row">${bar(42)}${bar(20, ' is-right')}</div>
    <div class="help-mini-row">${bar(30)}<strong class="help-you">You</strong></div>
  </div>
</div>`;

/* 02: the request action is revealed differently on phones and computers. */
const dutiesArt = html`<div class="help-art" aria-hidden="true">
  <div class="help-mini-card">
    <span class="help-mini-kicker">Next duty</span>
    ${bar(52, ' is-ink is-tall')}
    ${bar(38)}
    <span class="help-mini-pill">${requestAction}</span>
  </div>
</div>`;

/* Use the same illustrations as the alerts on the live schedule. */
const COLORS = [
  ['x', 'Red', 'replacement needed'],
  ['warning', 'Yellow', 'items to review'],
  ['bell', 'Orange', 'you serve soon'],
  ['info', 'Blue', 'new duty'],
  ['sync', 'Purple', 'duty changed'],
  ['check', 'Green', 'change approved']
];
const sheepArt = html`<div class="help-art" aria-hidden="true">
  <img class="help-sheep" src="${SHEEP.warning}" alt="" width="46" height="46">
</div>`;
const colorLegend = html`<ul class="help-colors" aria-label="What Little's colors mean">
  ${COLORS.map(([kind, name, meaning]) => html`<li><img src="${SHEEP[kind]}" alt="" width="28" height="28"><span><b>${name}</b> ${meaning}</span></li>`)}
</ul>`;

/* 04: the song list, then Copy for Signal. */
const songsArt = html`<div class="help-art" aria-hidden="true">
  <div class="help-mini-card">
    ${[58, 44, 50].map((width, i) => html`<div class="help-mini-row"><span class="help-song-no">${i + 1}</span>${bar(width)}</div>`)}
    <span class="help-mini-pill is-ink">Copy for Signal</span>
  </div>
</div>`;

const SLIDES = [
  { label: 'Schedule', title: 'See every service', art: scheduleArt,
    body: 'The Schedule shows the month as a calendar. Tap a day, then a time, to see every duty. You show up as You, in bold. The sliders at the top switch to Week.' },
  { label: 'My Duty', title: 'Your duties', art: dutiesArt,
    body: 'My Duty lists your upcoming duties. To request a change, choose “' + requestAction + '”. Your leader answers in the app.' },
  { label: 'Little the sheep', title: 'Little watches for you', art: sheepArt, extra: colorLegend,
    body: 'Little changes color when you have a new alert. Tap Little to read it.' },
  { label: 'Presider', title: 'Songs for your service', art: songsArt,
    body: 'When you preside, pick the songs, confirm them, then copy the list for Signal in one tap.' }
];

const FAQS = [
  ['How do I ask for a change?', 'Open My Duty. ' + requestPath + ' Choose “' + requestAction + '”, then Send request.'],
  ['Why is one name in bold?', 'Bold is you. In every service your name shows as You, so you can find yourself fast.'],
  ['Can I add duties to my calendar?', 'Yes. Go to Settings, then Add duties to my calendar. It works with Apple, Google and Outlook.']
];

let at = 0;

const CHEVRON = icon('chevron-down', { className: 'help-chevron' });

function carousel() {
  return html`<section class="help-carousel" aria-roledescription="carousel" aria-label="Four things to know">
    <div class="help-viewport">
      <div class="help-track" style="--at:${at}">
        ${SLIDES.map((slide, i) => html`<article class="help-slide" aria-roledescription="slide" aria-label="${i + 1} of ${SLIDES.length}: ${slide.title}"${i === at ? '' : html` aria-hidden="true" inert`}>
          ${slide.art}
          <p class="help-step"><span>0${i + 1}</span> ${slide.label}</p>
          <h3 class="help-title">${slide.title}</h3>
          <p class="help-body">${slide.body}</p>
          ${slide.extra || ''}
        </article>`)}
      </div>
    </div>
    <div class="help-controls">
      <button type="button" class="help-back" data-act="help-step" data-step="-1"${at === 0 ? ' disabled' : ''}>Back</button>
      <span class="help-dots">${SLIDES.map((slide, i) => html`<button type="button" class="help-dot${i === at ? ' is-active' : ''}" data-act="help-go" data-index="${i}" aria-label="Go to card ${i + 1} of ${SLIDES.length}"${i === at ? html` aria-current="step"` : ''}></button>`)}</span>
      <button type="button" class="help-next" data-act="help-step" data-step="1">${at === SLIDES.length - 1 ? 'Done' : 'Next'}</button>
    </div>
    <p class="sr-only help-live" role="status"></p>
  </section>`;
}

/* How-tos as numbered steps. */
const HOW_TOS = [
  { id: 'help-ask-off', title: 'Ask off a duty', steps: [
    ['Open My Duty', 'Your duties are listed from the next one on.'],
    ['Choose “' + requestAction + '”', requestPath],
    ['Send request', 'You can include a note for your leader before you send the request.']
  ], note: 'You stay on the duty until your leader answers. While the request waits, you can withdraw it from the same duty.' },
  { id: 'help-songs', title: 'Choose songs as presider', steps: [
    ['Open Presider', 'Your service to preside is at the top.'],
    ['Pick the songs', 'Choose your songs, then tap Review songs.'],
    ['Confirm', 'Check the total time, then tap Confirm songs.'],
    ['Share', 'Copy the message for Signal in one tap.']
  ], note: 'You can still edit the songs after you confirm. Confirm again when you do.' }
];

function howTo(item) {
  return html`<section class="help-howto" aria-labelledby="${item.id}">
    <h3 class="settings-label help-howto-title" id="${item.id}">${item.title}</h3>
    ${numberedSteps(item.steps.map(([title, body]) => ({ title, body })), -1, { label: item.title })}
    ${callout(item.note)}
  </section>`;
}

function questions() {
  return html`<section class="settings-group help-questions">
    <h3 class="settings-label" id="help-questions">Questions</h3>
    <div class="settings-card">
      ${FAQS.map(([question, answer], i) => {
        const open = !!ui.expanded['help-faq-' + i];
        // Just opened or closed: drawn as it was, then it turns (ui/motion.js).
        const moving = turning('help-faq-' + i) && (open || !reducedMotion());
        return html`<button type="button" class="settings-row is-link help-faq" data-act="expand" data-key="help-faq-${i}" aria-expanded="${open ? 'true' : 'false'}" aria-controls="help-faq-${i}">
          <span class="row-name">${question}</span>${CHEVRON}</button>
          ${open || moving ? html`<div class="expand help-expand${(moving ? !open : open) ? ' is-open' : ''}" data-open="${open}"${moving ? html` data-turn` : ''}><div class="expand-inner"><p class="settings-note help-answer" id="help-faq-${i}">${answer}</p></div></div>` : ''}`;
      })}
    </div>
  </section>`;
}

function askCard() {
  if (!planAssistantAvailable()) return '';
  return html`<button type="button" class="help-ask" data-act="ask-little">
    <img src="${SHEEP.none}" alt="" width="40" height="40">
    <span class="row-text"><span class="row-name">Still stuck? Ask Little Assistant</span><span class="row-detail">Questions, changes and feedback</span></span>
  </button>`;
}

export function render() {
  const sections = [{ id: 'help-start', label: 'Four things to know' }, { id: 'help-how', label: 'How to' }]
    .concat(HOW_TOS.map(item => ({ id: item.id, label: item.title, depth: 1 })))
    .concat({ id: 'help-questions', label: 'Questions' });
  return html`<div class="help">
    ${railLayout(sections, html`
      <p class="account-lede" id="help-start">Four things to know. It takes about a minute.</p>
      ${carousel()}
      <h2 class="help-section-title" id="help-how" tabindex="-1">How to</h2>
      ${HOW_TOS.map(howTo)}
      ${questions()}
      ${askCard()}`)}
  </div>`;
}

/* Measure only the active card. Dynamic Type and a late font load can
   change its height even when the window dimensions stay the same. */
function sizeCard(slide) {
  const viewport = slide.closest('.help-viewport');
  if (viewport) viewport.style.height = slide.offsetHeight + 'px';
}

const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(entries => {
  for (const { target } of entries) {
    if (!target.isConnected) sizes.unobserve(target);
    else if (!target.hasAttribute('inert')) sizeCard(target);
  }
}) : null;

export function fit() {
  sizes?.disconnect();
  const slide = document.querySelector('#view .help-slide:not([inert])');
  if (!slide) return;
  sizeCard(slide);
  sizes?.observe(slide);
}
if (!sizes) window.addEventListener('resize', fit);

/* Show card `index` in place, so the track slides. */
function show(index) {
  at = Math.max(0, Math.min(SLIDES.length - 1, index));
  const root = document.querySelector('#view .help-carousel');
  if (!root) return;
  root.querySelector('.help-track').style.setProperty('--at', String(at));
  root.querySelectorAll('.help-slide').forEach((slide, i) => {
    slide.toggleAttribute('inert', i !== at);
    if (i === at) slide.removeAttribute('aria-hidden'); else slide.setAttribute('aria-hidden', 'true');
  });
  root.querySelectorAll('.help-dot').forEach((dot, i) => {
    dot.classList.toggle('is-active', i === at);
    if (i === at) dot.setAttribute('aria-current', 'step'); else dot.removeAttribute('aria-current');
  });
  root.querySelector('.help-back').disabled = at === 0;
  root.querySelector('.help-next').textContent = at === SLIDES.length - 1 ? 'Done' : 'Next';
  root.querySelector('.help-live').textContent = 'Card ' + (at + 1) + ' of ' + SLIDES.length + ': ' + SLIDES[at].title;
  fit();
}

defineActions({
  /* Done on the last card goes back to the first. */
  'help-step': { public: true, run: el => { const step = Number(el.dataset.step) || 0; show(step > 0 && at === SLIDES.length - 1 ? 0 : at + step); } },
  'help-go': { public: true, run: el => show(Number(el.dataset.index) || 0) }
});
