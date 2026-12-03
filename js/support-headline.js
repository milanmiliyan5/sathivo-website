const shell=document.getElementById('support-headline');
const endpoint='https://ujutlzjsgbqtlisecpnh.supabase.co/functions/v1/sathivo-contribution-recognition';
if(shell){
 const track=shell.querySelector('.support-headline-track'),pause=shell.querySelector('.support-headline-pause'),viewport=shell.querySelector('.support-headline-window');
 let generation=0,controller=null,timer=null,expiry=null,lastKey='',lastGood=0,failures=0,group=null;
 const RETRY=[2000,5000,15000,30000],POLL=60000,STALE=90000;
 function setPaused(paused){
  shell.classList.toggle('is-paused',paused);
  pause.setAttribute('aria-pressed',String(paused));
  pause.setAttribute('aria-label',paused?'Resume contribution headline':'Pause contribution headline');
  pause.title=paused?'Resume headline':'Pause headline';pause.textContent=paused?'▶':'Ⅱ';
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
  track.replaceChildren(group,copy);shell.hidden=false;pause.hidden=false;shell.classList.remove('is-fallback');
  resize();
 }
 function schedule(delay){
  clearTimeout(timer);timer=setTimeout(()=>{if(!document.hidden)void load();},delay);
 }
 function armExpiry(){
  clearTimeout(expiry);
  expiry=setTimeout(()=>{if(lastGood&&Date.now()-lastGood>=STALE)fallback();},STALE+50);
 }
 async function load(){
  clearTimeout(timer);
  const token=++generation;
  controller?.abort();controller=new AbortController();
  const current=controller;
  const timeout=setTimeout(()=>current.abort(),12000);
  try{
   const response=await fetch(endpoint,{credentials:'omit',cache:'no-store',signal:current.signal});
   if(!response.ok)throw Error('Feed unavailable');
   const data=await response.json();
   if(token!==generation)return;
   if(!Array.isArray(data.items))throw Error('Invalid feed');
   const items=data.items.filter(i=>i&&typeof i.name==='string'&&i.name.trim()&&Number.isSafeInteger(i.amount_paise)&&i.amount_paise>=1000&&i.amount_paise<=1000000).slice(0,5).map(i=>({name:i.name,amount_paise:i.amount_paise}));
   failures=0;
   if(items.length){set(items);armExpiry();}
   else{clearTimeout(expiry);fallback();}
   schedule(POLL);
  }catch{
   if(token!==generation)return;
   if(!lastGood||Date.now()-lastGood>=STALE)fallback();
   schedule(RETRY[Math.min(failures++,RETRY.length-1)]);
  }finally{clearTimeout(timeout);}
 }
 function refresh(){
  // An explicit preference change must not leave stale names on screen.
  clearTimeout(expiry);fallback();failures=0;
  // Clear incidental focus/touch pause, but preserve an explicit pause choice.
  void load();
 }
 document.addEventListener('sathivo:recognition-changed',refresh);
 window.addEventListener('online',()=>{if(!document.hidden)void load();});
 window.addEventListener('pageshow',event=>{if(event.persisted)refresh();});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void load();});
 if(typeof ResizeObserver==='function')new ResizeObserver(resize).observe(viewport);
 // Never store contributor identities in persistent browser storage. Keep the
 // strip visible with honest, neutral copy while the live feed is unavailable.
 fallback();void load();
}
