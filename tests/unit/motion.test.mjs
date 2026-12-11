import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hostingFiles } from '../../scripts/hosting-files.mjs';
import { playLottie } from '../../app/ui/motion.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const NAMES = ['success-check', 'songs-confirmed', 'all-caught-up', 'loading'];

/* Every colour in a Lottie file: stroke and fill "c" values. */
function colours(node, out = []) {
  if (Array.isArray(node)) node.forEach(item => colours(item, out));
  else if (node && typeof node === 'object') {
    if ((node.ty === 'st' || node.ty === 'fl') && node.c) out.push(node.c.k);
    Object.values(node).forEach(value => colours(value, out));
  }
  return out;
}

test('the Lottie files parse and are small, monochrome and transparent', async () => {
  for (const name of NAMES) {
    const text = await fs.readFile(path.join(repo, 'assets/motion', name + '.json'), 'utf8');
    const data = JSON.parse(text);
    assert.ok(text.length < 12000, name + ' stays small');
    for (const key of ['v', 'fr', 'ip', 'op', 'w', 'h', 'layers']) assert.ok(key in data, name + ' has ' + key);
    assert.ok(data.op > data.ip && data.layers.length > 0, name + ' has frames and layers');
    assert.equal(data.layers.filter(layer => layer.ty === 1).length, 0, name + ' has no solid background');
    const used = new Set(colours(data).map(c => JSON.stringify(c)));
    assert.equal(used.size, 1, name + ' uses one ink colour');
  }
});

test('the motion files and the player are Hosting files the app names with a stamp', async () => {
  const files = await hostingFiles(repo);
  const source = await fs.readFile(path.join(repo, 'app/ui/motion.js'), 'utf8');
  for (const file of [...NAMES.map(name => 'assets/motion/' + name + '.json'), 'vendor/lottie_light.min.js']) {
    assert.ok(files.includes(path.join(...file.split('/'))), file + ' is published');
    assert.ok(source.includes("'" + file + "?v=DEV'"), file + ' is named in full with its stamp');
  }
});

test('playLottie ignores a missing element or an unknown name', async () => {
  assert.equal(await playLottie(null, 'loading'), null);
  assert.equal(await playLottie({ dataset: {} }, 'nope'), null);
});
