/* Writes the hand-built success marks in assets/motion/: request-sent,
   swap-done, duty-confirmed and streak. Shape layers only, one ink colour
   (the app recolours it for dark mode), 96 by 96 at 60 frames a second, so
   they play in the light Lottie player (vendor/lottie_light.min.js).
     node scripts/motion-json.mjs */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INK = [0.067, 0.067, 0.075, 1];
const r2 = n => Math.round(n * 100) / 100;

/* Keyframes: [[frame, value], ...]; values are arrays. Rise easing. */
function anim(frames) {
  return { a: 1, k: frames.map(([t, s], i) => {
    const value = Array.isArray(s) ? s : [s];
    const n = value.length;
    const key = { t, s: value };
    if (i < frames.length - 1) Object.assign(key, { i: { x: Array(n).fill(0.16), y: Array(n).fill(1) }, o: { x: Array(n).fill(0.3), y: Array(n).fill(0) } });
    return key;
  }) };
}
const fixed = value => ({ a: 0, k: value });
const prop = value => (Array.isArray(value) && Array.isArray(value[0]) ? anim(value) : fixed(value));

const transform = ({ p = [0, 0], a = [0, 0], s = [100, 100], r = 0, o = 100 } = {}) =>
  ({ ty: 'tr', p: prop(p), a: prop(a), s: prop(s), r: prop(r), o: prop(o), sk: fixed(0), sa: fixed(0), nm: 'Transform' });
const stroke = (w = 4) => ({ ty: 'st', c: fixed(INK), o: fixed(100), w: fixed(w), lc: 2, lj: 2, ml: 4, nm: 'Stroke' });
const fill = () => ({ ty: 'fl', c: fixed(INK), o: fixed(100), r: 1, nm: 'Fill' });
const trim = ({ s = 0, e = 100, o = 0 } = {}) => ({ ty: 'tm', s: prop(s), e: prop(e), o: prop(o), m: 1, nm: 'Trim' });
const line = (points, closed = false) => ({ ty: 'sh', d: 1, nm: 'Path', ks: fixed({
  v: points.map(([x, y]) => [r2(x), r2(y)]), i: points.map(() => [0, 0]), o: points.map(() => [0, 0]), c: closed
}) });
/* A smooth curve through cubic segments: [[x, y, inX, inY, outX, outY]]. */
const curve = (points, closed = false) => ({ ty: 'sh', d: 1, nm: 'Curve', ks: fixed({
  v: points.map(p => [p[0], p[1]]), i: points.map(p => [p[2] || 0, p[3] || 0]), o: points.map(p => [p[4] || 0, p[5] || 0]), c: closed
}) });
const ellipse = (size, p = [0, 0]) => ({ ty: 'el', d: 1, p: fixed(p), s: fixed([size, size]), nm: 'Ellipse' });
const rect = (w, h, radius) => ({ ty: 'rc', d: 1, p: fixed([0, 0]), s: fixed([w, h]), r: fixed(radius), nm: 'Rect' });
const group = (nm, items, tr = {}) => ({ ty: 'gr', nm, it: [...items, transform(tr)] });

function layer(nm, shapes, { p = [48, 48, 0], s = [100, 100, 100], o = 100, r = 0, a = [0, 0, 0], op } = {}) {
  return { ddd: 0, ind: 0, ty: 4, nm, sr: 1, ao: 0, bm: 0, ip: 0, op, st: 0,
    ks: { o: prop(o), r: prop(r), p: prop(p), a: prop(a), s: prop(s) }, shapes };
}

function file(nm, op, layers) {
  layers.forEach((item, i) => { item.ind = i + 1; item.op = op; });
  return { v: '5.7.4', fr: 60, ip: 0, op, w: 96, h: 96, nm, ddd: 0, assets: [], layers };
}

/* Three dots that pop and fade, a beat apart. */
function dots(start, at) {
  return at.map(([x, y], i) => group('dot', [ellipse(5), fill()], {
    p: [x, y], s: [[start + i * 4, [0, 0]], [start + i * 4 + 8, [120, 120]], [start + i * 4 + 16, [100, 100]], [start + i * 4 + 26, [0, 0]]]
  }));
}

/* request-sent: a paper plane flies up and right along a dashed arc that
   trims away behind it, and leaves three dots. 66 frames. */
const plane = layer('plane', [group('plane', [
  line([[-13, 1], [13, -11], [5, 13], [0, 5]], true),
  line([[0, 5], [13, -11]]),
  stroke(3.5)
])], { p: [[0, [30, 64, 0]], [34, [62, 34, 0]], [52, [70, 26, 0]]], s: [[0, [70, 70, 100]], [20, [104, 104, 100]], [34, [100, 100, 100]], [52, [60, 60, 100]]], o: [[0, [0]], [6, [100]], [42, [100]], [52, [0]]] });
const trail = layer('trail', [group('arc', [
  curve([[20, 76, 0, 0, 4, -24], [62, 34, -22, 4, 0, 0]]),
  trim({ s: [[18, [0]], [44, [100]]], e: [[0, [0]], [30, [100]]] }),
  { ...stroke(3), d: [{ n: 'd', nm: 'dash', v: fixed(4) }, { n: 'g', nm: 'gap', v: fixed(6) }, { n: 'o', nm: 'offset', v: fixed(0) }] }
])], { p: [0, 0, 0] });
const sentDots = layer('dots', dots(40, [[60, 40], [70, 34], [80, 28]]), { p: [0, 0, 0] });

/* swap-done: two arrows chase round a circle half a turn and land; a tick
   takes the middle. 60 frames. */
function arrowHead(angle, radius) {
  const rad = angle * Math.PI / 180;
  const tip = [radius * Math.sin(rad), -radius * Math.cos(rad)];
  const dir = [Math.cos(rad), Math.sin(rad)]; // clockwise tangent
  const back = side => {
    const turn = side * 40 * Math.PI / 180;
    const bx = -dir[0] * Math.cos(turn) + dir[1] * Math.sin(turn);
    const by = -dir[1] * Math.cos(turn) - dir[0] * Math.sin(turn);
    return [tip[0] + bx * 8, tip[1] + by * 8];
  };
  return line([back(1), tip, back(-1)]);
}
const arcs = layer('arrows', [
  group('arc a', [ellipse(56), trim({ s: 6, e: 38 }), stroke(4)]),
  group('head a', [arrowHead(0.38 * 360, 28), stroke(4)]),
  group('arc b', [ellipse(56), trim({ s: 56, e: 88 }), stroke(4)]),
  group('head b', [arrowHead(0.88 * 360, 28), stroke(4)])
], { r: [[0, [0]], [34, [180]]], o: [[0, [0]], [6, [100]], [34, [100]], [44, [0]]], s: [[0, [86, 86, 100]], [20, [104, 104, 100]], [34, [100, 100, 100]]] });
const ring = layer('ring', [group('ring', [ellipse(64), trim({ e: [[30, [0]], [50, [100]]] }), stroke(3)])], { r: -90 });
const swapTick = layer('tick', [group('tick', [line([[-12, 1], [-3, 10], [13, -8]]), trim({ e: [[36, [0]], [54, [100]]] }), stroke(5)])]);

/* duty-confirmed: a calendar tile turns its top page (it folds flat and
   opens again), shows a tick, and four short rays burst. 60 frames. */
const tile = layer('tile', [
  group('frame', [rect(46, 42, 9), stroke(3.5)], { p: [0, 4] }),
  group('rings', [line([[-10, -21], [-10, -13]]), line([[10, -21], [10, -13]]), stroke(3.5)]),
  group('page', [line([[-23, -8], [23, -8]]), stroke(3.5)], { p: [0, -17], a: [0, -17], s: [[2, [100, 100]], [12, [100, 0]], [24, [100, 100]]] }),
  group('tick', [line([[-9, 6], [-2, 13], [10, 0]]), trim({ e: [[22, [0]], [40, [100]]] }), stroke(4.5)])
], { s: [[0, [88, 88, 100]], [22, [104, 104, 100]], [36, [100, 100, 100]]], o: [[0, [0]], [6, [100]]] });
const burst = layer('burst', [group('rays', [...[-45, 45, 135, 225].map(angle => {
  const rad = (angle - 90) * Math.PI / 180;
  const at = d => [Math.cos(rad) * d, Math.sin(rad) * d];
  return line([at(34), at(42)]);
}), trim({ s: [[38, [0]], [54, [100]]], e: [[30, [0]], [46, [100]]] }), stroke(3)])]);

/* streak: a star draws itself, five rays trim out, and a "+1" rises 8px
   and fades. 54 frames. */
const starPoints = Array.from({ length: 10 }, (_, i) => {
  const rad = (i * 36 - 90) * Math.PI / 180;
  const d = i % 2 ? 8 : 18;
  return [Math.cos(rad) * d, Math.sin(rad) * d];
});
const star = layer('star', [group('star', [line(starPoints, true), trim({ e: [[0, [0]], [24, [100]]] }), stroke(3.5)])],
  { p: [44, 52, 0], s: [[0, [80, 80, 100]], [22, [106, 106, 100]], [34, [100, 100, 100]]] });
const rays = layer('rays', [group('rays', [...Array.from({ length: 5 }, (_, i) => {
  const rad = (i * 72 - 90) * Math.PI / 180;
  const at = d => [Math.cos(rad) * d, Math.sin(rad) * d];
  return line([at(24), at(31)]);
}), trim({ s: [[24, [0]], [40, [100]]], e: [[16, [0]], [32, [100]]] }), stroke(3)])], { p: [44, 52, 0] });
const plusOne = layer('plus one', [group('+1', [
  line([[-7, 0], [1, 0]]), line([[-3, -4], [-3, 4]]),
  line([[5, -3], [8, -6], [8, 6]]),
  stroke(2.6)
])], { p: [[22, [72, 30, 0]], [52, [72, 22, 0]]], o: [[20, [0]], [28, [100]], [42, [100]], [52, [0]]] });

const FILES = {
  'request-sent': file('request-sent', 66, [plane, sentDots, trail]),
  'swap-done': file('swap-done', 60, [swapTick, arcs, ring]),
  'duty-confirmed': file('duty-confirmed', 60, [tile, burst]),
  streak: file('streak', 54, [plusOne, rays, star])
};

for (const [name, data] of Object.entries(FILES)) {
  const text = JSON.stringify(data);
  await fs.writeFile(path.join(repo, 'assets/motion', name + '.json'), text + '\n');
  console.log(name + '.json', text.length, 'bytes');
}
