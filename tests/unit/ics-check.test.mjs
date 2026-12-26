/* The calendar check after a Hosting release (deploy-guard.sh ics-live). It asks
   for a made-up name, so the calendar function's plain-text 404 is healthy; a
   broken rewrite answers with a page or a server error. curl is replaced. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const cases = [
  ['200 text/calendar; charset=utf-8', 0],
  ['404 text/plain; charset=utf-8', 0],
  ['404 text/html; charset=utf-8', 1],
  ['200 text/html; charset=utf-8', 1],
  ['500 text/plain', 1],
  ['000 ', 1]
];

test('the release check accepts only an answer from the calendar function', () => {
  const folder = mkdtempSync(join(tmpdir(), 'ics-check-'));
  try {
    for (const [answer, status] of cases) {
      writeFileSync(join(folder, 'curl'), '#!/bin/sh\nprintf %s "' + answer + '"\n', { mode: 0o755 });
      const run = spawnSync('bash', ['.github/scripts/deploy-guard.sh', 'ics-live'],
        { encoding: 'utf8', env: { ...process.env, PATH: folder + ':' + process.env.PATH, GITHUB_STEP_SUMMARY: '/dev/null' } });
      assert.equal(run.status, status, answer + '\n' + run.stdout + run.stderr);
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
