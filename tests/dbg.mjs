import { startServer, launch, openPage, unlock, signIn, tab } from './browser/harness.mjs';
const s=await startServer('.'), b=await launch();
const {page}=await openPage(b,s.url,{fixture:{patch:{'schedule/2026-07-18_morning':{assignments:{Presider:'B. Adam'}}}}});
await page.emulateMedia({reducedMotion:'no-preference'}); await unlock(page); await signIn(page,'B. Adam'); await page.setViewportSize({width:382,height:678}); await tab(page,'songs'); await page.waitForTimeout(1500);
console.log('DBG', JSON.stringify(await page.evaluate(async()=>{const f=()=>new Promise(requestAnimationFrame),out=[document.documentElement.scrollHeight];scrollTo({top:150,behavior:'instant'});for(let i=0;i<20;i++){out.push(scrollY);await f();}
const n=document.querySelector('#song-root .dp [data-step="1"]');n.focus({preventScroll:true});out.push('click');n.click();for(let i=0;i<30;i++){out.push(scrollY);await f();}return out;})));
await b.close(); s.stop();
