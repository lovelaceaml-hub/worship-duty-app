import fs from 'node:fs';
const [file, engine] = process.argv.slice(2);
const runs = fs.readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse);
let bad = runs.length < 3 ? 1 : 0;
for (const run of runs) {
  console.log('\n' + engine + ' | ' + run.agent + ' | ' + run.screen + (run.error ? ' | ERROR ' + run.error : ''));
  if (run.error) bad++;
  for (const r of run.results) {
    if (r.schedule) { if (!r.ok) bad++; console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.seen ? ' | ' + r.seen : '')); continue; }
    const jpeg = /^image image\/jpeg \d+x\d+ (\d+) KB$/.exec(r.sent[0] || '');
    const ok = (r.typed ? r.kept === (r.sent.length ? '' : 'Read this please') : true) && (/jpg$/.test(r.name) ? jpeg && jpeg[1] < 4096 && /Received image/.test(r.shown)
      : /heic$/.test(r.name) ? (engine.startsWith('apple') ? jpeg && /Received image/.test(r.shown) : jpeg || (!r.sent.length && /could not open that photo/.test(r.shown)))
      : /csv$/.test(r.name) ? r.sent[0] === 'table' && /Received table/.test(r.shown)
      : /xlsx$/.test(r.name) ? /Choose the schedule worksheet/.test(r.shown) : r.sent[0] === 'pdf' && /Received pdf/.test(r.shown));
    if (!ok) bad++;
    console.log((ok ? 'PASS ' : 'FAIL ') + [r.name, r.sizeKB + ' KB', r.typed ? 'text typed' : 'no text', r.refresh ? 'chat refreshed' : '', 'sent: ' + (r.sent[0] || 'nothing'), 'shown: ' + r.shown.slice(0, 130)].filter(Boolean).join(' | '));
  }
}
process.exit(bad ? 1 : 0);
