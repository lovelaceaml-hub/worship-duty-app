import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

async function installWorker(files, { failedUrl = '' } = {}) {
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
  const fetch = async input => {
    const url = String(input);
    active++;
    pending++;
    peak = Math.max(peak, active);
    await new Promise(resolve => setTimeout(resolve, url === failedUrl ? 2 : 8));
    active--;
    pending--;
    idleWaiters.splice(0).forEach(resolve => resolve());
    const body = files.get(url);
    return { ok: !!body && url !== failedUrl, clone() { return this; }, async text() { return body || ''; } };
  };
  const self = {
    location: workerUrl,
    addEventListener(name, callback) { listeners.set(name, callback); },
    async skipWaiting() {},
    clients: { async claim() {} },
    registration: { async showNotification() {} }
  };
  const source = (await fs.readFile(path.join(repo, 'sw.js'), 'utf8'))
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

function releaseFiles({ missing = '' } = {}) {
  const shell = 'https://worship.example/';
  const files = new Map([
    [shell, '<script src="index.js?v=test7"></script><link href="styles.css?v=test7">'],
    ['https://worship.example/manifest.json', '{}'],
    ['https://worship.example/icon.svg', '<svg/>'],
    ['https://worship.example/index.js?v=test7', Array.from({ length: 17 }, (_, index) => `import "./module-${index}.js?v=test7";`).join('\n')],
    ['https://worship.example/styles.css?v=test7', 'body{}']
  ]);
  for (let index = 0; index < 17; index++) {
    files.set(`https://worship.example/module-${index}.js?v=test7`, `export const module${index} = ${index};`);
  }
  if (missing) files.delete(missing);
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
