import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {initializeTestEnvironment,assertFails,assertSucceeds} from '@firebase/rules-unit-testing';
import {set,ref,get,serverTimestamp,remove} from 'firebase/database';

const rules=readFileSync(new URL('./database.rules.json',import.meta.url),'utf8');
const projectId='demo-wds-review-default-rtdb';
const env=await initializeTestEnvironment({projectId,database:{rules}});
const db=ctx=>ctx.database('https://'+projectId+'.firebaseio.com');
const email='example@example.com',tenant='review';
const as=(uid,verified=true,provider=tenant,mail=email)=>db(env.authenticatedContext(uid,{
  email:mail,email_verified:verified,firebase:{tenant:provider,sign_in_provider:'password',identities:{}}
}));
const root='reviews/owner/5209b688f264',path=root+'/requests';
const decision={kind:'approved',seq:1,savedAt:serverTimestamp(),size:'390',type:'16',theme:'light',role:'B. Adam',scenario:'normal'};
try {
  await env.withSecurityRulesDisabled(ctx=>set(ref(db(ctx),'reviewers/owner'),{tenant,email}));
  const owner=as('owner');
  await assertSucceeds(set(ref(owner,path),decision));
  await assertSucceeds(get(ref(owner,root)));
  const change={...decision,kind:'change',seq:2,point:'Header',comment:'Move this button',spacing:'tight',font:'',corners:'soft'};
  for(const denied of [db(env.unauthenticatedContext()),as('someone'),as('owner',false),
    as('owner',true,'another'),as('owner',true,tenant,'incorrect@example.com')]) {
    await assertFails(get(ref(denied,root)));
    await assertFails(set(ref(denied,path),change));
  }
  for(const item of ['reviewers/owner','ownerId','reviews','reviews/owner','reviews/other/5209b688f264']) {
    await assertFails(get(ref(owner,item)));
    await assertFails(set(ref(owner,item),decision));
  }
  await assertFails(set(ref(owner,root+'/not-a-screen'),decision));
  for(const patch of [{seq:1},{seq:3},{comment:'z'.repeat(1801)},{size:'invalid'},
    {extra:'unexpected'},{savedAt:1},{kind:'deployed'},{corners:'bad'}])
    await assertFails(set(ref(owner,path),{...change,...patch}));
  await assertSucceeds(set(ref(owner,path),change));
  assert.equal((await get(ref(owner,path))).val().comment,change.comment);
  await assertFails(remove(ref(owner,path)));
  await assertSucceeds(set(ref(owner,path),{seq:3,kind:'pending',savedAt:serverTimestamp()}));
  for(const kind of ['before','after']) {
    await assertSucceeds(set(ref(owner,root+'/'+(kind==='before'?'my':'home')),{...decision,kind}));
  }
  await assertFails(set(ref(owner,path),{...decision,seq:4,kind:'before',basis:'after'}));
  await assertFails(set(ref(owner,path),{...change,seq:4,basis:'unknown'}));
  await assertSucceeds(set(ref(owner,path),{...change,seq:4,basis:'before'}));
  assert.equal((await get(ref(owner,path))).val().basis,'before');
  await assertSucceeds(set(ref(owner,path),{...change,seq:5,basis:'after'}));
  const gallery=root+'/shot-manage-requests';
  await assertSucceeds(set(ref(owner,gallery),{...decision,kind:'before'}));
  await assertSucceeds(set(ref(owner,gallery),{...change,basis:'after',items:'[{"label":"Detail","note":"Move up"}]'}));
  await assertFails(set(ref(owner,gallery),{...change,seq:3,items:'X'.repeat(24001)}));
  await assertFails(set(ref(owner,gallery),{...decision,seq:3,items:'[]'}));
  await assertFails(set(ref(owner,root+'/shot-unrecognized'),decision));
  console.log('Passed reviewer isolation, validation, revisions and reopening');
} finally {await env.cleanup();}
