import {getSathivoClient,getSathivoPublicClient} from './supabase-client.js?v=20261228-session-1';

// Only authenticated members load the private controls. Public cards use the
// same sessionless client as Explore, never the owner's settings.
export function listenForAgeSettings(client,load=()=>import('./age-preview.js?v=20261230-2')){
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
  setTimeout(async()=>{
   try{
    if(current!==revision)return;
    const module=await load();
    if(current===revision)stop=module.mountSettings(client,id);
   }catch{/* Optional controls must not affect sign-in or public browsing. */}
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
 const root=document.getElementById('results')||document.getElementById('detail');
 if(root){
  void Promise.all([getSathivoPublicClient(),import('./listing-ages.js?v=20261230-2')])
   .then(([client,ages])=>ages.watchPublicAges(root,client)).catch(()=>{});
 }
 if(document.getElementById('profile-panel-personal')||document.getElementById('filters')){
  void getSathivoClient().then(client=>listenForAgeSettings(client)).catch(()=>{});
 }
}
