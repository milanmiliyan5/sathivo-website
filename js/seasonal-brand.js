// Temporary Christmas logo, India time. No change to the original heart or wordmark.
export const CHRISTMAS_LOGO_START=Date.parse('2026-12-19T00:00:00+05:30');
export const CHRISTMAS_LOGO_END=Date.parse('2027-01-01T00:00:00+05:30');
export function christmasLogoActive(now=Date.now()){
 return now>=CHRISTMAS_LOGO_START&&now<CHRISTMAS_LOGO_END;
}
const styleId='sathivo-seasonal-brand-style';
const rootClass='sathivo-christmas-logo-2026';
export function syncChristmasLogo(doc,now=Date.now()){
 const active=christmasLogoActive(now);
 doc.documentElement.classList.toggle(rootClass,active);
 const existing=doc.getElementById(styleId);
 if(active&&!existing){
  const style=doc.createElement('link');
  style.id=styleId;style.rel='stylesheet';
  style.href=new URL('../seasonal-brand.css?v=20261219-santa-4',import.meta.url).href;
  doc.head.append(style);
 }else if(!active&&existing)existing.remove();
 return active;
}
if(typeof document!=='undefined'){
 let timer,artReady=false,artLoading=false;
 const showArt=()=>document.documentElement.classList.toggle(
  'sathivo-christmas-art-ready',artReady&&christmasLogoActive());
 const preloadArt=()=>{
  if(artLoading||artReady)return;
  artLoading=true;
  const art=new Image();
  art.onload=()=>{artLoading=false;artReady=true;showArt();};
  art.onerror=()=>{artLoading=false;showArt();};
  art.src=new URL('../assets/seasonal/santa-holding-heart-2026.webp',import.meta.url).href;
 };
 const refresh=()=>{
  clearTimeout(timer);
  const now=Date.now(),active=syncChristmasLogo(document,now);
  showArt();
  if(active)preloadArt();
  const next=now<CHRISTMAS_LOGO_START?CHRISTMAS_LOGO_START:active?CHRISTMAS_LOGO_END:null;
  if(next!==null)timer=setTimeout(refresh,Math.min(2147483647,Math.max(1,next-now)));
 };
 refresh();
 window.addEventListener('pageshow',refresh);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
}
