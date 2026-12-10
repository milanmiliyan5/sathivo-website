const shell=document.getElementById('support-headline');
const endpoint='https://ujutlzjsgbqtlisecpnh.supabase.co/functions/v1/sathivo-contribution-recognition';
if(shell){
 const track=shell.querySelector('.support-headline-track'),pause=shell.querySelector('.support-headline-pause');
 let generation=0,controller=null,timer=null,expiry=null,lastKey='',lastGood=0,checkedAt=0,failures=0,group=null,rotation=null,currentIndex=0;
 const RETRY=[2000,5000,15000,30000,60000,300000],POLL=300000,STALE=POLL+15000;
 const signalKey='sathivo.support-headline.changed.v1';
 const readSignal=()=>{try{return localStorage.getItem(signalKey)||'';}catch{return '';}};
 let seenSignal=readSignal();
 function stopRotation(){clearTimeout(rotation);rotation=null;}
 function showCurrent(index){
  if(!group||!group.children.length)return;
  currentIndex=index%group.children.length;
  Array.from(group.children).forEach((item,i)=>{
   item.classList.toggle('is-current',i===currentIndex);
   item.setAttribute('aria-hidden',String(i!==currentIndex));
  });
 }
 function startRotation(){
  stopRotation();
  if(document.hidden||!group||group.children.length<2||shell.classList.contains('is-paused'))return;
  rotation=setTimeout(()=>{rotation=null;showCurrent(currentIndex+1);startRotation();},3000);
 }
 function setPaused(paused){
  shell.classList.toggle('is-paused',paused);
  pause.setAttribute('aria-pressed',String(paused));
  pause.setAttribute('aria-label',paused?'Resume contribution headline':'Pause contribution headline');
  pause.title=paused?'Resume headline':'Pause headline';
  if(paused)stopRotation();else startRotation();
 }
 pause.addEventListener('click',()=>setPaused(!shell.classList.contains('is-paused')));
 function fallback(){
  stopRotation();lastKey='';lastGood=0;group=null;currentIndex=0;
  shell.classList.add('is-fallback');shell.hidden=false;pause.hidden=true;
  track.replaceChildren();
  const message=document.createElement('span');message.className='support-headline-fallback';
  message.textContent='Help Sathivo grow with your support.';
  track.append(message);
 }
 function set(items){
  const key=JSON.stringify(items);
  lastGood=Date.now();
  if(key===lastKey&&group){if(!rotation)startRotation();return;}
  stopRotation();
  lastKey=key;
  group=document.createElement('span');group.className='support-headline-set';
  for(const item of items){
   const span=document.createElement('span');span.className='support-headline-item';
   const name=document.createElement('span');name.textContent=item.name;
   const amount=document.createElement('strong');amount.className='support-headline-amount';amount.textContent='₹'+(item.amount_paise/100).toLocaleString('en-IN');
   span.append(name,amount);group.append(span);
  }
  track.replaceChildren(group);shell.hidden=false;pause.hidden=false;shell.classList.remove('is-fallback');
  showCurrent(0);startRotation();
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
  stopRotation();clearTimeout(timer);timer=null;clearTimeout(expiry);expiry=null;
  if(controller){generation++;controller.abort();controller=null;}
 }
 function resume(){
  if(document.hidden)return;
  if(readSignal()!==seenSignal){refresh();return;}
  if(controller)return;
  armExpiry();
  if(!rotation)startRotation();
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
 // Never store contributor identities in persistent browser storage. Keep the
 // strip visible with honest, neutral copy while the live feed is unavailable.
 fallback();resume();
}
