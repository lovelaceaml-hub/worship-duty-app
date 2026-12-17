let pins=[],pinIndex=-1,showOriginal=false;
const pinFields=['wording','item-size','weight','alignment','padding','rounding','arrange','pin-note'];
const undoEdits=new WeakMap();
function parseItems(row) {
  if(!row?.items)return [];
  try {
    const records=JSON.parse(row.items);
    if(!Array.isArray(records)) return [];
    return records.slice(0,12).filter(o=>o && typeof o.name==='string' &&
      typeof o.x==='number' && typeof o.y==='number' && o.x>=0 && o.x<=1 && o.y>=0 && o.y<=1);
  }catch{return []}
}
const hasPinChange=p=>pinFields.some(key=>typeof p[key]==='string' && p[key].trim());
function itemSummary(p,i) {
  return ['Item '+(i+1)+' · '+p.name, ...pinFields.filter(k=>p[k]).map(k=>
    ({'pin-note':'Note','item-size':'Size',wording:'Wording',alignment:'Align',weight:'Weight',rounding:'Shape',padding:'Padding',arrange:'Actions'})[k]+' · '+p[k])].join(' / ');
}
function warnPins(text) {
  $('#pin-warning').textContent=text;$('#pin-warning').hidden=!text;
}
function original(on) {
  showOriginal=on;
  $('#original').setAttribute('aria-pressed',String(on));
  $('#original').textContent=on?'Show edits':'See original';
}
$('#original').onclick=()=>{original(!showOriginal);aim(false);previewEdits()};
function focusPin(index) {
  pinIndex=index;
  const item=pins[index];
  $('#pin-panel').hidden=!item;
  $('#pin-list').replaceChildren(...pins.map((p,i)=>new Option((i+1)+'. '+p.name,i)));
  $('#pin-list').value=String(index);
  $('#wording-row').hidden=!item?.text;
  $('#group-row').hidden=!item?.group;
  $('#pin-controls').hidden=!item?.path;
  for(const k of pinFields) $('#'+k).value=item?.[k]||'';
  markPoint(item?.name||'');
  warnPins('');
  aim(false);
}
$('#pin-list').onchange=()=>{
  focusPin(Number($('#pin-list').value));original(false);previewEdits();
};
for(const key of pinFields) {
  const field=$('#'+key);
  field.addEventListener(field.tagName==='SELECT'?'change':'input',()=>{
    if(!pins[pinIndex])return;
    pins[pinIndex][key]=field.value;
    original(false);aim(false);previewEdits();
  });
}
function elementPath(el) {
  const path=[];
  for(let n=el;n?.parentElement;n=n.parentElement) path.unshift([...n.parentElement.children].indexOf(n));
  return path;
}
function atPath(doc,path) {
  if(!Array.isArray(path)||path.length>32||!path.every(n=>Number.isInteger(n)&&n>=0)) return null;
  return path.reduce((n,i)=>n?.children?.[i],doc.documentElement);
}
const actionGroup=el=>el?.closest('.action-pair,.button-row,.cover-buttons,.reason-chips,.svc-actions,.plan-tools,.hist-presets,.pastel-swatches');
const wordNode=el=>el && !el.matches('input,textarea,select,option') &&
  [...el.childNodes].find(n=>n.nodeType===3&&n.textContent.trim());
const shortText=t=>String(t||'').trim().replace(/\s+/g,' ').slice(0,72);
function observePins(token) {
  // Some controls are rendered again after toggling a menu or picker.
  for(const frame of versions) {
    let queued=false;
    const observer=new MutationObserver(changes=>{
      if(token!==generation) {observer.disconnect();return;}
      if (queued || !(editing?pins.length:decisions.get(current())?.items)) return;
      if(!changes.some(c=>[...c.addedNodes,...c.removedNodes].some(n=>n.nodeType===1)))return;
      queued=true;
      requestAnimationFrame(()=>{queued=false;if(token===generation && !inGallery()) previewEdits();});
    });
    observer.observe(frame.contentDocument.body,{childList:true,subtree:true});
    frame.contentWindow.addEventListener('pagehide',()=>observer.disconnect(),{once:true});
  }
}
function identity(el) {
  // The state-dependent aria-label can change after a fictional form resets.
  return shortText(wordNode(el)?.textContent||el.getAttribute('aria-label')||el.title||
    (el.matches('input,select,textarea')?el.name:el.textContent)||el.dataset.act||el.localName);
}
function restorePins(doc) {
  const restore=undoEdits.get(doc)||[];
  for(const reset of restore.reverse())reset();
  undoEdits.delete(doc);
}
function changeProperty(el,prop,value,undo) {
  if(!value)return;
  const prev=el.style.getPropertyValue(prop),priority=el.style.getPropertyPriority(prop);
  el.style.setProperty(prop,value,'important');
  const applied=el.style.getPropertyValue(prop);
  undo.push(()=>{if(el.style.getPropertyValue(prop)===applied) el.style.setProperty(prop,prev,priority);});
}
function applyPins(doc,rows,chosen) {
  if(!doc?.body)return;
  restorePins(doc);
  const undo=[];undoEdits.set(doc,undo);
  let missing=0;
  rows.forEach((p,i)=>{
    let el=atPath(doc,p.path);
    if(!el || el.localName!==p.tag || identity(el)!==p.label) {
      // Never guess from coordinates after the sample was redrawn.
      const matches=[...doc.querySelectorAll('button,summary,a,h1,h2,h3,h4,select,label,p')].filter(
        item=>item.localName===p.tag && identity(item)===p.label && item.getClientRects().length);
      if(matches.length!==1){missing++;return;}
      el=matches[0];
    }
    const set=(property,value)=>changeProperty(el,property,value,undo);
    if(editing&&i===pinIndex){
      set('outline','3px solid #8854d6'); set('outline-offset','1px');
    }
    const text=wordNode(el);
    if(text && p.text===shortText(text.textContent) && typeof p.wording==='string' && p.wording.trim()) {
      const old=text.textContent, value=p.wording.trim().slice(0,90);
      text.textContent=value;
      undo.push(()=>{if(text.textContent===value)text.textContent=old;});
    }
    const computed=doc.defaultView.getComputedStyle(el);
    if(['smaller','larger'].includes(p['item-size']))
      set('font-size',(parseFloat(computed.fontSize)*(p['item-size']==='larger'?1.16:.9))+'px');
    if(['normal','bold'].includes(p.weight))set('font-weight',p.weight==='normal'?'400':'700');
    if(['left','center','right'].includes(p.alignment)){
      set('text-align',p.alignment);
      if(computed.display.includes('flex'))set('justify-content',{left:'flex-start',center:'center',right:'flex-end'}[p.alignment]);
    }
    if(['tight','loose'].includes(p.padding))set('padding',p.padding==='tight'?'4px 8px':'12px 16px');
    if(['pill','soft','square'].includes(p.rounding))set('border-radius',{pill:'999px',soft:'12px',square:'4px'}[p.rounding]);
    const group=actionGroup(el);
    if(group && p.group && ['stack','pair','even'].includes(p.arrange)){
      const n=p.arrange==='stack'?1:p.arrange==='pair'?2:Math.max(1,group.children.length);
      changeProperty(group,'display','grid',undo);
      changeProperty(group,'grid-template-columns','repeat('+n+',minmax(0,1fr))',undo);
      changeProperty(group,'align-items','stretch',undo);
    }
  });
  if(editing&&chosen)warnPins(missing?'One or more details are outside this view. Your notes are kept.':'');
}
function placePin(event) {
  const stage=stages[basisIndex()],rect=stage.getBoundingClientRect();
  const x=Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width));
  const y=Math.max(0,Math.min(1,(event.clientY-rect.top)/rect.height));
  const where=Math.round(x*100)+'% across, '+Math.round(y*100)+'% down';
  const item={x,y,name:'Page area ('+where+')'};
  if(inGallery()){
    item.variant=archiveDevices();item.name=item.variant.replace('-', ' ')+' ('+where+')';
  } else {
    const f=versions[basisIndex()],d=f.contentDocument;
    const node=d.elementFromPoint(x*f.clientWidth,y*f.clientHeight);
    const el=node?.closest('button,select,input,textarea,a,summary,[aria-label],label,h1,h2,h3,h4,p,li,th,td,strong,small,.card')||node;
    if(el&&!el.matches('html,body,form,script,style,svg,path')){
      restorePins(d);
      const text=wordNode(el);
      Object.assign(item,{path:elementPath(el),tag:el.localName,label:identity(el),
        group:!!actionGroup(el),text:text?shortText(text.textContent):''});
      item.name=item.label+' ('+where+')';
    }
  }
  const existing=pins.findIndex(p=>item.path && p.path && p.label===item.label && String(p.path)===String(item.path));
  if(existing<0) pins.push(item);
  focusPin(existing<0?pins.length-1:existing);
  previewEdits();
  $('#pin-panel').scrollIntoView({block:'nearest'});
}
function drawCapturePins(row) {
  stages.forEach((stage,i)=>{
    stage.querySelectorAll('.numbered-pin').forEach(el=>el.remove());
    if((i?'after':'before')!==adjustmentSide(row))return;
    parseItems(row).forEach((p,n)=>{
      if(p.variant!==archiveDevices())return;
      const pin=document.createElement('span');
      pin.className='numbered-pin';pin.textContent=n+1;
      pin.style.left=(p.x*100)+'%';pin.style.top=(p.y*100)+'%';
      stage.append(pin);
    });
  });
}
