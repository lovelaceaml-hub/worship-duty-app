// Exercise the comparison with sample data. Mock mail delivery for the sync variant.
import {chromium, firefox, webkit} from 'playwright';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {AXE} from '../browser/a11y-screens.mjs';

const [file, engine='chromium', dir] = process.argv.slice(2);
const deployed = /^https:\/\/lv-zion-duties--phone-review-[\w-]+\.web\.app\/$/.test(file);
const syncTest = process.argv.includes('--sync');
const url = deployed ? file : syncTest ? 'https://lv-zion-duties--phone-review-fixture.web.app/' : 'https://review.test/';
const browser = await ({chromium,firefox,webkit})[engine].launch(
  engine==='chromium' && process.env.WDS_CHROMIUM ? {executablePath:process.env.WDS_CHROMIUM} : {});
const page=await browser.newPage({viewport:{width:375,height:812},hasTouch:engine!=='firefox',
  isMobile:engine!=='firefox', reducedMotion:'reduce', serviceWorkers:'block',timezoneId:'America/Los_Angeles'});
page.setDefaultTimeout(12000);
const errors=[];
page.on('pageerror', e=>errors.push(e.message));
await page.route('**/*', route=>{
  if (route.request().url()===url) return deployed ? route.continue() : route.fulfill({path:file,contentType:'text/html'});
  errors.push('Unexpected request for '+route.request().resourceType());
  return route.abort();
});
const ready = key=>page.waitForFunction(k=>document.body.dataset.ready===k,key);
const click = selector=>engine==='firefox' ? page.locator(selector).click() : page.locator(selector).tap();
const text = selector=>page.locator(selector).innerText();
const shot = async name=>{
  if (!dir || engine!=='chromium') return;
  mkdirSync(dir,{recursive:true});
  await page.screenshot({path:dir+'/review-'+name+'.png'});
};
const after=page.frameLocator('#new iframe');
const before=page.frameLocator('#old iframe');
async function geometry(sizes,split=false) {
  for(const [width,height] of sizes) {
    await page.setViewportSize({width,height});
    // Wait for resize delivery on both the viewport and the transformed pane.
    await page.waitForFunction(({width,split})=>{
      if(innerWidth!==width) return false;
      if(!split || width>1140) return true;
      const lane=document.querySelector('.lane');
      const target=(lane.clientWidth-parseFloat(getComputedStyle(lane).gap))/2;
      const actual=document.querySelector('#new .stage').getBoundingClientRect().width;
      return Math.abs(actual-Math.min(target,innerHeight<=570 && width>=610 ? 390*.86 : 390))<=1;
    },{width,split});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    const result=await page.evaluate(split=>{
      const errors=[];
      if(document.documentElement.scrollWidth>innerWidth+1) errors.push('page overflow');
      const area=document.querySelector('dialog[open]') || document;
      const visible=sel=>[...area.querySelectorAll(sel)].filter(x=>x.offsetWidth>0);
      for (const b of visible('button,textarea,select')) {
        const r=b.getBoundingClientRect();
        if(r.left < -1 || r.right>innerWidth+1 || (b.matches('button') && b.scrollWidth>b.clientWidth+2))
          errors.push('clipped '+(b.id||b.textContent));
      }
      if (split) {
        const [a,b]=visible('.stage').map(e=>e.getBoundingClientRect());
        if (!b || a.right>b.left || b.right>innerWidth || a.width<120) errors.push('comparison '+[a.width,b?.right,innerWidth]);
        const picker=document.querySelector('#screen').getBoundingClientRect();
        if (picker.width && picker.height<44) errors.push('short picker');
        const choices=['keep-before','keep-after','adjust'].map(id=>document.getElementById(id).getBoundingClientRect());
        if (choices.some((r,i)=>r.bottom>innerHeight+1 || r.height<44 || Math.abs(r.top-choices[0].top)>1 ||
              Math.abs(r.height-choices[0].height)>1 || (i>0 && choices[i-1].right>r.left))) errors.push('misaligned decisions');
        if(Math.abs(choices[0].width-choices[1].width)>1)errors.push('uneven keep buttons');
      }
      return errors;
    },split);
    assert.deepEqual(result,[],width+'px '+result.join(', '));
    if (split && [375,1280].includes(width)) await shot(width);
  }
}
const noCritical=async()=>{
  if(engine!=='chromium')return;
  if(!await page.evaluate(()=>!!window.axe)) await page.addScriptTag({path:AXE});
  const findings=await page.evaluate(async()=>{
    const r=await window.axe.run(document,{iframes:false,preload:false,resultTypes:['violations']});
    return r.violations.filter(v=>['serious','critical'].includes(v.impact)).map(v=>[v.id,v.nodes.map(n=>n.target)]);
  });
  assert.deepEqual(findings,[]);
};
try {
  await page.goto(url);
  await ready('requests');
  assert.deepEqual(await page.locator('iframe').evaluateAll(fs=>fs.map(f=>f.contentWindow.WD_FAKE)),[true,true]);
  assert.equal(await text('#done'),'0/35');
  if (deployed || syncTest) {
    await click('#cloud');
    await noCritical();
    await shot('sync');
    await page.fill('#cloud-email','reviewer@example.com');
    let signIn;
    await page.route('https://identitytoolkit.googleapis.com/**',route=>{
      if(route.request().url().includes('/accounts:sendOobCode?')) signIn=route.request().postDataJSON();
      return route.fulfill({json:{email:'reviewer@example.com'},headers:{'access-control-allow-origin':'*'}});
    });
    await click('#cloud-submit');
    await page.waitForFunction(()=>document.querySelector('#cloud-message').textContent.includes('inbox'));
    assert.equal(signIn.requestType,'EMAIL_SIGNIN');
    assert.equal(signIn.continueUrl,url);
    assert.match(signIn.tenantId,/^Design-Review-/);
    assert.ok(signIn.canHandleCodeInApp);
    await click('#cloud-close');
    assert.equal(await text('#cloud'),'Sync');
  }
  const sizes=[[320,568],[360,720],[390,844],[430,900],[469,844],[470,844],[568,320],[610,375],[667,375],[844,390],[1024,768],[1141,768],[1280,900],[375,812]];
  await geometry(sizes,true);
  await noCritical();
  assert.equal(await text('#keep-before'),'Keep Before');
  assert.equal(await text('#keep-after'),'Keep After');
  await click('#keep-before');await ready('services');
  assert.match(await text('#receipt'),/Kept Before/);
  await page.reload();await ready('services');
  await click('#progress');
  await page.selectOption('#filter','before');
  assert.equal(await page.locator('#checklist button').count(),1);
  await click('#checklist button');await ready('requests');
  assert.equal(await page.getAttribute('#keep-before','aria-pressed'),'true');
  await click('#adjust');
  assert.equal(await page.getAttribute('[data-basis="before"]','aria-pressed'),'true');
  await page.selectOption('#font','large');
  assert.equal(await before.locator('html').evaluate(e=>e.style.fontSize),'18px');
  assert.equal(await after.locator('html').evaluate(e=>e.style.fontSize),'16px');
  await click('#pick');await click('#aim');
  assert.match(await text('#point'),/% across/);
  await click('[data-basis="after"]');
  assert.equal(await text('#point'),'');
  assert.equal(await before.locator('html').evaluate(e=>e.style.fontSize),'16px');
  await click('[data-basis="before"]');
  await page.fill('#comment','Keep the original layout and enlarge its text.');
  await shot('adjust-before');
  await click('#save');await ready('services');
  await click('#keep-after');await ready('editor');
  await click('#keep-before');await ready('fill');
  await click('#progress');
  assert.match(await text('#checklist'),/Adjust Before/);
  await shot('decisions');
  await page.selectOption('#filter','after');
  assert.equal(await page.locator('#checklist button').count(),1);
  await page.selectOption('#filter','change');
  await click('#checklist button');await ready('requests');
  assert.equal(await before.locator('html').evaluate(e=>e.style.fontSize),'18px');
  await click('#reopen');
  await page.evaluate(()=>{record('services',null);record('editor',null);});
  await click('[data-mode="before"]');
  await click('#keep-after');
  assert.equal(await text('#done'),'0/35','Viewing a different pane never votes');
  assert.equal(await page.getAttribute('[data-mode="after"]','aria-pressed'),'true');
  await click('[data-mode="both"]');
  await click('#keep-after'); await ready('services');
  assert.equal(await text('#done'),'1/35');
  assert.match(await text('#receipt'),/Requests/);
  await click('#undo');await ready('requests');
  assert.equal(await text('#done'),'0/35');
  await click('#adjust');
  await page.selectOption('#spacing','tight');
  await page.selectOption('#font','large');
  await page.selectOption('#corners','square');
  assert.equal(await after.locator('html').evaluate(e=>e.style.fontSize),'18px');
  assert.equal(await before.locator('html').evaluate(e=>e.style.fontSize),'16px');
  assert.equal(await after.locator('.request-answer .primary').first().evaluate(e=>getComputedStyle(e).borderRadius),'4px');
  await click('#pick');
  const target=await after.locator('.request-answer .primary').first().evaluate(el=>{
    const r=el.getBoundingClientRect();
    return {x:(r.x+r.width/2)/innerWidth,y:(r.y+r.height/2)/innerHeight};
  });
  const overlay=await page.locator('#aim').boundingBox();
  await page.locator('#aim').click({position:{x:target.x*overlay.width,y:target.y*overlay.height}});
  assert.match(await text('#point'),/Approve.*% across/);
  const note='Use the same height for both buttons.';
  await page.fill('#comment',note);
  await geometry([[320,640],[667,375],[1280,900],[375,812]]);
  await noCritical();
  await shot('adjust');
  await page.fill('#comment',note+' <b>test</b>');
  await click('#save'); await ready('services');
  assert.equal(await after.locator('html').evaluate(e=>e.style.fontSize),'16px');
  await click('#next'); await ready('editor');
  assert.equal(await text('#done'),'1/35');
  await click('#keep-after');await ready('fill');
  await page.reload();await ready('fill');
  assert.equal(await text('#done'),'2/35');
  await click('#progress');
  await geometry([[320,600],[667,375],[375,812]]);
  await noCritical();
  await shot('checklist');
  await page.selectOption('#filter','change');
  assert.equal(await page.locator('#checklist button').count(),1);
  assert.ok((await text('#checklist')).includes(note));
  assert.equal(await page.locator('#checklist b').count(),0);
  // No OS clipboard writes, shares or live records even when verifying the channel.
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async s=>{window.copied=s;}}}));
  await click('#copy');
  const report=await page.evaluate(()=>window.copied);
  for(const word of [note,'Spacing','Item','Phone','Keep After (1)','Keep Before (0)','Adjust After','To review (33)','Service editor']) assert.ok(report.includes(word),word);
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:undefined}));
  await click('#copy');
  assert.equal(await page.locator('#manual-copy').inputValue(),report);
  await click('#checklist button'); await ready('requests');
  assert.equal(await after.locator('html').evaluate(e=>e.style.fontSize),'18px');
  await click('#adjust');
  assert.equal(await page.inputValue('#comment'),note+' <b>test</b>');
  await click('#defaults');await click('#cancel');
  assert.equal(await after.locator('html').evaluate(e=>e.style.fontSize),'18px');
  await click('#reopen');assert.equal(await text('#done'),'1/35');
  await click('#undo');await ready('requests');
  assert.equal(await text('#done'),'2/35');
  await click('#extras');await page.selectOption('#role','S. Leah');await ready('my');
  await page.selectOption('#theme','dark');await click('#extras');await click('#progress');await noCritical();
  await click('#continue');await ready('services');
  assert.equal(await page.inputValue('#role'),'B. Adam');
  assert.equal(await text('#done'),'2/35');
  // A completed queue must stop at the review, with no extra approvals.
  await page.evaluate(()=>{
    for(const key of reviewKeys()) if(key!==current() && pending(key)) record(key,{kind:'approved',...context()});
  });
  await click('#keep-after');
  await page.locator('#review[open]').waitFor();
  assert.equal(await text('#done'),'35/35');
  assert.equal(await page.locator('#continue').isVisible(),false);
  await page.selectOption('#filter','after');
  assert.equal(await page.locator('#checklist button').count(),34,'Legacy approvals map to After');
  await page.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw Error('Storage disabled');},configurable:true}));
  await page.reload();await ready('requests');
  await click('#keep-after');await ready('services');
  assert.equal(await text('#done'),'1/35');
  assert.ok(await page.locator('#decisions .storage-warning').isVisible());
  assert.deepEqual(errors,[]);
  console.log(engine,'review decisions, adjustments, resume, copy, role changes, completion, offline isolation and storage fallback passed');
} finally { await browser.close(); }
