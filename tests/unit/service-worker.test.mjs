import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { hostingFiles } from '../../scripts/hosting-files.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

async function installWorker(files, { failedUrl = '', builtWorker } = {}) {
  const release = 'test7';
  const workerUrl = new URL('https://worship.example/sw.js');
  const shellUrl = new URL('./', workerUrl).href;
  const cacheData = new Map();
  const listeners = new Map();
  let active = 0;
  let peak = 0;
  let pending = 0;
  const idleWaiters = [];
  const caches = {
    async open(name) {
      if (!cacheData.has(name)) cacheData.set(name, new Map());
      const entries = cacheData.get(name);
      return {
        async put(key, value) { entries.set(String(key), value); },
        async match(key) { return entries.get(String(key)); },
        async keys() { return [...entries.keys()]; }
      };
    },
    async delete(name) { return cacheData.delete(name); },
    async keys() { return [...cacheData.keys()]; }
  };
  const fetch = async (input, options) => {
    const url = String(input);
    if (url.endsWith('/release.json')) assert.equal(options.cache, 'no-store');
    active++;
    pending++;
    peak = Math.max(peak, active);
    await new Promise(resolve => setTimeout(resolve, url === failedUrl ? 2 : 8));
    active--;
    pending--;
    idleWaiters.splice(0).forEach(resolve => resolve());
    const body = files.get(url);
    return new Response(body, { status: body && url !== failedUrl ? 200 : 404 });
  };
  const self = {
    location: workerUrl,
    addEventListener(name, callback) { listeners.set(name, callback); },
    async skipWaiting() {},
    clients: { async claim() {} },
    registration: { async showNotification() {} }
  };
  const source = builtWorker ?? (await fs.readFile(path.join(repo, 'sw.js'), 'utf8'))
    .replace("const RELEASE = 'DEV';", `const RELEASE = '${release}';`);
  vm.runInNewContext(source, { self, caches, fetch, URL, importScripts() { throw new Error('offline test'); } });
  const install = listeners.get('install');
  let waitUntil;
  install({ waitUntil(value) { waitUntil = value; } });
  const result = waitUntil.then(() => ({ cacheData, shellUrl, peak }));
  const settled = result.catch(async error => {
    while (pending) await new Promise(resolve => idleWaiters.push(resolve));
    throw error;
  });
  return { settled, cacheData, shellUrl, release, get peak() { return peak; } };
}

function releaseFiles({ release = 'test7' } = {}) {
  const shell = 'https://worship.example/';
  const files = new Map([
    [shell, '<script src="index.js?v=test7"></script><link href="styles.css?v=test7">'],
    ['https://worship.example/manifest.json', '{}'],
    ['https://worship.example/icon.svg', '<svg/>'],
    ['https://worship.example/release.json', JSON.stringify({ release })],
    ['https://worship.example/index.js?v=test7', Array.from({ length: 17 }, (_, index) => `import "./module-${index}.js?v=test7";`).join('\n')],
    ['https://worship.example/styles.css?v=test7', 'body{}']
  ]);
  for (let index = 0; index < 17; index++) {
    files.set(`https://worship.example/module-${index}.js?v=test7`, `export const module${index} = ${index};`);
  }
  return files;
}

test('the offline release installer fetches several files at once and stores the complete dependency graph', async () => {
  const worker = await installWorker(releaseFiles());
  const result = await worker.settled;
  assert.ok(result.peak >= 2, 'independent files are fetched concurrently');
  assert.ok(result.peak <= 6, 'prefetch concurrency stays bounded');
  const entries = result.cacheData.get('wds-test7');
  assert.equal(entries.size, 22, 'shell, manifest, icon, entry script, stylesheet and 17 modules are cached');
  assert.ok(entries.has(result.shellUrl));
});

test('a failed file rejects installation and removes every cached part of the release', async () => {
  const failedUrl = 'https://worship.example/module-4.js?v=test7';
  const worker = await installWorker(releaseFiles(), { failedUrl });
  await assert.rejects(worker.settled, /A file of the release did not load/);
  assert.deepEqual(Array.from(await worker.cacheData.keys()), [], 'the partial release cache is deleted');
  assert.ok(worker.peak <= 6, 'failure does not exceed the concurrency bound');
});

test('a deployment during installation discards the new offline copy', async () => {
  const worker = await installWorker(releaseFiles({ release: 'next' }));
  worker.cacheData.set('wds-previous', new Map());
  await assert.rejects(worker.settled, /release changed/);
  assert.deepEqual([...worker.cacheData.keys()], ['wds-previous']);
});

test('the built worker reaches every shipped module, stylesheet and asset on a cold installation', async t => {
  const out = await fs.mkdtemp(path.join(os.tmpdir(), 'wds-offline-'));
  t.after(() => fs.rm(out, { recursive: true, force: true }));
  execFileSync(process.execPath, ['scripts/build.mjs', '--out', out], {
    cwd: repo, env: { ...process.env, RELEASE_STAMP: 'test7', WDS_DRAFT_ONLY: '0' }
  });
  const origin = 'https://worship.example/';
  const files = new Map();
  const workerSource = await fs.readFile(path.join(out, 'sw.js'), 'utf8');
  const shipped = (await hostingFiles(repo)).filter(file => file !== 'sw.js');
  for (const file of shipped) {
    const suffix = ['index.html', 'manifest.json', 'icon.svg'].includes(file) ? '' : '?v=test7';
    const url = origin + (file === 'index.html' ? '' : file.split(path.sep).join('/')) + suffix;
    files.set(url, await fs.readFile(path.join(out, file)));
  }
  const expected = [...files.keys()].sort();
  files.set(origin + 'release.json', await fs.readFile(path.join(out, 'release.json')));
  const worker = await installWorker(files, { builtWorker: workerSource });
  const { cacheData } = await worker.settled;
  assert.deepEqual([...cacheData.get('wds-test7').keys()].sort(), expected);
});
