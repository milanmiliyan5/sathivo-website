// Keep signed listing images private. Sign only near the viewport, load immediately,
// and retry once with a fresh URL if the image request fails.
const pending=new Map();
let observer,cleanup,visibilityBound=false;
function forget(host){
 pending.delete(host);observer?.unobserve(host);
 if(!pending.size){cleanup?.disconnect();cleanup=undefined;}
}
function drainVisible(){
 if(document.hidden)return;
 for(const [host,task] of pending){
  if(!host.isConnected){forget(host);continue;}
  if(task.near){forget(host);task.run();}
 }
}
function whenVisible(host,run){
 queueMicrotask(()=>{
  if(!host.isConnected)return;
  if(!visibilityBound){document.addEventListener('visibilitychange',drainVisible);visibilityBound=true;}
  const canObserve=typeof IntersectionObserver==='function';
  if(canObserve)observer??=new IntersectionObserver(entries=>{
   for(const entry of entries){
    const task=pending.get(entry.target);
    if(!task)continue;
    if(!entry.target.isConnected){forget(entry.target);continue;}
    task.near=entry.isIntersecting;
   }
   drainVisible();
  },{rootMargin:'160px'});
  pending.set(host,{run,near:!canObserve});if(canObserve)observer.observe(host);
  if(!cleanup&&typeof MutationObserver==='function'){
   cleanup=new MutationObserver(()=>{for(const node of pending.keys())if(!node.isConnected)forget(node);});
   cleanup.observe(document.body,{childList:true,subtree:true});
  }
  drainVisible();
 });
}
export function loadSignedListingPhoto(host,img,sign,fallback){
 let generation=0;
 img.loading='eager';img.decoding='async';
 async function load(attempt){
  if(!host.isConnected)return;
  if(document.hidden){whenVisible(host,()=>void load(attempt));return;}
  const token=++generation;
  try{
   const {data,error}=await sign();
   if(token!==generation||!host.isConnected)return;
   if(error||!data?.signedUrl){fallback();return;}
   if(document.hidden){whenVisible(host,()=>void load(attempt));return;}
   // A successful load ends the failure sequence. If the browser later
   // revalidates an expired signed URL (e.g. after Back), it gets one fresh
   // signing attempt again. Consecutive failures still stop after one retry.
   let canRetry=attempt===0;
   img.onload=()=>{
    if(token===generation&&host.isConnected)canRetry=true;
   };
   img.onerror=()=>{
    if(token!==generation||!host.isConnected)return;
    img.onerror=null;img.onload=null;
    if(canRetry)void load(1);else fallback();
   };
   img.src=data.signedUrl;
   if(img.parentNode!==host)host.replaceChildren(img);
  }catch{if(token===generation&&host.isConnected)fallback();}
 }
 whenVisible(host,()=>void load(0));
}
