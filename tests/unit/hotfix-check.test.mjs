/* The hotfix choice of the release workflow (.github/scripts/hotfix-check.sh)
   releases only a fix that is already on main, directly on the live commit. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.github/scripts/hotfix-check.sh');
const LONG = Array.from({ length: 30 }, (_, i) => 'line ' + i);
const FIXED = LONG.with(20, 'fixed').join('\n') + '\n';

const COPY = ['one', 'two', 'three', 'old', 'five', 'six', 'seven'].join('\n') + '\n';
const TWICE = COPY + COPY;

function repo(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hotfix-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => {
    const run = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout.trim();
  };
  const commit = files => {
    for (const [file, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      if (text === null) fs.rmSync(path.join(dir, file));
      else fs.writeFileSync(path.join(dir, file), text);
    }
    git('add', '-A');
    git('commit', '-qm', 'change');
    return git('rev-parse', 'HEAD');
  };
  git('init', '-qb', 'main');
  const old = commit({ 'app/twice.js': TWICE, 'app/a.js': LONG.join('\n') + '\n', 'app/b.js': 'b\n', 'functions/f.js': 'f\n', 'docs/d.md': 'd\n' });
  const live = commit({ 'app/b.js': 'b2\n' });
  commit({ 'app/a.js': LONG.with(1, 'not released yet').join('\n') + '\n' });
  const fix = { 'app/a.js': FIXED, 'app/new.js': 'new\n' };
  commit({ ...fix, 'app/a.js': LONG.with(1, 'not released yet').with(20, 'fixed').join('\n') + '\n', 'docs/d.md': 'd2\n', 'tests/t.js': 't\n' });
  commit({ 'app/twice.js': COPY + COPY.replace('old', 'safe') });
  const main = commit({ 'app/half.js': 'half\n', 'functions/f.js': 'f2\n' });
  const on = (parent, files) => { git('checkout', '-q', '--detach', parent); return commit(files); };
  const check = (hotfix, release = {}) => {
    const json = path.join(dir, '.git', 'live.json');
    fs.writeFileSync(json, JSON.stringify({ commit: live.slice(0, 7), maintenance: false, draftOnly: false, ...release }));
    const run = spawnSync('bash', [script, hotfix, main, json], { cwd: dir, encoding: 'utf8' });
    return { ok: run.status === 0, text: run.stdout + run.stderr };
  };
  const refuses = (hotfix, why, release) => {
    const result = check(hotfix, release);
    assert.equal(result.ok, false, result.text);
    assert.match(result.text, why);
  };
  return { dir, git, on, check, refuses, fix, old, live, main };
}

test('a fix that is on main goes out on top of the live commit, without the rest of main', t => {
  const r = repo(t);
  const result = r.check(r.on(r.live, r.fix));
  assert.ok(result.ok, result.text);
  assert.match(result.text, /- M\tapp\/a\.js\n- A\tapp\/new\.js/);
});

test('a wrong parent is refused', t => {
  const r = repo(t);
  r.refuses(r.on(r.old, r.fix), /its parent is/);
  r.refuses(r.main, /its parent is/);
  r.refuses(r.live, /its parent is/);
});

test('an extra or missing file, or any other difference from main, is refused', t => {
  const r = repo(t);
  r.refuses(r.on(r.live, { ...r.fix, 'app/extra.js': 'x\n' }), /no commit on main makes exactly/);
  r.refuses(r.on(r.live, { 'app/new.js': 'new\n' }), /no commit on main makes exactly/);
  r.refuses(r.on(r.live, { ...r.fix, 'app/new.js': 'new \n' }), /no commit on main makes exactly/);
  r.refuses(r.on(r.live, { 'app/half.js': 'half\n' }), /no commit on main makes exactly/);
});

test('the same edit in another place is refused', t => {
  const r = repo(t);
  r.refuses(r.on(r.live, { 'app/twice.js': COPY.replace('old', 'safe') + COPY }), /in the same place/);
  assert.ok(r.check(r.on(r.live, { 'app/twice.js': COPY + COPY.replace('old', 'safe') })).ok);
});

test('a change that is not on main is refused', t => {
  const r = repo(t);
  r.refuses(r.on(r.live, { 'app/b.js': 'mine\n' }), /no commit on main makes exactly/);
  r.refuses('0'.repeat(40), /not on a branch/);
  r.refuses('main', /40-character/);
});

test('anything but plain app and style files is refused', t => {
  const r = repo(t);
  for (const file of ['functions/f.js', 'firestore.rules', 'firebase.json', 'scripts/build.mjs', '.github/workflows/x.yml', 'index.html', 'docs/d.md', 'app/x.json']) {
    r.refuses(r.on(r.live, { ...r.fix, [file]: 'x\n' }), /not an app file/);
  }
  r.refuses(r.on(r.live, { 'app/b.js': null }), /only add or edit/);
  r.git('checkout', '-q', '--detach', r.live);
  fs.symlinkSync('/etc/hosts', path.join(r.dir, 'app/new.js'));
  r.refuses(r.on('HEAD', { 'app/a.js': FIXED }), /not a plain file/);
});

test('it stops when the live site is not a normal release', t => {
  const r = repo(t);
  const hotfix = r.on(r.live, r.fix);
  r.refuses(hotfix, /normal release/, { maintenance: true });
  r.refuses(hotfix, /normal release/, { draftOnly: true });
  r.refuses(hotfix, /normal release/, { commit: '' });
  r.refuses(hotfix, /not in this repository/, { commit: 'abcdef1' });
});
