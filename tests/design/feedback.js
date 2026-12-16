// Only the outer viewer stores decisions. Each sample still has its own fake storage.
const revision = '__REVISION__';
const prefix = 'worship.layout.' + revision + '.';
const keys = Object.keys(screens);
const current = () => $('#screen').value;
const title = key => screens[key][0];
const decisions = new Map();
const labels = { approved:'Approved', change:'Changes', pending:'To review' };
const fields = ['size','theme','type','role','scenario'];
const options = ['spacing','font','corners'];
const context = () => Object.fromEntries(fields.map(id => [id, $('#'+id).value]));
const hasOption = (id, value) => [...$('#'+id).options].some(o => o.value === value);
const active = () => [...$('#screen').options].filter(o=>!o.hidden).map(o=>o.value);
const pending = key => !decisions.has(key);
const state = key => decisions.get(key)?.kind || 'pending';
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
  if (!row || !['approved','change'].includes(row.kind)) return decisions.delete(key);
  decisions.set(key, row);
}
function restoreContext(saved) {
  for (const id of fields) if (hasOption(id,saved?.[id])) $('#'+id).value=saved[id];
  display();
}
function rememberPage() {
  write('last',{ key:current(), ...context() });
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
  return [changes.join(', '), row.point && 'Item: ' + row.point, row.comment].filter(Boolean).join('\n');
}

function updateReview(ready = document.body.dataset.ready === current()) {
  const key = current(), done = decisions.size;
  $('#done').textContent = done + '/' + keys.length;
  $('#meter').style.setProperty('--fraction', (done/keys.length*100)+'%');
  $('#progress').title = 'Review ' + done + ' of ' + keys.length + ' pages and copy feedback';
  for (const el of document.querySelectorAll('[data-screen],#screen option')) {
    const id = el.dataset.screen || el.value;
    const mark = {approved:'✓',change:'✎'}[state(id)];
    if (el.dataset.screen) {
      if (mark) el.dataset.state = mark;
      else delete el.dataset.state;
      el.setAttribute('aria-label', title(id)+' · '+labels[state(id)]);
    } else {
      const label = (mark ? mark+' ' : '') + title(id);
      if (el.textContent !== label) el.textContent = label;
    }
  }
  $('#page-label').textContent = title(key) + (pending(key) ? '' : ' · '+labels[state(key)]);
  $('#page-label').hidden = !!undo;
  $('#reopen').hidden = pending(key) || !!undo;
  $('#receipt').textContent = undo?.message || '';
  $('#undo').hidden = !undo;
  $('#undo').setAttribute('aria-label',undo ? 'Undo review of '+title(undo.key) : 'Undo');
  $('#adjust span').textContent = state(key)==='change' ? 'Edit' : 'Adjust';
  $('#approve').textContent = mode==='before' ? 'View After' :
    pending(key) ? 'Approve & next' : active().some(pending) ? 'Next pending' : 'See review';
  $('#approve').disabled = $('#adjust').disabled = !ready;
  $('#prev').disabled = active()[0]===key;
  $('#next').disabled = active().at(-1)===key;
  $('#new .caption b').textContent = editing || state(key)==='change' ? 'After · Adjustments' : 'After';
}

function visit(key, saved, keepReceipt=false) {
  if (!keepReceipt) undo=null;
  if (!key) {updateReview();return openReview();}
  if ($('#review').open) $('#review').close();
  if (saved) restoreContext(saved);
  if (!active().includes(key) && !saved) {
    $('#role').value='B. Adam';
    $('#scenario').value='normal';
  }
  if (mode==='before') mode='both';
  if (document.body.classList.contains('settings-open')) $('#extras').click();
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
  const message = (kind==='approved' ? 'Approved' : kind ? 'Changes saved' : 'Reopened') + ' · ' + title(key);
  undo={key, previous:decisions.get(key), settings:context(), message};
  record(key,kind && {kind,...context(),...extra});
  if(kind) nextPending(true);
}
$('#prev').onclick=()=>visit(active()[active().indexOf(current())-1]);
$('#next').onclick=()=>visit(active()[active().indexOf(current())+1]);
$('#approve').onclick=()=>{
  if (mode==='before') return $('[data-mode="after"]').click();
  if (pending(current())) decide('approved');
  else nextPending();
};
$('#reopen').onclick=()=>decide(null);
$('#undo').onclick=()=>{
  const {key,previous,settings}=undo;
  undo=null;
  record(key,previous);
  visit(key,settings);
};

// Approximate live alternatives in After only. Never insert notes or saved values into CSS.
function draft() {
  return {spacing:$('#spacing').value, font:$('#font').value, corners:$('#corners').value,
    comment:$('#comment').value.trim(), point:pointing};
}
function previewEdits() {
  const d = versions[1].contentDocument;
  if (!d?.getElementById('sample-theme')) return;
  let css=d.getElementById('review-edits');
  if (!css) {css=d.createElement('style'); css.id='review-edits'; d.head.append(css);}
  const row = (editing ? draft() : decisions.get(current())) || {};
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
  $('#save').disabled = !canSave();
}
function markPoint(label='', el) {
  selectedElement?.removeAttribute('data-review-item');
  selectedElement=el;
  el?.setAttribute('data-review-item','');
  pointing=label;
  $('#point').textContent=label;
  $('#unpin').hidden=!label;
  $('#pick').textContent=label?'Reselect':'Point to an item';
}
function canSave() {
  return $('#comment').value.trim() || options.some(id=>$('#'+id).value);
}
function aim(on) {
  $('#aim').hidden=!on;
  $('#pick').setAttribute('aria-pressed', on);
  $('#pick').textContent=on?'Cancel selection':pointing?'Reselect':'Point to an item';
  $('#point').textContent=on?'Tap the item in After.':pointing;
  $('#unpin').hidden=on || !pointing;
  $('#save').disabled=on || !canSave();
  $('#comment').placeholder = pointing ? 'What should change about this item?' : 'What would you change?';
}
$('#pick').onclick=()=>{
  aim($('#aim').hidden);
  if (!$('#aim').hidden) $('#aim').scrollIntoView({block:'nearest'});
};
$('#aim').onclick=e=>{
  const frame=versions[1], r=frame.getBoundingClientRect();
  const x=(e.clientX-r.left)/r.width, y=(e.clientY-r.top)/r.height;
  const node=frame.contentDocument.elementFromPoint(x*frame.clientWidth,y*frame.clientHeight);
  if (!node) return;
  const item=node.closest('button,select,input,textarea,a,summary,[aria-label],label,h1,h2,h3,p');
  const label=item?.getAttribute('aria-label') || item?.title ||
    (item?.matches('input,textarea,select') ? item.name : item?.innerText) || item?.dataset.act;
  const where=`${Math.round(x*100)}% across, ${Math.round(y*100)}% down`;
  markPoint((label || item?.localName || 'Page area').replace(/\s+/g,' ').trim().slice(0,65)+' ('+where+')',item);
  aim(false);
  $('#comment').scrollIntoView({block:'nearest'});
};
$('#unpin').onclick=()=>{markPoint();aim(false);};
function setEdits(row={}) {
  for (const id of options) $('#'+id).value=hasOption(id,row[id]) ? row[id] : '';
  $('#comment').value=row.comment || '';
  markPoint(row.point);
  aim(false);
  previewEdits();
}
function editMode(on) {
  editing=on;
  cloud?.editing(on);
  document.body.classList.toggle('editing',on);
  $('#editor').hidden=!on;
  $('#edit-title').textContent='Adjust · '+title(current());
  if (on) setEdits(decisions.get(current()));
  else {markPoint();aim(false);previewEdits();}
  size();
  updateReview();
  window.scrollTo(0,0);
  (on ? $('#edit-title') : $('#adjust')).focus({preventScroll:true});
}
$('#adjust').onclick=()=>editMode(true);
$('#cancel').onclick=()=>editMode(false);
$('#defaults').onclick=()=>setEdits();
for(const id of options) $('#'+id).onchange=()=>{aim(false);previewEdits();};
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
  $('#totals').replaceChildren(...['approved','change','pending'].map(kind=>
    node('span',keys.filter(k=>state(k)===kind).length+' '+(kind==='change'?'to revise':labels[kind].toLowerCase()),kind)));
  list.replaceChildren();
  for (const [name,entries] of Object.entries(groups)) {
    const matching=Object.keys(entries).filter(k=>filter==='all'||state(k)===filter);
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
  $('#continue').hidden=keys.every(k=>!pending(k));
  $('#copy').disabled=$('#share').disabled=!decisions.size;
  $('#copy-result').textContent='';
  $('#manual-copy').hidden=true;
}
function report() {
  const rows=['Worship Duty · Design review '+revision,'Page decisions only. Production release requires separate approval.'];
  for(const kind of ['change','approved','pending']) {
    const batch=keys.filter(k=>state(k)===kind);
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
$('#close-review').onclick=()=>$('#review').close();
$('#filter').onchange=renderList;
$('#continue').onclick=()=>visit(keys.find(pending));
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
const lastPage=read('last');
if (keys.includes(lastPage?.key)) restoreContext(lastPage);
navigate(keys.includes(lastPage?.key) ? lastPage.key : 'requests');
/*START_SYNC*/
