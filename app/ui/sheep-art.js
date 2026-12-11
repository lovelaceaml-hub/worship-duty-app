/* Little, the white fluffy sheep, as a small inline SVG for empty states,
   loading and success moments. Pure SVG and CSS (styles/ux-sheep-art.css):
   coloured by CSS variables so it follows light and dark, animated per pose,
   and still under reduced motion apart from a gentle fade.
     sheepArt(pose, { size, label })      the art alone
     sheepEmpty({ pose, title, body, action })  a compact empty-state block
     sheepLoading(text)                    a loading block
     sheepNotice(text, pose)               an existing one-line message as a
                                           sheep block, its pose read from it
     cheerSheep(element)                   adds a small cheering sheep to a toast
   Poses: resting, looking, cheering, sleeping, confused.
   The renderer can be swapped (for Lottie, say) with useSheepRenderer(fn):
   fn(pose, { size, label }) returns markup, or nothing to keep the SVG. */
import { html, raw } from '../html.js';

export const SHEEP_POSES = ['resting', 'looking', 'cheering', 'sleeping', 'confused'];

const round = value => Math.round(value * 10) / 10;

/* The wool: a ring of bumps around a round middle. Drawn twice, stroked and
   then filled on top, so only the outer cloud edge keeps its line. */
const BUMPS = Array.from({ length: 11 }, (_, i) => {
  const angle = (i / 11) * Math.PI * 2 - Math.PI / 2;
  return [round(60 + Math.cos(angle) * 29), round(56 + Math.sin(angle) * 27), i % 2 ? 13 : 14];
});
const wool = BUMPS.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('') + '<circle cx="60" cy="56" r="30"/>';
const TUFT = '<circle cx="50" cy="47" r="7.5"/><circle cx="60" cy="44.5" r="8.5"/><circle cx="70" cy="47" r="7.5"/>';

const EYES = {
  open: '<circle class="sheep-eye" cx="52" cy="65" r="3.2"/><circle class="sheep-eye" cx="68" cy="65" r="3.2"/>',
  closed: '<path class="sheep-lid" d="M48.5 65q3.5 3.2 7 0M64.5 65q3.5 3.2 7 0"/>',
  happy: '<path class="sheep-lid" d="M48.5 66q3.5-4.2 7 0M64.5 66q3.5-4.2 7 0"/>'
};
const MOUTH = {
  calm: '<path class="sheep-lid" d="M58 72.5q2 1.6 4 0"/>',
  open: '<path class="sheep-mouth" d="M56.5 71h7q-.4 4.8-3.5 4.8t-3.5-4.8z"/>',
  small: '<circle class="sheep-mouth" cx="60" cy="73" r="1.7"/>'
};

/* What each pose adds around the sheep. No text nodes, so the art never
   changes a block's text. */
const FX = {
  resting: '',
  looking: '<g class="sheep-dots"><circle cx="92" cy="22" r="3"/><circle cx="102" cy="22" r="3"/><circle cx="112" cy="22" r="3"/></g>',
  cheering: '<g class="sheep-burst">' + Array.from({ length: 6 }, (_, i) => {
    const angle = (-150 + i * 24) * Math.PI / 180;
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    return `<path d="M${round(60 + c * 46)} ${round(52 + s * 46)}L${round(60 + c * 55)} ${round(52 + s * 55)}"/>`;
  }).join('') + '</g>',
  sleeping: '<g class="sheep-z">' + [[95, 22, 6], [103, 11, 7], [111, 0, 8]].map(([x, y, w], i) =>
    `<path style="--i:${i}" d="M${x} ${y}h${w}l-${w} ${round(w * 1.1)}h${w}"/>`).join('') + '</g>',
  confused: '<g class="sheep-question"><path d="M93 17a6.5 6.5 0 1 1 9.5 5.8c-2 1.1-3 2.3-3 4.7"/><circle cx="99.5" cy="33.5" r="1.9"/></g>'
};

const FACE = {
  resting: EYES.closed + MOUTH.calm,
  looking: EYES.open + MOUTH.small,
  cheering: EYES.happy + MOUTH.open,
  sleeping: EYES.closed + MOUTH.small,
  confused: EYES.open + '<path class="sheep-lid" d="M56.5 73.5q1.75-1.6 3.5 0t3.5 0"/>'
};

function svg(pose) {
  return `<svg class="sheep-svg" viewBox="0 0 120 120" focusable="false" aria-hidden="true">`
    + `<g class="sheep-fx">${FX[pose]}</g>`
    + `<g class="sheep-body">`
    + `<g class="sheep-legs"><rect x="44" y="84" width="6" height="16" rx="3"/><rect x="55" y="86" width="6" height="15" rx="3"/><rect x="62" y="86" width="6" height="15" rx="3"/><rect x="72" y="84" width="6" height="16" rx="3"/></g>`
    + `<g class="sheep-wool-line">${wool}</g><g class="sheep-wool">${wool}</g>`
    + `<g class="sheep-head">`
    + `<ellipse class="sheep-ear" cx="35" cy="62" rx="9.5" ry="5.2" transform="rotate(-22 35 62)"/>`
    + `<ellipse class="sheep-ear" cx="85" cy="62" rx="9.5" ry="5.2" transform="rotate(22 85 62)"/>`
    + `<ellipse class="sheep-face" cx="60" cy="66" rx="20" ry="16"/>`
    + `<g class="sheep-wool-line">${TUFT}</g><g class="sheep-wool">${TUFT}</g>`
    + FACE[pose]
    + `<ellipse class="sheep-cheek" cx="46.5" cy="71" rx="3.2" ry="1.9"/><ellipse class="sheep-cheek" cx="73.5" cy="71" rx="3" ry="1.8"/>`
    + `</g></g></svg>`;
}

let renderer = null;

/* Lets other art (a Lottie player, say) draw the sheep instead. Pass null to
   go back to the SVG. */
export function useSheepRenderer(fn) {
  renderer = typeof fn === 'function' ? fn : null;
}

export function sheepArt(pose = 'resting', { size = 64, label = '' } = {}) {
  const name = SHEEP_POSES.includes(pose) ? pose : 'resting';
  const px = Math.max(16, Math.min(160, Number(size) || 64));
  const other = renderer ? renderer(name, { size: px, label }) : null;
  const art = raw(other == null ? svg(name) : String(other));
  return label
    ? html`<span class="sheep-art" data-sheep="${name}" style="--sheep-size:${px}px" role="img" aria-label="${label}">${art}</span>`
    : html`<span class="sheep-art" data-sheep="${name}" style="--sheep-size:${px}px" aria-hidden="true">${art}</span>`;
}

/* `action` is markup (a button of the screen's own), or { label, act, data }
   for a pill button. */
function actionMarkup(action) {
  if (!action) return '';
  if (typeof action !== 'object' || !('label' in action)) return action;
  const data = Object.entries(action.data || {}).map(([key, value]) => html` data-${key.replace(/[^a-z0-9-]/gi, '')}="${value}"`);
  return html`<button type="button" class="sheep-pill" data-act="${action.act}"${data}>${action.label}</button>`;
}

export function sheepEmpty({ pose = 'resting', title = '', body = '', action = null, className = '' } = {}) {
  return html`<div class="empty sheep-empty${className ? ' ' + className : ''}">
    ${sheepArt(pose, { size: 64 })}
    ${title ? html`<p class="sheep-empty-title">${title}</p>` : ''}
    ${body ? html`<p class="sheep-empty-body">${body}</p>` : ''}
    ${action ? html`<div class="sheep-empty-action">${actionMarkup(action)}</div>` : ''}
  </div>`;
}

export function sheepLoading(text = 'Loading…') {
  return html`<div class="empty sheep-loading" role="status">${sheepArt('looking', { size: 40 })}<p>${text}</p></div>`;
}

/* Reads the pose from an existing message, so a screen keeps its copy:
   loading, a problem, all caught up, or simply nothing here yet. */
export function poseFor(text) {
  const words = String(text || '');
  if (/^(Loading|Opening)\b/i.test(words)) return 'looking';
  if (/did not load|could not|went wrong|try again|failed|no songs match|match your search|no member has|^error/i.test(words)) return 'confused';
  if (/^(Nothing new|No requests waiting|No double duties)|caught up|all done/i.test(words)) return 'sleeping';
  return 'resting';
}

/* One message as a sheep block: the first sentence is the title and the
   rest, if any, the body. `action` as for sheepEmpty. */
export function sheepNotice(text, pose = poseFor(text), action = null) {
  if (pose === 'looking') return sheepLoading(text);
  const words = String(text == null ? '' : text).trim();
  const cut = words.search(/[.!?](\s)/);
  const title = cut === -1 ? words : words.slice(0, cut + 1);
  const body = cut === -1 ? '' : words.slice(cut + 2).trim();
  return sheepEmpty({ pose, title, body, action });
}

/* A small cheering sheep at the start of a toast. The art has no text, so
   the toast's text stays the same. */
export function cheerSheep(element) {
  if (!element || element.querySelector('.sheep-art')) return;
  element.classList.add('has-sheep');
  element.insertAdjacentHTML('afterbegin', String(sheepArt('cheering', { size: 32 })));
}
