// Imported only by the explicitly configured phone build. No SDK enters a sample.
import {initializeApp} from 'firebase/app';
import {initializeAuth, indexedDBLocalPersistence, browserLocalPersistence,
  isSignInWithEmailLink, onAuthStateChanged, sendSignInLinkToEmail,
  signInWithEmailLink, signOut} from 'firebase/auth';
import {getDatabase, ref, onValue, runTransaction, serverTimestamp, forceWebSockets} from 'firebase/database';

const parts = ['kind','items','basis','size','theme','type','role','scenario','spacing','font','corners','comment','point'];
const empty = {kind:'pending'};
const clean = value => Object.fromEntries(parts.filter(f=>typeof value?.[f] === 'string').map(f=>[f,value[f]]));
const same = (a,b) => parts.every(k=>(a?.[k] || '') === (b?.[k] || ''));

export function start(config, view) {
  const {domain, tenantId, ...web}=config;
  if (location.hostname!==domain || location.protocol!=='https:') return;
  const {keys, revision, read, write, get, apply, title, details, prefix}=view;
  const $=s=>document.querySelector(s);
  const dialog=$('#cloud-panel');
  const email=$('#cloud-email');
  const message=text=>$('#cloud-message').textContent=text;
  const show=()=>{if(!dialog.open) dialog.showModal();};
  const app=initializeApp(web,'page-review');
  const auth=initializeAuth(app,{persistence:[indexedDBLocalPersistence,browserLocalPersistence]});
  auth.tenantId=tenantId;
  forceWebSockets();
  const db=getDatabase(app);
  let link=isSignInWithEmailLink(auth,location.href) ? location.href : null;
  if (link) history.replaceState(null,'',location.pathname);
  let uid='', ready=false, online=false, failure=false, generation=0, editKey;
  let stop=()=>{}, rows={}, busy=false;
  const writing=new Set(), conflicts=new Map(), local=new Map();

  // A saved sequence is a base version, never a client clock. A reset has a
  // version too, so an old offline tab cannot resurrect a reopened decision.
  function load(key) {
    const entry=read('sync.'+key);
    const row=get(key);
    // Migrate local-only reviews on first connection. A fresh empty browser
    // must never upload 35 resets over a completed review.
    if(entry) local.set(key,entry);
    else if(row) local.set(key,{base:0,pending:clean(row)});
    else local.delete(key);
  }
  for (const key of keys) load(key);
  function put(key,entry) {
    local.set(key,entry);
    write('sync.'+key,entry);
  }
  function accept(key,value) {
    conflicts.delete(key);
    const row=value?.kind==='pending'||!value ? null : clean(value);
    if (!same(row,get(key))) apply(key,row);
    if((local.get(key)?.base||0)!==(value?.seq||0) || local.get(key)?.pending)
      put(key,{base:value?.seq || 0});
  }
  function status() {
    const count=keys.filter(k=>local.get(k)?.pending).length;
    let caption='Sync', state='', info='Sign in once to save decisions to Firebase.';
    if (uid) {
      caption='Synced'; state='ok';
      info='Saved to Firebase. Your feedback is ready for review.';
      if (failure) {
        caption='Retry sync';state='warn';info='Could not sync. Your changes are still here. Retry or sign in again.';
      } else if (conflicts.size) {
        caption='Resolve';state='warn';info='Choose which version to keep.';
      } else if (!online || !ready) {
        caption=navigator.onLine ? 'Connecting…' : 'Offline';
        state='warn';info='Waiting for Firebase. Changes will sync after reconnecting.';
      } else if (count || writing.size) {
        caption='Saving…';state='';info='Saving your decisions to Firebase…';
      }
    }
    $('#cloud').textContent=caption;
    $('#cloud').dataset.state=state;
    $('#cloud').title=info;
    $('#cloud-details').textContent=uid ? info : 'Sign in to save to Firebase';
    $('#local-only').hidden=true;
    $('#cloud-form').hidden=!!uid;
    $('#cloud-help').textContent=uid ? info : 'Sign in to sync your approvals and notes, including any decisions already on this device. Use the same browser when opening the email link.';
    $('#cloud-logout').hidden=!uid;
    $('#cloud-logout').disabled=!!count || !!writing.size || !!editKey;
    $('#cloud-retry').hidden=!failure;
    const key=conflicts.keys().next().value;
    $('#cloud-conflict').hidden=!key;
    if(key) {
      const summary=row=>row?.kind==='change' ? details(row) :
        ({before:'Keep Before',after:'Keep After',approved:'Keep After'})[row?.kind] || 'Reopened';
      $('#cloud-page').textContent=title(key);
      $('#mine').textContent='This device · '+summary(local.get(key).pending);
      $('#theirs').textContent='Firebase · '+summary(conflicts.get(key));
    }
  }
  function reconcile(key) {
    if(!uid || !ready || !online || failure || writing.has(key) || editKey===key) return;
    const {pending,base=0}=local.get(key)||{};
    const remote=rows[key], seq=remote?.seq||0;
    if (!pending) {
      if(remote && seq>=base) accept(key,remote);
      return;
    }
    if(same(pending,remote||empty)) return accept(key,remote);
    if(seq!==base) {
      conflicts.set(key,remote);
      return;
    }
    conflicts.delete(key);
    writing.add(key);
    const session=generation;
    const target=ref(db,`reviews/${uid}/${revision}/${key}`);
    runTransaction(target, previous=>{
      if ((previous?.seq||0)!==base) return; // Another device won. Show both versions.
      return {...pending,seq:base+1,savedAt:serverTimestamp()};
    },{applyLocally:false}).then(result=>{
      if(session!==generation) return;
      const server=result.snapshot.val();
      if ((rows[key]?.seq||0)<=(server?.seq||0)) rows[key]=server;
      const latest=local.get(key)?.pending;
      // Undo or a second edit can arrive before Firebase acknowledges the first.
      if (result.committed && latest && !same(latest,pending)) put(key,{base:base+1,pending:latest});
    }).catch(()=>{if(session===generation) failure=true;}).finally(()=>{
      if(session!==generation) return;
      writing.delete(key);
      reconcile(key);
      status();
    });
  }
  function refresh() {
    for(const key of keys) reconcile(key);
    status();
  }
  function connect(user) {
    stop();
    const session=++generation;
    rows={}; ready=online=failure=false;
    conflicts.clear(); writing.clear();
    uid=user?.tenantId===tenantId && user.emailVerified ? user.uid : '';
    status();
    if(!uid) return;
    message('');
    const connected=onValue(ref(db,'.info/connected'),snap=>{
      if(session!==generation)return;
      online=snap.val()===true;
      refresh();
    });
    const unsubscribe=onValue(ref(db,`reviews/${uid}/${revision}`),snap=>{
      if(session!==generation)return;
      rows=snap.val()||{}; ready=true;
      refresh();
    },()=>{if(session===generation){failure=true;status();}});
    stop=()=>{connected();unsubscribe();};
  }
  function resolve(mine) {
    const key=conflicts.keys().next().value;
    if (!key) return;
    const row=conflicts.get(key);
    if(mine) put(key,{...local.get(key),base:row?.seq||0});
    else accept(key,row);
    conflicts.delete(key);
    refresh();
  }
  $('#keep-mine').onclick=()=>resolve(true);
  $('#keep-theirs').onclick=()=>resolve(false);
  $('#cloud').onclick=$('#cloud-details').onclick=show;
  $('#cloud-close').onclick=()=>dialog.close();
  $('#cloud-retry').onclick=()=>connect(auth.currentUser);
  $('#cloud-logout').onclick=async()=>{
    if(!confirm('Sign out and clear synced reviews from this browser? Firebase keeps the saved decisions.')) return;
    await signOut(auth);
    for(const key of keys) {
      write('sync.'+key,null); apply(key,null);
    }
    local.clear();
    dialog.close();
  };
  async function submit() {
    const address=email.value.trim().toLowerCase();
    if(!address || busy) return;
    busy=true;
    $('#cloud-submit').disabled=true;
    try {
      if(link) {
        message('Verifying your sign-in link…');
        await signInWithEmailLink(auth,address,link);
        link=null; write('mail',null);
        $('#cloud-submit').textContent='Email me a sign-in link';
        dialog.close();
      } else {
        message('Requesting a sign-in link…');
        await sendSignInLinkToEmail(auth,address,{url:location.origin+'/',handleCodeInApp:true});
        write('mail',address);
        message('Check your inbox and spam folder. Open the link in this browser to finish.');
      }
    } catch(error) {
      if(link && ['auth/expired-action-code','auth/invalid-action-code'].includes(error.code)){
        link=null;
        $('#cloud-submit').textContent='Email me a new link';
        message('That link expired or was used. Request a new link.');
      } else message(link ? 'Check your reviewer email and try again.' : 'Could not request a link. Check your reviewer email or connection and try again.');
    } finally {busy=false;$('#cloud-submit').disabled=false;}
  }
  $('#cloud-form').onsubmit=e=>{e.preventDefault();submit();};
  window.addEventListener('online',status);
  window.addEventListener('offline',status);
  onAuthStateChanged(auth,connect);
  if(link) {
    $('#cloud-submit').textContent='Finish sign-in';
    email.value=read('mail')||'';
    show();
    if(email.value) submit();
    else message('Enter the email address that received this link.');
  }
  status();
  return {
    changed(key,row) {
      put(key,{base:local.get(key)?.base||0,pending:row ? clean(row) : empty});
      reconcile(key);status();
    },
    editing(on) {
      editKey=on ? view.current() : null;
      if(!on) queueMicrotask(refresh);
    },
    storage(name) {
      if(name?.startsWith(prefix+'sync.')) {
        const key=name.slice((prefix+'sync.').length);
        if(keys.includes(key)) {load(key);reconcile(key);status();}
        return true;
      }
      return false;
    }
  };
}
