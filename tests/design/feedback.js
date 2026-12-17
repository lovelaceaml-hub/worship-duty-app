// Only the outer viewer stores decisions. Each sample still has its own fake storage.
const revision = '__REVISION__';
const prefix = 'worship.layout.' + revision + '.';
const keys = Object.keys(screens);
const current = () => $('#screen').value;
const title = key => screens[key][0];
const decisions = new Map();
// Old approvals always meant the proposed version. Preserve their wire value until edited.
const labels = {before:'Keep Before',after:'Keep After',change:'Adjust',pending:'To review'};
const versionName=side=>side==='before'?'Before':'After';
let basis='after';
const basisIndex=()=>basis==='before'?0:1;
const adjustmentSide=row=>row?.basis==='before'?'before':'after';
const fields = ['size','theme','type','role','scenario'];
const options = ['spacing','font','corners'];
const context = () => ({
  ...Object.fromEntries(fields.map(id=>[id,$('#'+id).value])),
  ...(inGallery()?{size:$('#capture-size').value==='desktop'?'1280':'390',type:'16',role:'B. Adam',scenario:'normal'}:{})
});
const hasOption = (id, value) => [...$('#'+id).options].some(o => o.value === value);
// A short follow-up queue shares the exact same records as the full list.
const revisionPages=['planning','leaders','request','week','history','settings','month','songs'];
let focusRound=layoutQuery.get('review')==='compact';
const reviewKeys=()=>focusRound && !inGallery() ? revisionPages : keys.filter(k=>archiveMap.has(k)===inGallery());
const active = () => {
  const visible=[...$('#screen').options].filter(o=>!o.hidden).map(o=>o.value);
  return reviewKeys().filter(k=>visible.includes(k));
};
const pending = key => !decisions.has(key);
const state = key => {
  const kind=decisions.get(key)?.kind;
  return kind==='approved'?'after':kind||'pending';
};
let cloud, editing = false, undo = null, pointing = '', selectedElement;

function storageWarning() {
  for (const warning of document.querySelectorAll('.storage-warning')) warning.hidden = false;
  $('#local-only').hidden = true;
}
function read(id) {
  try { return JSON.parse(localStorage.getItem(prefix+id)); }
  catch { storageWarning(); return null; }
}
function write(id, value) {
  try {
    if (value) localStorage.setItem(prefix+id, JSON.stringify(value));
    else localStorage.removeItem(prefix+id);
  } catch { storageWarning(); }
}
function loadDecision(key) {
  const row = read(key);
  if (!row || !['before','after','approved','change'].includes(row.kind)) return decisions.delete(key);
  decisions.set(key, row);
}
function restoreContext(saved) {
  if(archiveMap.has(saved.key)) {
    $('#capture-size').value=Number(saved.size)>=768?'desktop':'phone';
    if(hasOption('theme',saved.theme)) $('#theme').value=saved.theme;
    return;
  }
  for (const id of fields) if (hasOption(id,saved?.[id])) $('#'+id).value=saved[id];
  display();
}
function rememberPage() {
  if (focusRound && !inGallery()) return write('last-revision',{key:current(),...context()});
  write('last',{key:current(),...context()});
  write(inGallery()?'last-gallery':'last-live',{key:current(),...context()});
}
function reviewContext(row) {
  const label = id => [...$('#'+id).options].find(o=>o.value===row[id])?.textContent;
  return fields.map(label).filter(Boolean).join(' · ');
}
function details(row) {
  if (row?.kind !== 'change') return '';
  const names={spacing:'Spacing',font:'Text',corners:'Buttons'};
  const changes = options.filter(id=>row[id] && hasOption(id,row[id])).map(id=>
    names[id] + ' · ' + [...$('#'+id).options].find(o=>o.value===row[id]).textContent);
  return ['Adjust '+versionName(row.basis), changes.join(', '), !row.items && row.point && 'Item: ' + row.point,
    ...parseItems(row).map(itemSummary),row.comment].filter(Boolean).join('\n');
}

function updateReview(ready = document.body.dataset.ready === current()) {
  const key=current(), scope=reviewKeys(), done=scope.filter(k=>!pending(k)).length;
  $('#done').textContent = done + '/' + scope.length;
  $('#meter').style.setProperty('--fraction', (done/scope.length*100)+'%');
  $('#progress').title = 'Review ' + done + ' of ' + scope.length + ' pages and copy feedback';
  for (const el of document.querySelectorAll('[data-screen],#screen option')) {
    const id = el.dataset.screen || el.value;
    const mark = {before:'Before',after:'After',change:'✎'}[state(id)];
    if (el.dataset.screen) {
      if (mark) el.dataset.state = mark;
      else delete el.dataset.state;
      el.setAttribute('aria-label', title(id)+' · '+labels[state(id)]);
    } else {
      const label = title(id) + (mark ? ' · '+mark : '');
      if (el.textContent !== label) el.textContent = label;
    }
  }
  if(archivePages.length) {
    for(const [id,gallery] of [['interactive',false],['gallery',true]]) {
      const collection=keys.filter(k=>archiveMap.has(k)===gallery);
      $('#'+id).title=collection.filter(k=>!pending(k)).length+' of '+collection.length+' reviewed';
    }
  }
  $('#page-label').textContent = title(key) + (pending(key) ? '' : ' · '+labels[state(key)]);
  $('#page-label').hidden = !!undo;
  $('#reopen').hidden = pending(key) || !!undo;
  $('#receipt').textContent = undo?.message || '';
  $('#undo').hidden = !undo;
  $('#undo').setAttribute('aria-label',undo ? 'Undo review of '+title(undo.key) : 'Undo');
  for(const b of document.querySelectorAll('[data-keep]')) {
    const side=b.dataset.keep;
    const hidden=mode!=='both' && mode!==side;
    b.textContent=hidden ? 'View '+versionName(side) : labels[side];
    b.setAttribute('aria-pressed',String(state(key)===side));
    b.disabled=!ready;
  }
  $('#adjust span').textContent = state(key)==='change' ? 'Edit' : 'Adjust';
  $('#adjust').setAttribute('aria-pressed',String(state(key)==='change'));
  $('#adjust').disabled=!ready;
  $('#prev').disabled = active()[0]===key;
  $('#next').disabled = active().at(-1)===key;
  const adjusted=editing ? basis : state(key)==='change' ? adjustmentSide(decisions.get(key)) : null;
  for(const [id,side] of [['old','before'],['new','after']]) {
    $('#'+id+' .caption b').textContent=versionName(side)+(adjusted===side?' · Adjusted':'');
  }
}

function visit(key, saved, keepReceipt=false) {
  if (!keepReceipt) undo=null;
  if (!key) {updateReview();return openReview();}
  if ($('#review').open) $('#review').close();
  if (saved) restoreContext({...saved,key});
  if (!archiveMap.has(key) && !active().includes(key) && !saved) {
    $('#role').value='B. Adam';
    $('#scenario').value='normal';
  }
  if (keepReceipt) mode='both';
  if(document.body.classList.contains('settings-open') && !detailed()) $('#extras').click();
  closeIndex();
  window.scrollTo(0,0);
  navigate(key);
  const item = $('aside [aria-current="true"]');
  if (item?.offsetWidth) item.scrollIntoView({block:'nearest'});
}
function nextPending(keepReceipt=false) {
  const list=active(), index=list.indexOf(current());
  visit([...list.slice(index+1), ...list.slice(0,index)].find(pending), null, keepReceipt);
}
function record(key,row) {
  if (row) decisions.set(key,row);
  else decisions.delete(key);
  write(key,row);
  cloud?.changed(key,row);
  updateReview();
  previewEdits();
}
function decide(kind, extra={}) {
  const key=current();
  const message = (kind==='change' ? 'Adjust '+versionName(extra.basis) :
    kind ? 'Kept '+versionName(kind) : 'Reopened') + ' · ' + title(key);
  undo={key, previous:decisions.get(key), settings:context(), message};
  record(key,kind && {kind,...context(),...extra});
  if(kind) nextPending(true);
}
$('#prev').onclick=()=>visit(active()[active().indexOf(current())-1]);
$('#next').onclick=()=>visit(active()[active().indexOf(current())+1]);
for (const b of document.querySelectorAll('[data-keep]')) b.onclick=()=>{
  const side=b.dataset.keep;
  if(mode!=='both' && mode!==side) return $('[data-mode="'+side+'"]').click();
  if(state(current())===side) return nextPending();
  if(state(current())==='change' && !confirm('Replace your adjustment note and keep the original '+versionName(side)+' layout?')) return;
  decide(side);
};
$('#reopen').onclick=()=>decide(null);
$('#undo').onclick=()=>{
  const {key,previous,settings}=undo;
  undo=null;
  record(key,previous);
  visit(key,settings);
};

// Preview edits only on their chosen starting version. Never inject user text into CSS.
function draft() {
  return {basis,spacing:$('#spacing').value, font:$('#font').value, corners:$('#corners').value,
    comment:$('#comment').value.trim(), point:pointing,
    ...(pins.length ? {items:JSON.stringify(pins)} : {})};
}
function previewEdits() {
  const change = editing ? (showOriginal ? null : draft()) : decisions.get(current());
  if (inGallery()) {
    drawCapturePins(change);
    $('#save').disabled=!canSave()||!$('#aim').hidden;
    return;
  }
  for(const [i,frame] of versions.entries()) {
    const side=i ? 'after' : 'before';
    const chosen=side===adjustmentSide(change);
    stylePane(frame.contentDocument,chosen ? change||{} : {});
    applyPins(frame.contentDocument,chosen ? parseItems(change) : [],chosen);

  }
  $('#save').disabled = !canSave()||!$('#aim').hidden;
}
function stylePane(d,row) {
  if (!d?.getElementById('sample-theme')) return;
  let css=d.getElementById('review-edits');
  if (!css) {css=d.createElement('style'); css.id='review-edits'; d.head.append(css);}
  const fontScale = row.font==='large' ? 1.125 : row.font==='small' ? .9375 : 1;
  d.documentElement.style.fontSize = Number($('#type').value)*fontScale+'px';
  const tight = row.spacing==='tight';
  const radius = row.corners==='square' ? 4 : 12;
  css.textContent = [
    row.spacing && `:root { --gutter:${tight?12:24}px; --s-2:${tight?4:12}px; --s-3:${tight?8:16}px; --s-4:${tight?12:20}px }
      :is(.card,.svc-card,.duty-item,.panel,dialog:not(:fullscreen)) { padding:${tight?10:22}px!important }
      :is(.request-answer,.button-row,.action-pair,.reason-chips,.plan-tools,.svc-actions,.inline-form) { gap:${tight?4:14}px!important }`,
    row.corners && `:is(button.primary,button.ghost,.duty-pill,.button-row button,.reason-chips button,.svc-main,button[type="submit"]) {border-radius:${radius}px!important}`,
    '[data-review-item] {outline:3px solid #9962de!important;outline-offset:2px}'
  ].filter(Boolean).join('\n');
}
function markPoint(label='', el) {
  selectedElement?.removeAttribute('data-review-item');
  selectedElement=el;
  el?.setAttribute('data-review-item','');
  pointing=label;
  $('#point').textContent=label;
  $('#unpin').hidden=!label;
  $('#pick').textContent=label?'Pin another':'Point to an item';
}
function canSave() {
  return $('#comment').value.trim() || pins.some(hasPinChange) || options.some(id=>$('#'+id).value);
}
function aim(on) {
  $('#aim').hidden=!on;
  $('#pick').setAttribute('aria-pressed', on);
  $('#pick').textContent=on?'Cancel selection':pointing?'Pin another':'Point to an item';
  $('#point').textContent=on?'Tap the item in '+versionName(basis)+'.':pointing;
  $('#unpin').hidden=on || !pointing;
  $('#save').disabled=on || !canSave();
  $('#comment').placeholder = pointing ? 'Overall page note' : 'What would you change?';
}
$('#pick').onclick=()=>{
  original(false);
  if(pins.length>=12) {warnPins('You can pin up to 12 items. Select a pin to edit or remove it.');return;}
  aim($('#aim').hidden);
  if (!$('#aim').hidden) $('#aim').scrollIntoView({block:'nearest'});
};
$('#aim').onclick=placePin;
$('#unpin').onclick=()=>{
  if(pinIndex>=0) pins.splice(pinIndex,1);
  focusPin(Math.min(pinIndex,pins.length-1));
  previewEdits();
};
function setEdits(row={}) {
  for (const id of options) $('#'+id).value=hasOption(id,row[id]) ? row[id] : '';
  $('#comment').value=row.comment || '';
  pins=parseItems(row);
  original(false);
  focusPin(pins.length-1);
  if(!pins.length && row.point) markPoint(row.point);
  aim(false);
  previewEdits();
}
function selectBasis(side) {
  if (basis!==side) {
    if (pins.some(hasPinChange) && !confirm('Switch versions and clear the pinned changes? Your page note and general settings will stay.')) return;
    pins=[]; focusPin(-1);
  }
  original(false);
  basis=side;
  versions[basisIndex()].parentElement.append($('#aim'));
  for(const b of document.querySelectorAll('[data-basis]'))
    b.setAttribute('aria-pressed',String(b.dataset.basis===side));
  aim(false);
  size();
  updateReview();
  previewEdits();
}
for (const b of document.querySelectorAll('[data-basis]')) b.onclick=()=>selectBasis(b.dataset.basis);
function editMode(on) {
  editing=on;
  cloud?.editing(on);
  document.body.classList.toggle('editing',on);
  $('#editor').hidden=!on;
  $('#edit-title').textContent='Adjust · '+title(current());
  $('#editor-context').textContent=inGallery()?'Gallery annotations':'Page settings';
  if (on) {
    const saved=decisions.get(current());
    const side=state(current())==='change' ? adjustmentSide(saved)
      : mode==='both' ? (state(current())==='before'?'before':'after') : mode;
    selectBasis(side);
    setEdits(saved);
  }
  else {pins=[];focusPin(-1);original(false);aim(false);previewEdits();}
  size();
  updateReview();
  window.scrollTo(0,0);
  (on ? $('#edit-title') : $('#adjust')).focus({preventScroll:true});
}
$('#adjust').onclick=()=>editMode(true);
$('#cancel').onclick=()=>editMode(false);
$('#defaults').onclick=()=>setEdits();
for(const id of options) $('#'+id).onchange=()=>{original(false);aim(false);previewEdits();};
$('#comment').oninput=()=>aim(false);
$('#save').onclick=()=>{
  const changes=draft();
  editMode(false);
  decide('change',changes);
};
document.addEventListener('keydown',e=>{
  if(e.key==='Escape' && editing) {
    if (!$('#aim').hidden) aim(false);
    else editMode(false);
  }
});

function node(tag, text, kind) {
  const el=document.createElement(tag);
  el.textContent=text;
  if (kind) el.dataset.kind=kind;
  return el;
}
function renderList() {
  const list=$('#checklist'), filter=$('#filter').value;
  $('#review-title').textContent=inGallery()?'Gallery review':focusRound?'Compact revisions':'Live review';
  $('#scope-switch').hidden=inGallery();
  $('#scope').textContent=focusRound?'All live pages':'Review revisions';
  $('#totals').replaceChildren(...['before','after','change','pending'].map(kind=>
    node('span',reviewKeys().filter(k=>state(k)===kind).length+' '+({before:'before',after:'after',change:'to revise',pending:'to review'})[kind],kind)));
  list.replaceChildren();
  for (const [name,entries] of Object.entries(groups)) {
    const matching=Object.keys(entries).filter(k=>reviewKeys().includes(k) && (filter==='all'||state(k)===filter));
    if (!matching.length) continue;
    list.append(node('h3',name));
    for (const key of matching) {
      const row=decisions.get(key), kind=state(key);
      const button=node('button',title(key));
      const flag=node('span',labels[kind],kind);
      flag.className='flag';
      button.append(flag);
      if (row?.kind==='change') button.append(node('small',details(row)));
      button.onclick=()=>visit(key,row);
      list.append(button);
    }
  }
  if(!list.children.length) list.append(node('p','No pages in this group.'));
  list.scrollTop=0;
  $('#continue').hidden=reviewKeys().every(k=>!pending(k));
  $('#copy').disabled=$('#share').disabled=reviewKeys().every(pending);
  $('#copy-result').textContent='';
  $('#manual-copy').hidden=true;
}
function report() {
  const rows=['Worship Duty · '+(inGallery()?'Original gallery · 1fb3b5c to 74e61d2':'Live review · '+revision),'Page decisions only. Production release requires separate approval.'];
  for(const kind of ['before','after','change','pending']) {
    const batch=reviewKeys().filter(k=>state(k)===kind);
    rows.push('',labels[kind]+' ('+batch.length+')');
    for (const key of batch) {
      const section=Object.keys(groups).find(g=>key in groups[g]);
      const row=decisions.get(key);
      rows.push('- '+section+' / '+title(key)+(row?' · '+reviewContext(row):''));
      if (kind==='change') rows.push('  '+details(row).replaceAll('\n','\n  '));
    }
  }
  return rows.join('\n');
}
function openReview() {
  $('#filter').value='all';
  renderList();
  $('#review').showModal();
}
$('#progress').onclick=openReview;
$('#scope').onclick=()=>{
  focusRound=!focusRound;
  const url=new URL(location.href);
  if(focusRound) url.searchParams.set('review','compact');
  else url.searchParams.delete('review');
  if(location.protocol.startsWith('http') && !url.searchParams.has('oobCode')) history.replaceState(null,'',url);
  visit(focusRound ? revisionPages.find(pending)||revisionPages[0] : current());
};
$('#close-review').onclick=()=>$('#review').close();
$('#filter').onchange=renderList;
$('#continue').onclick=()=>visit(reviewKeys().find(pending));
$('#copy').onclick=async()=>{
  const text=report();
  try {
    await navigator.clipboard.writeText(text);
    $('#copy-result').textContent='Copied. Paste the review into your chat.';
  } catch {
    const box=$('#manual-copy');
    box.value=text;
    box.hidden=false;
    box.focus();
    box.select();
    $('#copy-result').textContent='Select and copy the review below.';
  }
};
$('#share').hidden=!navigator.share;
$('#share').onclick=async()=>{
  try { await navigator.share({title:'Worship Duty design review',text:report()}); }
  catch(e) { if(e.name!=='AbortError') $('#copy-result').textContent='Sharing unavailable. Use Copy review.'; }
};
window.addEventListener('storage',e=>{
  if(e.key && !e.key.startsWith(prefix)) return;
  if(cloud?.storage(e.key)) return;
  for (const key of keys) if (!e.key || e.key===prefix+key) {
    loadDecision(key);
    if (undo?.key===key) undo=null;
  }
  updateReview();
  if (!editing) previewEdits();
  if ($('#review').open) renderList();
});
for(const key of keys) loadDecision(key);
const lastPage=setupWorkspace();
if (keys.includes(lastPage?.key)) restoreContext(lastPage);
navigate(keys.includes(lastPage?.key) ? lastPage.key : 'requests');
/*START_SYNC*/
