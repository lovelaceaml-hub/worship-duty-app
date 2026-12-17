// Reviewer layout and sample viewport are independent. Switching layout leaves the
// mounted samples, scroll positions, unsubmitted changes and sync listener intact.
const inGallery=()=>document.body.classList.contains('gallery');
const detailed=()=>document.body.dataset.layout==='detailed';
const layoutQuery=new URLSearchParams(location.search);
const hasLayout=value=>value==='detailed'||value==='mobile';
const archiveDevices=()=>$('#theme').value+'-'+$('#capture-size').value;
const stages=versions.map(f=>f.parentElement);

function layoutView(value,save=true) {
  const wasOpen=document.body.classList.contains('settings-open');
  document.body.dataset.layout=value;
  for(const b of document.querySelectorAll('#layout button'))
    b.setAttribute('aria-pressed',String(b.dataset.layout===value));
  $('#extras').hidden=detailed();
  document.body.classList.toggle('settings-open',!detailed() && wasOpen);
  $('#extras').setAttribute('aria-expanded',String(!detailed() && wasOpen));
  closeIndex();
  if(save) {
    write('layout',value);
    if(location.protocol.startsWith('http') && !location.search.includes('oobCode')) {
      const url=new URL(location.href);
      url.searchParams.set('layout',value);
      history.replaceState(null,'',url);
    }
    size();
  }
}
function closeIndex() {
  document.body.classList.remove('index-open');
  $('#pages').setAttribute('aria-expanded','false');
  $('#search-pages').value='';
  filterIndex();
}
function filterIndex() {
  const query=$('#search-pages').value.trim().toLowerCase();
  const sections=new Set();
  for(const b of document.querySelectorAll('aside button[data-screen]')) {
    const match=!b.hidden && (b.dataset.section+' '+b.textContent).toLowerCase().includes(query);
    b.classList.toggle('filtered',!match);
    if(match) sections.add(b.dataset.section);
  }
  for(const heading of document.querySelectorAll('aside h2')) heading.hidden=!sections.has(heading.dataset.group);
  $('#no-results').hidden=!!sections.size;
}
function chooseCollection(gallery) {
  document.body.classList.toggle('gallery',gallery);
  $('#interactive').setAttribute('aria-pressed',String(!gallery));
  $('#gallery').setAttribute('aria-pressed',String(gallery));
  $('#archive-info').hidden=!gallery;
  for (const g of $('#screen').querySelectorAll('optgroup')) g.hidden=(g.label==='Original gallery')!==gallery;
  for (const f of versions) f.hidden=gallery;
  if(location.protocol.startsWith('http') && !location.search.includes('oobCode')) {
    const url=new URL(location.href);
    url.searchParams.delete('page');
    if(gallery) url.searchParams.set('source','gallery');
    else url.searchParams.delete('source');
    history.replaceState(null,'',url);
  }
}
function changeCollection(gallery) {
  if(inGallery()===gallery) return;
  const last=read(gallery?'last-gallery':'last-live');
  if(last && keys.includes(last.key) && archiveMap.has(last.key)===gallery) return visit(last.key,last);
  const candidate=gallery ? archivePages.find(p=>p.live===current()) : null;
  const live=archiveMap.get(current())?.live;
  visit(gallery?'shot-'+(candidate||archivePages[0]).id:live||'requests');
}
function setupWorkspace() {
  $('#collections').hidden=!archivePages.length;
  for(const b of document.querySelectorAll('#layout button')) b.onclick=()=>layoutView(b.dataset.layout);
  const preset=layoutQuery.get('layout');
  const saved=read('layout');
  layoutView(hasLayout(preset)?preset:hasLayout(saved)?saved:(innerWidth>1140?'detailed':'mobile'),false);
  if(hasLayout(preset)) write('layout',preset);
  $('#pages').onclick=()=>{
    if (document.body.classList.contains('index-open')) return closeIndex();
    document.body.classList.add('index-open');
    $('#pages').setAttribute('aria-expanded','true');
    $('#search-pages').focus();
  };
  $('#search-pages').oninput=filterIndex;
  $('#search-pages').onkeydown=e=>{
    if(e.key==='Escape'){closeIndex();$('#pages').focus();}
    if(e.key==='Enter') $('aside button:not(.filtered):not([hidden])')?.click();
  };
  $('#interactive').onclick=()=>changeCollection(false);
  $('#gallery').onclick=()=>changeCollection(true);
  $('#related').onclick=()=>{
    const key=archiveMap.get(current())?.live;
    if(key)visit(key,read('last-live')?.key===key ? read('last-live') : undefined);
  };
  $('#capture-size').onchange=()=>navigate(current());
  for(const [i,stage] of stages.entries()) {
    const button=document.createElement('button');
    button.className='capture';
    button.setAttribute('aria-label','Enlarge '+(i?'After':'Before')+' capture');
    button.append(document.createElement('img'));
    button.onclick=()=>zoom(button.firstElementChild);
    stage.prepend(button);
  }
  $('#zoom-close').onclick=()=>$('#zoom').close();
  $('#zoom-fit').onclick=()=>{
    const natural=$('#zoom-view').classList.toggle('natural');
    $('#zoom-fit').textContent=natural?'Fit width':'Actual size';
    $('#zoom-view').scrollTo(0,0);
  };
  const last=read('last');
  if(archivePages.length && layoutQuery.get('source')==='gallery') return read('last-gallery')||{key:'shot-'+archivePages[0].id};
  const page=layoutQuery.get('page');
  if(page && !archiveMap.has(page) && keys.includes(page) && (!focusRound||revisionPages.includes(page))) return {key:page};
  if(focusRound) return read('last-revision')||{key:revisionPages[0]};
  if(layoutQuery.get('source')==='live') return read('last-live')||{key:'requests'};
  return last;
}
function zoom(img) {
  $('#zoom-name').textContent=img.alt;
  $('#zoom-view').classList.remove('natural');
  $('#zoom-fit').textContent='Actual size';
  $('#zoom-view img').src=img.src;
  $('#zoom-view img').alt=img.alt;
  $('#zoom').showModal();
  $('#zoom-view').scrollTo(0,0);
}
function sizeCaptures() {
  const actual=editing?basis:mode;
  const imgs=archiveMap.get(current())?.variants[archiveDevices()];
  if(!imgs) return;
  const lane=$('.lane');
  const space=actual==='both'?(lane.clientWidth-parseFloat(getComputedStyle(lane).gap))/2:lane.clientWidth;
  for(const b of document.querySelectorAll('[data-mode]'))b.setAttribute('aria-pressed',String(actual===b.dataset.mode));
  for(const [i,stage] of stages.entries()) {
    const {width,height}=imgs[i], side=i?'after':'before';
    const panel=stage.closest('.stack');
    panel.hidden=actual!=='both' && actual!==side;
    stage.style.width=Math.min(space,width)+'px';
    stage.style.height='auto';
    panel.querySelector('.caption span').textContent=width+' × '+height;
  }
}
async function showCaptures(key,token) {
  const page=archiveMap.get(key);
  const target=page.live;
  $('#related').hidden=!target;
  if(target) $('#related').textContent='Try live · '+title(target);
  document.body.classList.toggle('dark',$('#theme').value==='dark');
  document.body.dataset.ready='';
  for(const stage of stages) stage.querySelector('.capture').disabled=true;
  $('#status').textContent='Opening full-page captures…';
  sizeCaptures();
  try {
    // Load a fresh pair together. A pending decode on a reused <img> can
    // reject during a device or theme switch, particularly in Firefox.
    const pair=await Promise.all(page.variants[archiveDevices()].map(({src,width,height},i)=>new Promise((resolve,reject)=>{
      const img=new Image(width,height);
      img.alt=(i?'After':'Before')+' · '+page.label;
      img.onload=()=>img.naturalWidth===width&&img.naturalHeight===height
        ? resolve(img) : reject(Error('Invalid capture dimensions'));
      img.onerror=()=>reject(Error('Capture unavailable'));
      img.src=src;
    })));
    if(token!==generation) return;
    pair.forEach((img,i)=>stages[i].querySelector('.capture').replaceChildren(img));
    for(const stage of stages) stage.querySelector('.capture').disabled=false;
    $('#status').textContent='December 15 gallery · 1fb3b5c to 74e61d2 · Fictional records';
    document.body.dataset.ready=key;
    updateReview(true);
    previewEdits();
    rememberPage();
  } catch {
    if(token!==generation)return;
    document.body.dataset.ready='error';
    $('#status').textContent='Capture unavailable. Choose another page or retry.';
    updateReview(false);
  }
}
