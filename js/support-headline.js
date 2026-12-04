const shell=document.getElementById('support-headline');
const endpoint='https://ujutlzjsgbqtlisecpnh.supabase.co/functions/v1/sathivo-contribution-recognition';
if(shell){
 const track=shell.querySelector('.support-headline-track'),pause=shell.querySelector('.support-headline-pause'),viewport=shell.querySelector('.support-headline-window');
 let generation=0,controller=null,timer=null,expiry=null,lastKey='',lastGood=0,checkedAt=0,failures=0,group=null;
 const RETRY=[2000,5000,15000,30000,60000,300000],POLL=300000,STALE=POLL+15000;
 const signalKey='sathivo.support-headline.changed.v1';
 const readSignal=()=>{try{return localStorage.getItem(signalKey)||'';}catch{return '';}};
 let seenSignal=readSignal();
 function setPaused(paused){
  shell.classList.toggle('is-paused',paused);
  pause.setAttribute('aria-pressed',String(paused));
  pause.setAttribute('aria-label',paused?'Resume contribution headline':'Pause contribution headline');
  pause.title=paused?'Resume headline':'Pause headline';
 }
 pause.addEventListener('click',()=>setPaused(!shell.classList.contains('is-paused')));
 function fallback(){
  lastKey='';lastGood=0;group=null;
  shell.classList.add('is-fallback');shell.hidden=false;pause.hidden=true;
  track.replaceChildren();
  const message=document.createElement('span');message.className='support-headline-fallback';
  message.textContent='Help Sathivo grow with your support.';
  track.append(message);
 }
 function resize(){
  if(!group)return;
  const width=group.getBoundingClientRect().width;
  shell.style.setProperty('--support-duration',Math.max(12,width/30)+'s');
 }
 function set(items){
  const key=JSON.stringify(items);
  lastGood=Date.now();
  if(key===lastKey&&group)return;
  lastKey=key;
  group=document.createElement('span');group.className='support-headline-set';
  for(const item of items){
   const span=document.createElement('span');span.className='support-headline-item';
   const name=document.createElement('span');name.textContent=item.name;
   const amount=document.createElement('strong');amount.className='support-headline-amount';amount.textContent='₹'+(item.amount_paise/100).toLocaleString('en-IN');
   span.append(name,amount);group.append(span);
  }
  const copy=group.cloneNode(true);copy.setAttribute('aria-hidden','true');
  track.style.animation='none';track.replaceChildren(group,copy);shell.hidden=false;pause.hidden=false;shell.classList.remove('is-fallback');
  void track.offsetWidth;track.style.animation='';
  resize();
 }
 function schedule(delay){
  clearTimeout(timer);timer=null;
  if(!document.hidden)timer=setTimeout(()=>{timer=null;void load();},Math.max(0,delay));
 }
 function armExpiry(){
  clearTimeout(expiry);expiry=null;
  if(!lastGood||document.hidden)return;
  const remaining=STALE-(Date.now()-lastGood);
  if(remaining<=0){fallback();return;}
  expiry=setTimeout(()=>{if(lastGood&&Date.now()-lastGood>=STALE)fallback();},remaining+50);
 }
 async function load({force=false}={}){
  if(document.hidden||controller&&!force)return;
  clearTimeout(timer);timer=null;
  const token=++generation;
  controller?.abort();controller=new AbortController();
  const current=controller;
  const timeout=setTimeout(()=>current.abort(),12000);
  try{
   const response=await fetch(endpoint,{credentials:'omit',cache:'no-store',signal:current.signal});
   if(!response.ok)throw Error('Feed unavailable');
   const data=await response.json();
   if(token!==generation||document.hidden)return;
   if(!Array.isArray(data.items))throw Error('Invalid feed');
   const items=data.items.filter(i=>i&&typeof i.name==='string'&&i.name.trim()&&!/^anonymous(?:\s+supporter)?$/i.test(i.name.trim())&&Number.isSafeInteger(i.amount_paise)&&i.amount_paise>=1000&&i.amount_paise<=1000000).slice(0,5).map(i=>({name:i.name,amount_paise:i.amount_paise}));
   failures=0;checkedAt=Date.now();
   if(items.length){set(items);armExpiry();}
   else{clearTimeout(expiry);fallback();}
   schedule(POLL);
  }catch{
   if(token!==generation||document.hidden)return;
   if(!lastGood||Date.now()-lastGood>=STALE)fallback();
   schedule(RETRY[Math.min(failures++,RETRY.length-1)]);
  }finally{clearTimeout(timeout);if(controller===current)controller=null;}
 }
 function suspend(){
  clearTimeout(timer);timer=null;clearTimeout(expiry);expiry=null;
  if(controller){generation++;controller.abort();controller=null;}
 }
 function resume(){
  if(document.hidden)return;
  if(readSignal()!==seenSignal){refresh();return;}
  if(controller)return;
  armExpiry();
  const remaining=checkedAt?POLL-(Date.now()-checkedAt):0;
  if(!failures&&remaining>0){schedule(remaining);return;}
  void load();
 }
 function refresh(){
  // A verified payment or preference change invalidates the previous feed.
  // Never persist identities or leave old consent information visible.
  seenSignal=readSignal();suspend();fallback();failures=0;checkedAt=0;
  if(!document.hidden)void load({force:true});
 }
 document.addEventListener('sathivo:recognition-changed',refresh);
 window.addEventListener('storage',event=>{if(event.key===signalKey&&event.newValue)refresh();});
 window.addEventListener('online',resume);
 window.addEventListener('pageshow',event=>{if(event.persisted)resume();});
 window.addEventListener('pagehide',suspend);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)suspend();else resume();});
 if(typeof ResizeObserver==='function')new ResizeObserver(resize).observe(viewport);
 // Never store contributor identities in persistent browser storage. Keep the
 // strip visible with honest, neutral copy while the live feed is unavailable.
 fallback();resume();
}
