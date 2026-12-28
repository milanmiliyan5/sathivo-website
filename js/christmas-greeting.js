// One-day Christmas greeting: no repeated popup on refresh or across signed-in devices.
export const CAMPAIGN='christmas-2026';
export const START=Date.parse('2026-12-25T00:00:00+05:30');
export const END=Date.parse('2026-12-26T00:00:00+05:30');
export const active=(now=Date.now())=>now>=START&&now<END;
export const GUEST_KEY='sathivo.christmas.2026.guest-seen';
const MEMBER_PREFIX='sathivo.christmas.2026.member.';
const memory=new Set();
let timer=null,expiry=null,dialog=null,working=false,disposed=false,tries=0,done=false;
export function canShow(doc,loc){
 if(!doc||doc.hidden||doc.visibilityState==='hidden')return false;
 if(loc?.hash&&loc.hash!=='#account')return false;
 if(doc.documentElement?.classList.contains('sathivo-entry-pending')||
 doc.documentElement?.classList.contains('sathivo-policy-gate-open')||
 doc.body?.classList.contains('modal-open')||doc.body?.classList.contains('auth-pending'))return false;
 if(doc.querySelector('dialog[open],[aria-modal="true"],.sathivo-launch-screen,.mobile-header-menu[open],form[aria-busy="true"],[data-updating="true"]'))return false;
 return !doc.activeElement?.matches?.('input,textarea,select,[contenteditable],button[disabled]');
}
function seen(key){
 if(memory.has(key))return true;
 try{if(localStorage.getItem(key)==='1')return true;}catch{}
 try{return sessionStorage.getItem(key)==='1';}catch{return false;}
}
function remember(key){
 memory.add(key);
 try{localStorage.setItem(key,'1');}catch{}
 try{sessionStorage.setItem(key,'1');}catch{}
}
// RLS authorizes only the current account; UPDATE ... IS NULL is an atomic claim.
export async function claimMemberPopup(client,userId,now=Date.now()){
 if(!active(now)||!userId)return false;
 const {data,error}=await client.from('website_notifications')
 .update({popup_seen_at:new Date(now).toISOString()})
 .eq('user_id',userId).eq('campaign_key',CAMPAIGN).is('popup_seen_at',null).select('id');
 if(error)throw error;
 return Array.isArray(data)&&data.length===1;
}
function openPopup(){
 if(!active()||disposed||!canShow(document,location))return false;
 const d=document.createElement('dialog');
 if(typeof d.showModal!=='function')return false;
 d.className='christmas-greeting';
 d.setAttribute('aria-labelledby','christmas-title');
 d.setAttribute('aria-describedby','christmas-copy');
 d.innerHTML='<button class="cg-close" type="button" aria-label="Close Christmas greeting">×</button>'+
 '<div class="cg-tree" aria-hidden="true">🎄</div><p class="cg-brand">sathivo.co</p>'+
 '<h2 id="christmas-title">Merry Christmas!</h2>'+
 '<p id="christmas-copy">May your Christmas be filled with love, happiness and wonderful company.</p>'+
 '<p class="cg-team">With love, Team Sathivo ❤️</p>'+
 '<button type="button" class="cg-continue">Continue Exploring</button>';
 const previous=document.activeElement;
 const close=()=>{if(d.open)d.close();};
 d.querySelector('.cg-close').addEventListener('click',close);
 d.querySelector('.cg-continue').addEventListener('click',close);
 d.addEventListener('cancel',e=>{e.preventDefault();close();});
 d.addEventListener('click',e=>{if(e.target===d)close();});
 d.addEventListener('close',()=>{clearTimeout(expiry);dialog=null;d.remove();if(previous?.isConnected)previous.focus({preventScroll:true});},{once:true});
 document.body.append(d);
 try{d.showModal();dialog=d;expiry=setTimeout(close,Math.max(0,END-Date.now()));return true;}
 catch{d.remove();return false;}
}
function schedule(ms=7000){
 if(disposed||done||dialog?.open||timer!==null||!active()||document.hidden)return;
 timer=setTimeout(()=>{timer=null;void attempt();},ms);
}
function retry(){if(tries++<30)schedule(2000);}
async function guestPopup(){
 const show=()=>{
  if(seen(GUEST_KEY)){done=true;return;}
  if(openPopup()){remember(GUEST_KEY);done=true;}else retry();
 };
 // Serialize guest sightings across tabs when Web Locks is available.
 if(navigator.locks?.request)await navigator.locks.request(GUEST_KEY,{ifAvailable:true},lock=>{if(lock)show();else retry();});
 else show();
}
async function attempt(){
 if(working||disposed||done||!active())return;
 if(!canShow(document,location)){retry();return;}
 working=true;
 try{
  const {getSathivoClient}=await import('./supabase-client.js?v=20261228-session-1');
  const client=await getSathivoClient();
  const {data,error}=await client.auth.getSession();
  if(error)throw error;
  if(disposed||!active())return;
  const userId=data?.session?.user?.id;
  if(!canShow(document,location)){retry();return;}
  if(!userId){
   if(location.pathname.endsWith('/account.html')){done=true;return;}
   await guestPopup();return;
  }
  const memberKey=MEMBER_PREFIX+userId;
  if(seen(memberKey)){done=true;return;}
  const claimed=await claimMemberPopup(client,userId);
  // A guest who already saw the wish in this browser must not see it again on sign-in.
  if(claimed){
   remember(memberKey);
   if(!seen(GUEST_KEY)&&openPopup())remember(GUEST_KEY);
   done=true;
  }else{done=true;}
 }catch{retry();}
 finally{working=false;}
}
function clear(){clearTimeout(timer);timer=null;}
function init(){
 if(!active())return;
 schedule();
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden){clear();return;}
  if(!active()){if(dialog?.open)dialog.close();return;}
  if(!done&&!dialog){tries=0;schedule(2000);}
 });
 window.addEventListener('storage',e=>{
  if(e.key===GUEST_KEY&&e.newValue==='1'&&dialog?.open)dialog.close();
 });
 window.addEventListener('pagehide',()=>{disposed=true;clear();if(dialog?.open)dialog.close();});
 window.addEventListener('pageshow',e=>{if(e.persisted){disposed=false;schedule(2000);}});
}
if(typeof document!=='undefined'&&typeof window!=='undefined'){
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});
 else init();
}
