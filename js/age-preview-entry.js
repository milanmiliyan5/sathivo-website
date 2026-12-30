// Browser-side hint only. The database separately authorizes every read and write.
import {getSathivoClient} from './supabase-client.js?v=20261228-session-1';

const audience='08186a14ffa82bfca54087661c8d898dce5e38b6b2692fcb686bc0a1c13e360c';
export async function inAgePreview(id){
 if(!id||!globalThis.crypto?.subtle)return false;
 const bytes=new TextEncoder().encode('sathivo-age-pilot-v1:'+id);
 const digest=await crypto.subtle.digest('SHA-256',bytes);
 return [...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,'0')).join('')===audience;
}

export function listenForPilot(client,eligible=inAgePreview,load=()=>import('./age-preview.js?v=20261230-1')){
 let owner,revision=0,stop;
 function reset(){
  revision++;owner=null;
  stop?.();stop=null;
 }
 function change(id){
  if(owner===id)return;
  reset();
  if(!id)return;
  owner=id;
  const current=revision;
  // Do not make Supabase calls while its auth callback holds the session lock.
  setTimeout(async()=>{
   try{
    if(current!==revision||!await eligible(id))return;
    const module=await load();
    if(current===revision)stop=module.mountPreview(client,id);
   }catch{/* Optional preview must not affect sign-in or public browsing. */}
  },0);
 }
 client.auth.onAuthStateChange((_event,session)=>change(session?.user?.id??null));
 window.addEventListener('pagehide',reset);
 window.addEventListener('pageshow',event=>{
  if(!event.persisted)return;
  const current=revision;
  void client.auth.getSession().then(({data})=>{
   if(current===revision)change(data?.session?.user?.id??null);
  }).catch(()=>{});
 });
}
if(typeof document!=='undefined'&&new URLSearchParams(location.search).get('view')!=='booking'){
 void getSathivoClient().then(client=>listenForPilot(client)).catch(()=>{});
}
