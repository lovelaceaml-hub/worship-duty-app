// Operator-only. Read the private report on demand through the signed-in Firebase CLI.
// Never print a login token, an email address or the reviewer UID.
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const revision=process.argv[2]||'7fe746c67458';
if(!/^[a-f0-9]{12}$/.test(revision)) throw Error('Expected the comparison fingerprint.');
const cwd=mkdtempSync(join(tmpdir(),'wds-review-read-'));
function get(path) {
  const args=['database:get',path,'--instance','lv-zion-duties-test-default-rtdb',
    '--project','lv-zion-duties-test','--non-interactive'];
  try {return JSON.parse(execFileSync('firebase',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}));}
  catch {throw Error('Unable to read the private test database. Check the Firebase CLI session.');}
}
try {
  const uid=get('/ownerId');
  if(typeof uid!=='string'||!/^[A-Za-z0-9_-]+$/.test(uid)) throw Error('No designated reviewer.');
  const pages=get('/reviews/'+uid+'/'+revision)||{};
  const report={revision,approved:[],changes:[],reopened:[]};
  for (const [page,row] of Object.entries(pages)) {
    const {kind,seq,savedAt,...details}=row;
    const section={before:'approved',after:'approved',approved:'approved',change:'changes',pending:'reopened'}[kind];
    if (!section) throw Error('Unknown decision type.');
    if (section==='approved') details.keep=kind==='before'?'before':'after';
    if (section==='changes') details.basis=details.basis||'after';
    if (details.items) {
      try { details.items=JSON.parse(details.items); } catch { details.items='Unreadable item notes'; }
    }
    if (page.startsWith('shot-')) details.collection='Original gallery (1fb3b5c to 74e61d2)';
    report[section].push({page,updated:new Date(savedAt).toISOString(),...details});
  }
  console.log(JSON.stringify(report,null,2));
} finally {rmSync(cwd,{recursive:true,force:true});}
