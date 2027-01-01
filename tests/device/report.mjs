import fs from 'node:fs';
const [file, engine, want] = process.argv.slice(2);
const runs = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse) : [];
let bad = runs.length < Number(want) ? 1 : 0;
for (const run of runs) {
  console.log('\n' + [engine, run.auto, run.screen, run.agent, run.error ? 'ERROR ' + run.error : ''].join(' | '));
  if (run.error) bad++;
  for (const r of run.results) { if (!r.ok) bad++; console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + ' | ' + r.seen); }
}
process.exit(bad ? 1 : 0);
