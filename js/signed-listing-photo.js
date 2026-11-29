// Keep signed listing images private. Sign only near the viewport, load immediately,
// and retry once with a fresh URL if the image request fails.
const pending=new Map();
let observer,cleanup;
function forget(host){
 pending.delete(host);observer?.unobserve(host);
 if(!pending.size){cleanup?.disconnect();cleanup=undefined;}
}
function whenVisible(host,run){
 queueMicrotask(()=>{
  if(!host.isConnected)return;
  if(typeof IntersectionObserver!=='function'){run();return;}
  observer??=new IntersectionObserver(entries=>{
   for(const entry of entries){
    const task=pending.get(entry.target);
    if(!task)continue;
    if(!entry.target.isConnected){forget(entry.target);continue;}
    if(entry.isIntersecting){forget(entry.target);task();}
   }
  },{rootMargin:'240px'});
  pending.set(host,run);observer.observe(host);
  if(!cleanup&&typeof MutationObserver==='function'){
   cleanup=new MutationObserver(()=>{for(const node of pending.keys())if(!node.isConnected)forget(node);});
   cleanup.observe(document.body,{childList:true,subtree:true});
  }
 });
}
export function loadSignedListingPhoto(host,img,sign,fallback){
 let generation=0;
 img.loading='eager';img.decoding='async';
 async function load(attempt){
  if(!host.isConnected)return;
  const token=++generation;
  try{
   const {data,error}=await sign();
   if(token!==generation||!host.isConnected)return;
   if(error||!data?.signedUrl){fallback();return;}
   img.onerror=()=>{
    if(token!==generation||!host.isConnected)return;
    img.onerror=null;
    if(attempt===0)void load(1);else fallback();
   };
   img.src=data.signedUrl;
   if(img.parentNode!==host)host.replaceChildren(img);
  }catch{if(token===generation&&host.isConnected)fallback();}
 }
 whenVisible(host,()=>void load(0));
}
