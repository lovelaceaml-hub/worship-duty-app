/* Run the self-contained comparison in a real browser. Each route loads
   once per engine. Resizing exercises the app's breakpoint transitions. */
import { chromium, webkit, firefox } from 'playwright';
import { writeFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { AXE } from '../browser/a11y-screens.mjs';

const [file, engine='chromium', folder='results'] = process.argv.slice(2);
mkdirSync(folder, {recursive:true});
const browser = await ({chromium, webkit, firefox})[engine].launch(
  engine === 'chromium' && process.env.WDS_CHROMIUM ? { executablePath:process.env.WDS_CHROMIUM } : {});
const page = await browser.newPage({viewport:{width:1440,height:1050}, timezoneId:'America/Los_Angeles',
  reducedMotion:'reduce', serviceWorkers:'block', hasTouch:engine!=='firefox'});
const errors = new Set(), results = [], issues = new Map();
page.on('pageerror', e => errors.add(e.message.slice(0,180)));
page.on('request', r => {if (/^https?:/.test(r.url())) errors.add('External request '+new URL(r.url()).hostname);});
const ready = async () => {
  await page.waitForFunction(()=>document.body.dataset.ready, undefined, {timeout:18000});
  await page.waitForTimeout(130);
};
const change = async (key,role,scenario) => {
  await page.evaluate(({key,role,scenario})=>{
    document.querySelector('#scenario').value=scenario;
    document.querySelector('#role').value=role;
    navigate(key);
  },{key,role,scenario});
  await ready();
};
async function measure(page, width, type, theme) {
  return page.evaluate(async ({width,type,theme}) => {
    const set = (id,value) => {document.getElementById(id).value=value;};
    set('size',width); set('type',type); set('theme',theme);
    display(); size();
    const next = () => new Promise(resolve=>requestAnimationFrame(resolve));
    await next(); await next();
    // At 900px the list and table swap on the next frame.
    if ([320,640,641,899,900,390].includes(width)) await new Promise(resolve=>setTimeout(resolve,110));
    return versions.map(frame=>{
      const d = frame.contentDocument, w=frame.contentWindow;
      const root = d.querySelector('dialog[open]') || d;
      const all = selector=>[...root.querySelectorAll(selector)].filter(el=>el.offsetWidth > 1 && el.offsetHeight > 1 && !el.closest('[inert],[hidden]') && el.checkVisibility({visibilityProperty:true,contentVisibilityAuto:true}));
      const rect = el=>el.getBoundingClientRect();
      const name = el=>el.dataset.act || el.dataset.change || el.classList[0] || el.tagName;
      const height = selector=>Math.round(all(selector)[0]?.getBoundingClientRect().height||0);
      const defects = new Set();
      if (d.documentElement.scrollWidth>w.innerWidth+1) {
        defects.add('page overflow');
        const outside = all('button,select,label,input,textarea,h1,h2,div,p').find(el=>rect(el).right>w.innerWidth+1);
        if (outside) defects.add('outside '+name(outside));
      }
      const clickable = all('button,summary,select,input,textarea,a[href]');
      const visible = clickable.filter(el =>{
        const r=rect(el);
        return r.bottom>0 && r.top<w.innerHeight && r.right>0 && r.left<w.innerWidth;
      });
      for (const el of clickable) {
        if (el.matches('button,summary') && el.scrollWidth>el.clientWidth+2 && el.textContent.trim() &&
            w.getComputedStyle(el).overflowX!=='auto') defects.add('width '+name(el));
        if (el.matches('button,summary') && el.scrollHeight>el.clientHeight+2 && el.textContent.trim() &&
          w.getComputedStyle(el).overflowY==='hidden') defects.add('height '+name(el));
      }
      for (const group of all('.action-pair,.reason-chips,.cover-buttons,.svc-actions,.plan-tools,.request-answer .button-row,.svc-chips,.pastel-swatches,.hist-presets')) {
        const items = [...group.children].filter(el=>el.offsetWidth && el.matches('button,summary,details') && el.checkVisibility({visibilityProperty:true}));
        if (items.length<2) continue;
        // Centered 44px tools next to a two-line label share the same
        // row even though their top edges differ. Test vertical overlap.
        const rows = [];
        for(const child of items) {
          const r=rect(child);
          const row=rows.find(item=>Math.min(item.bottom,r.bottom)>Math.max(item.top,r.top)+1);
          if (row) row.count++;
          else rows.push({top:r.top,bottom:r.bottom,count:1});
        }
        if (items.length>2 && rows.length>1 && rows.at(-1).count===1) defects.add('orphan '+name(group));
        if (group.matches('.action-pair,.reason-chips,.cover-buttons,.pastel-swatches,.request-answer .button-row,.svc-chips')) {
          const styles = new Set(items.map(el=>Math.round(rect(el).height)+'/'+w.getComputedStyle(el).borderRadius));
          if (styles.size>1) defects.add('mismatch '+name(group));
        }
        if (group.scrollWidth>group.clientWidth+2) defects.add('scroll '+name(group));
        for (const a of items) for (const b of items.slice(items.indexOf(a)+1)) {
          const p=rect(a),q=rect(b);
          if (Math.min(p.right,q.right)>Math.max(p.left,q.left)+1 && Math.min(p.bottom,q.bottom)>Math.max(p.top,q.top)+1) defects.add('overlap '+name(group));
        }
      }
      for (const strip of all('#song-root .stats-strip')) {
        const cells = [...strip.querySelectorAll('.stat')].map(rect);
        const rows = new Set(cells.map(cell => Math.round(cell.top)));
        if (rows.size > 1 && rows.size !== cells.length) defects.add('unbalanced history statistics');
        if (strip.scrollWidth > strip.clientWidth + 2) defects.add('scroll history statistics');
      }
      const plan=all('.plan-chips')[0];
      if (plan && plan.scrollWidth>plan.clientWidth+2) defects.add('scroll plan-chips');
      const titles=all('.header .brand-screen,#view .account-head .screen-title,#view .manage-title,#view .manage-bar-title').map(el=>el.innerText.trim()).filter(Boolean);
      if(new Set(titles).size<titles.length)defects.add('repeated title');
      const nav = all('nav.tabs')[0], limit=nav && rect(nav).top>w.innerHeight/2 ? rect(nav).top : w.innerHeight;
      const count=sel=>all(sel).filter(el=>rect(el).top>=0 && rect(el).bottom<=limit).length;
      const action=all('.request-answer .primary,.svc-main,.guide-next,.plan-tools .fill-button,.plan-chips .fill-button,button.primary[type="submit"]')[0];
      return {width:w.innerWidth, defects:[...defects], header:height('.header'), tools:height('.plan-filters'),
        request:height('.card.request'), reasons:height('.reason-chips'), service:height('.svc-card'), visibleControls:visible.length,
        duties:count('.duty-item,.plan-row'), requests:count('.card.request'), services:count('.svc-card'),
        scroll:action ? Math.max(0,Math.ceil(rect(action).bottom-limit)) : null};
    });
  },{width,type,theme});
}

async function capture(key,width,type,theme='light',scenario='normal') {
  const [before,after]=await measure(page,width,type,theme);
  results.push({key,width,type,theme,scenario,before,after});
  for(const defect of after.defects) {
    const id=key+' '+defect;
    if(!issues.has(id)) issues.set(id,new Set());
    issues.get(id).add(width+'@'+type);
  }
}
const failures=[];
const local=process.env.DESIGN_SMOKE;
try {
  await page.goto(pathToFileURL(file).href);
  await ready();
  const screens = await page.evaluate(()=>Object.keys(screens));
  const sizes=await page.evaluate(()=>widths);
  for (const key of screens) {
    if (key!=='requests') await change(key,'B. Adam','normal');
    if(await page.locator('body').getAttribute('data-ready')!==key){
      failures.push(key); console.log('ROUTE',key,await page.locator('#status').innerText()); continue;
    }
    for(const width of local?[320,390,1280]:sizes) await capture(key,width,16);
    if(!local) {
      for(const width of [320,390,768,1280]) await capture(key,width,32,'dark');
      await capture(key,390,16);
      if (engine==='chromium') {
        for(const theme of ['light','dark']){
          await capture(key,390,16,theme);
          // Wait for theme colors to finish interpolating before computing contrast.
          await page.waitForTimeout(350);
          const frame=await (await page.locator('#new iframe').elementHandle()).contentFrame();
          if (!await frame.evaluate(()=>!!window.axe)) await frame.addScriptTag({path:AXE});
          // The comparison is self-contained and cannot fetch page assets.
          // Reduced motion is on. Avoid waiting on long-running UI timers.
          const found=await frame.evaluate(async()=>{
            const result=await window.axe.run(document,{preload:false,resultTypes:['violations']});
            return result.violations.filter(x=>['critical','serious'].includes(x.impact)).map(x=>[x.id,x.nodes.slice(0,3).map(n=>[n.target,n.failureSummary])]);
          });
          if(found.length) {console.log('AXE',key,theme,JSON.stringify(found).slice(0,500)); failures.push(key+' '+theme+' axe');}
        }
      }
      if(key==='home'){
        await measure(page,320,16,'light');
        await page.screenshot({path:folder+'/home.png'});
      }
      if(['services','requests','request','listings','history','profile','feedback','settings','little'].includes(key)) await page.screenshot({path:folder+'/'+key+'.png'});
    }
    console.log('SCREEN',key,[...issues.keys()].filter(id=>id.startsWith(key+' ')).join(', '));
  }
  if(!local) {
    for(const [key,role,scenario] of [['my','S. Leah','empty'],['requests','S. Grace','long'],['feedback','B. Adam','busy'],['songs','M. Ruth','long'],['feedback','B. Adam','error']]){
      await change(key,role,scenario);
      if(await page.locator('body').getAttribute('data-ready')!==key) failures.push(key+' '+role);
      for (const width of [320,390,641,900,1280]) await capture(key,width,16,'light',scenario);
    }
    await change('requests','B. Adam','normal');
    const [left,right]=page.frames().slice(1);
    await right.locator('[data-change="request-choice"]').selectOption('__open');
    assert.equal(await left.locator('[data-change="request-choice"]').inputValue(),'__open');
    await page.locator('[data-mode="before"]').click();
    await page.locator('[data-mode="after"]').click();
    assert.equal(await right.locator('[data-change="request-choice"]').inputValue(),'__open');
    await right.locator('.request-answer button[type="submit"]').click();
    // Firefox suspends animation frames in display:none iframes. Reveal
    // both after saving in single-pane mode, then check the two outcomes.
    await page.locator('[data-mode="both"]').click();
    await right.waitForFunction(()=>!document.querySelector('.card.request'));
    await left.waitForFunction(()=>!document.querySelector('.card.request'),undefined,{timeout:5000,polling:100}).catch(async error=>{
      console.log('Mirrored submission',await left.evaluate(()=>[document.querySelector('.request-answer select')?.value,window.__fakeCalls?.map(item=>item.name),document.querySelector('.request-answer button[type=submit]')?.disabled]));
      throw error;
    });
  }
} finally {
  const findings=Object.fromEntries([...issues].map(([key,seen])=>[key,[...seen]]));
  console.log('Samples',results.length,'errors',[...errors],'failures',failures);
  for (const [key,seen] of Object.entries(findings)) console.log('FINDING',key,seen.slice(0,4).join(' '));
  writeFileSync(folder+'/measurements.json',JSON.stringify({engine,results,findings,errors:[...errors],failures},null,2));
  await browser.close();
}
assert.deepEqual([...errors,...failures],[]);
assert.equal(issues.size,0,'Address the geometry findings above');
