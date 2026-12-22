import {test} from 'node:test';
import {assertFails,assertSucceeds} from '@firebase/rules-unit-testing';
import {doc,getDoc,setDoc,updateDoc} from 'firebase/firestore';
import {SVC,startRules} from './harness.mjs';

test('paused browser writers stop, reads remain and the same clients recover when the flag is off',async()=>{
 const h=await startRules();
 try {
  await h.reset({'app/writerPause':{paused:true}});
  const admin=h.as('B. Adam'), presider=h.as('B. Caleb');
  const schedule=doc(admin,'schedule',SVC),setlist=doc(presider,'setlists',SVC);
  await assertSucceeds(getDoc(doc(h.as('nobody'),'schedule',SVC)));
  await assertSucceeds(getDoc(setlist));
  await assertFails(updateDoc(schedule,{time:'10:00'}));
  await assertFails(updateDoc(setlist,{songs:[]}));
  await assertFails(setDoc(doc(admin,'app','writerPause'),{paused:false}));
  await h.env.withSecurityRulesDisabled(async ctx=>setDoc(doc(ctx.firestore(),'app','writerPause'),{paused:false}));
  await assertSucceeds(updateDoc(schedule,{time:'10:00'}));
  await assertSucceeds(updateDoc(setlist,{songs:[]}));
 }finally{await h.cleanup();}
});
