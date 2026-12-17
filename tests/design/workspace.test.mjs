// Run with a generated viewer and either the real static gallery or isolated
// image fixtures in CI. Never sign in or send any sample votes over the network.
import {chromium,firefox,webkit} from 'playwright';
import {mkdirSync,readFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import assert from 'node:assert/strict';
const [file,engine='chromium',folder]=process.argv.slice(2);
const browser=await ({chromium,firefox,webkit})[engine].launch(
  engine==='chromium'&&process.env.WDS_CHROMIUM?{executablePath:process.env.WDS_CHROMIUM}:{});
try {
  const p=await browser.newPage({viewport:{width:375,height:812},reducedMotion:'reduce',
    timezoneId:'America/Los_Angeles',isMobile:engine!=='firefox',hasTouch:engine!=='firefox'});
  p.setDefaultTimeout(15000);
  const published=/^https:\/\/lv-zion-duties--phone-review-[\w-]+\.web\.app\/$/.test(file);
  const origin=published?file:'https://lv-zion-duties--phone-review-fixture.web.app/';
  const gallery=JSON.parse(readFileSync(new URL('./gallery.json',import.meta.url),'utf8'));
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message.slice(0,120)));
  let html=published?'':readFileSync(file,'utf8');
  const mock=html.includes('const archivePages=[];');
  if(mock){
    const variants={};
    for(const theme of ['light','dark'])for(const device of ['phone','desktop']){
      const width=device==='phone'?390:1280, height=900;
      const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="gray"/></svg>`;
      const pixel={src:'data:image/svg+xml;base64,'+Buffer.from(svg).toString('base64'),width,height};
      variants[theme+'-'+device]=[pixel,pixel];
    }
    html=html.replace('const archivePages=[];',()=> 'const archivePages='+JSON.stringify(gallery.map(g=>({...g,variants})))+';');
  }
  await p.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin+'/'===origin){
      if(url.pathname==='/')return published?route.continue():route.fulfill({contentType:'text/html',body:html});
      if(/^\/gallery\/\d+\.png$/.test(url.pathname)){
        if(published)return route.continue();
        return route.fulfill({contentType:'image/png',path:join(dirname(file),url.pathname)});
      }
    }
    errors.push('Unexpected network request: '+url.hostname);return route.abort();
  });
  const tap=async selector=>p.locator(selector)[engine==='firefox'?'click':'tap']();
  const ready=async key=>{
    await p.waitForFunction(k=>[k,'error'].includes(document.body.dataset.ready),key);
    assert.equal(await p.locator('body').getAttribute('data-ready'),key,await p.locator('#status').innerText());
  };
  const shoot=async tag=>{
    if(!folder||engine!=='chromium')return;
    mkdirSync(folder,{recursive:true});
    await p.screenshot({path:join(folder,tag+'.png')});
  };
  const layout=async name=>{
    await tap('#layout [data-layout="'+name+'"]');
    assert.equal(await p.locator('body').getAttribute('data-layout'),name);
  };
  const geometry=async(width,height)=>{
    await p.setViewportSize({width,height});
    await p.waitForFunction(w=>innerWidth===w,width);
    await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const issue=await p.evaluate(()=>{
      const bad=[];
      if(document.documentElement.scrollWidth>innerWidth+1)bad.push('scroll');
      for(const el of document.querySelectorAll('button,select,input,textarea')){
        const r=el.getBoundingClientRect();
        if(!r.width)continue;
        if(r.left< -1 || r.right>innerWidth+1)bad.push('outside '+el.id);
        if(el.matches('button') && el.scrollWidth>el.clientWidth+1) bad.push('clip '+el.id);
      }
      const stage=[...document.querySelectorAll('.stage')].map(e=>e.getBoundingClientRect());
      if(stage.every(r=>r.width) && stage[0].right>stage[1].left)bad.push('frame overlap');
      const buttons=[...document.querySelectorAll('[data-keep],#adjust')].map(el=>el.getBoundingClientRect());
      if(buttons.some(b=>b.width>0&&(Math.abs(b.y-buttons[0].y)>1||b.bottom>innerHeight+2)))bad.push('decision bar');
      return bad;
    });
    assert.deepEqual(issue,[],width+'px · '+issue);
  };
  const pin=async selector=>{
    await tap('#pick');
    const xy=await p.frameLocator('#new iframe').locator(selector).first().evaluate(e=>{
      const r=e.getBoundingClientRect();return [(r.x+r.width/2)/innerWidth,(r.y+r.height/2)/innerHeight];
    });
    const rect=await p.locator('#aim').boundingBox();
    await p.locator('#aim').click({position:{x:rect.width*xy[0],y:rect.height*xy[1]}});
  };
  await p.goto(origin+'?layout=detailed&source=live');await ready('requests');
  const widths=[320,360,375,390,393,412,430,480,568,640,641,767,768,820,899,900,1024,1140,1141,1180,1280,1440,1920];
  const after=p.frameLocator('#new iframe');
  const select=after.locator('[data-change="request-choice"]');
  await select.selectOption('__open');
  for(const name of ['mobile','detailed']){
    await layout(name);
    for(const w of widths)await geometry(w,w===640?360:860);
    assert.equal(await select.inputValue(),'__open','switch must keep the live sample mounted');
    await shoot(name+'-wide');
    await geometry(375,812);
    await shoot(name+'-narrow');
  }
  await tap('#pages');await p.fill('#search-pages','Request');
  assert.ok(await p.locator('aside button:visible').count()>=2);
  await p.locator('#search-pages').press('Escape');
  await tap('#adjust');await pin('.request-answer .primary');
  await p.fill('#wording','Confirm cover');
  await p.selectOption('#rounding','square');
  await p.fill('#pin-note','Keep the label short');
  await layout('mobile');assert.equal(await p.inputValue('#wording'),'Confirm cover');
  assert.equal(await after.locator('.request-answer .primary').first().innerText(),'Confirm cover');
  await tap('#original');
  assert.notEqual(await after.locator('.request-answer .primary').first().innerText(),'Confirm cover');
  await tap('#original');
  await pin('.request-answer .ghost');
  assert.equal(await p.locator('#pin-list option').count(),2);
  await p.fill('#pin-note','Give this more space');
  await p.selectOption('#weight','bold');
  await layout('detailed');await geometry(1280,900);await shoot('multi-edit');
  await tap('#save');await ready('services');
  await layout('mobile');await tap('#progress');
  const notes=await p.innerText('#checklist');
  for (const word of ['Confirm cover','Keep the label short','Give this more space'])assert.ok(notes.includes(word),word);
  await p.selectOption('#filter','change');await tap('#checklist button');await ready('requests');
  assert.equal(await after.locator('.request-answer .primary').first().innerText(),'Confirm cover');
  await tap('#gallery');await ready('shot-manage-requests');assert.equal(await p.innerText('#done'),'0/40');
  await layout('detailed');await tap('#old .capture');await tap('#zoom-fit');await tap('#zoom-close');
  await p.selectOption('#capture-size','desktop');await ready('shot-manage-requests');
  await p.selectOption('#theme','dark');await ready('shot-manage-requests');
  await shoot('gallery-desktop');await geometry(320,670);
  await layout('mobile');await tap('#adjust');await tap('[data-basis=before]');
  await tap('#pick');await tap('#aim');await p.fill('#pin-note','Align this heading');
  await layout('detailed');await tap('#save');await ready('shot-manage-planning');
  await p.reload();await ready('shot-manage-planning');
  assert.equal(await p.locator('body').getAttribute('data-layout'),'detailed');
  assert.equal(await p.innerText('#done'),'1/40');
  await tap('#prev');await ready('shot-manage-requests');await tap('#adjust');
  assert.equal(await p.inputValue('#pin-note'),'Align this heading');
  await tap('#cancel');
  await tap('#interactive');await ready('requests');
  assert.equal(await p.innerText('#done'),'1/35');
  await tap('#adjust');assert.equal(await p.locator('#pin-list option').count(),2);
  await tap('#cancel');
  await tap('#progress');await tap('#scope');await ready('planning');
  assert.equal(await p.innerText('#done'),'0/8');
  await tap('#keep-after');await ready('leaders');
  await layout('detailed');assert.equal(await p.innerText('#done'),'1/8');
  await p.reload();await ready('leaders');
  await tap('#progress');await tap('#scope');await ready('leaders');
  assert.equal(await p.innerText('#done'),'2/35');
  await geometry(390,844);
  await layout('mobile');
  await p.selectOption('#screen','request');await ready('request');
  await tap('[data-mode="after"]');
  const send=after.locator('.sheet-send');
  const submit=await send.boundingBox(), dock=await p.locator('#decisions').boundingBox();
  assert.ok(submit.y>=0 && submit.y+submit.height < dock.y,'request must fit above review controls');
  assert.equal(await after.locator('[data-reason]').count(),0);
  await send.click();
  await send.waitFor({state:'detached'});
  assert.deepEqual(errors,[]);
  console.log(engine,'layout isolation, '+widths.length+' widths in each mode, mounted forms, multiple pins, gallery and reload passed');
}finally{await browser.close()}
