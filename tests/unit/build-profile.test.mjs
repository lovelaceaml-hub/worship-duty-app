import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { hostingFiles } from '../../scripts/hosting-files.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

async function buildProfile(root, profile, draftOnly) {
  const out = path.join(root, profile);
  const result = spawnSync(process.execPath, ['scripts/build.mjs', '--out', out], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, RELEASE_STAMP: profile, WDS_DRAFT_ONLY: draftOnly ? '1' : '0' }
  });
  assert.equal(result.status, 0, result.stderr);
  const previewModule = await fs.readFile(path.join(out, 'app/preview.js'), 'utf8');
  const html = await fs.readFile(path.join(out, 'index.html'), 'utf8');
  const appFiles = await fs.readdir(path.join(out, 'app'));
  const release = JSON.parse(await fs.readFile(path.join(out, 'release.json'), 'utf8'));
  return { previewModule, html, appFiles, release };
}

test('build emits distinct live and preview public profiles', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'wds-build-profile-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));

  const live = await buildProfile(root, 'liveprofile', false);
  assert.match(live.previewModule, /export const draftOnly = false;/);
  assert.equal(live.release.draftOnly, false);
  assert.doesNotMatch(live.html, /luna-preview-notice|Firebase test channel|Draft preview/);
  assert.ok(!live.appFiles.includes('package.json'), 'the browser-only Node package metadata is not published');

  const preview = await buildProfile(root, 'previewprofile', true);
  assert.match(preview.previewModule, /export const draftOnly = true;/);
  assert.equal(preview.release.draftOnly, true);
  assert.match(preview.html, /Firebase test channel/);
});

test('a custom build preserves existing files in the requested output folder', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'wds-build-output-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const existing = path.join(root, 'notes.txt');
  await fs.writeFile(existing, 'keep');
  const result = spawnSync(process.execPath, ['scripts/build.mjs', '--out', root], { cwd: repo, encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /new or empty folder/);
  assert.equal(await fs.readFile(existing, 'utf8'), 'keep');
});

test('custom output cannot overlap the repository root or source folders', async t => {
  const insideSource = path.join(repo, 'app', '.build-test-output');
  const nested = spawnSync(process.execPath, ['scripts/build.mjs', '--out', insideSource], { cwd: repo, encoding: 'utf8' });
  assert.notEqual(nested.status, 0);
  assert.match(nested.stderr, /cannot overlap the repository root or source folders/);
  assert.equal(await fs.access(insideSource).then(() => true, () => false), false);

  for (const overlapping of [repo, path.dirname(repo), path.join(repo, 'APP', '.build-test-output')]) {
    const result = spawnSync(process.execPath, ['scripts/build.mjs', '--out', overlapping], { cwd: repo, encoding: 'utf8' });
    assert.notEqual(result.status, 0, overlapping);
    assert.match(result.stderr, /cannot overlap the repository root or source folders/);
  }
  const safeOutput = await fs.mkdtemp(path.join(repo, '.build-test-output-'));
  t.after(() => fs.rm(safeOutput, { recursive: true, force: true }));
  const safe = spawnSync(process.execPath, ['scripts/build.mjs', '--out', safeOutput], { cwd: repo, encoding: 'utf8' });
  assert.equal(safe.status, 0, safe.stderr);
  assert.ok(await fs.stat(path.join(safeOutput, 'index.html')));
});

test('malformed build options fail clearly', async () => {
  const missingPath = spawnSync(process.execPath, ['scripts/build.mjs', '--out'], { cwd: repo, encoding: 'utf8' });
  assert.notEqual(missingPath.status, 0);
  assert.match(missingPath.stderr, /--out needs a path/);

  const invalidMaintenance = spawnSync(process.execPath, ['scripts/build.mjs', '--out', path.join(os.tmpdir(), 'unused-wds-build-test')], {
    cwd: repo, encoding: 'utf8', env: { ...process.env, WDS_MAINTENANCE: 'yes' }
  });
  assert.notEqual(invalidMaintenance.status, 0);
  assert.match(invalidMaintenance.stderr, /WDS_MAINTENANCE must be 0 or 1/);
});

test('Hosting selects browser assets and skips local files and symlinks', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'wds-hosting-assets-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const expected = await hostingFiles(repo);
  for (const file of expected) {
    await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await fs.writeFile(path.join(root, file), '');
  }
  for (const file of ['app/package.json', 'app/.private.js', 'app/workpad.txt', 'styles/repair.js']) {
    await fs.writeFile(path.join(root, file), 'keep local');
  }
  if (process.platform !== 'win32') await fs.symlink('workpad.txt', path.join(root, 'app', 'workpad.js'));
  assert.deepEqual((await hostingFiles(root)).sort(), expected.sort());
});

test('release target wires preview to draft-only and live to writable without deploying', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'wds-release-profile-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const capture = path.join(root, 'capture.json');
  const bin = path.join(root, 'bin');
  await fs.mkdir(bin);
  const npx = path.join(bin, 'npx');
  await fs.writeFile(npx, '#!/usr/bin/env node\nconst fs = require("node:fs");\nfs.writeFileSync(process.env.WDS_CAPTURE, JSON.stringify({ args: process.argv.slice(2), draftOnly: process.env.WDS_DRAFT_ONLY, maintenance: process.env.WDS_MAINTENANCE }));\n');
  await fs.chmod(npx, 0o755);

  for (const [target, expectedDraftOnly] of [['preview', '1'], ['live', '0']]) {
    const result = spawnSync(process.execPath, ['scripts/release.mjs', target], {
      cwd: repo,
      encoding: 'utf8',
      env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH, WDS_CAPTURE: capture, WDS_FIREBASE_TOOLS: 'firebase-tools@15' }
    });
    assert.equal(result.status, 0, result.stderr);
    const invocation = JSON.parse(await fs.readFile(capture, 'utf8'));
    assert.equal(invocation.draftOnly, expectedDraftOnly);
    assert.equal(invocation.maintenance, '0');
    assert.ok(invocation.args.includes('--project'));
    assert.ok(invocation.args.includes('lv-zion-duties'));
    assert.ok(invocation.args.includes(target === 'live' ? 'deploy' : 'hosting:channel:deploy'));
  }
});
