// Read only visible listing IDs in one batch. Never store these values in
// listing rows, page snapshots, shared URLs or local storage.
import {indiaDay} from './age-date.js?v=20261230-2';

function clear(heading){
 const line=heading.querySelector('.st-age-line');
 const link=line?.querySelector('.companion-profile-link');
 if(link)line.replaceWith(link);
 heading.querySelector('.st-age-number')?.remove();
}
export function renderAge(heading,years){
 if(!Number.isInteger(years)||years<18){clear(heading);return;}
 const existing=heading.querySelector('.st-age-number');
 if(existing&&existing.textContent.trim()===String(years))return;
 clear(heading);
 const number=document.createElement('span');
 number.className='st-age-number';
 number.textContent=String(years);
 number.setAttribute('aria-label','Age '+years);
 const link=heading.querySelector('a.companion-profile-link');
 if(link){
  const line=document.createElement('span');line.className='st-age-line';
  link.replaceWith(line);line.append(link,number);
 }else if(heading.tagName==='H1'&&heading.firstChild){
  number.textContent=' '+years;heading.firstChild.after(number);
 }
}
export function watchPublicAges(root,client){
 let ages=new Map(),batch='',sequence=0,lastRead=0,midnight,closed=false;
 function targets(){
  const result=new Map();
  for(const button of root.querySelectorAll('[data-favorite-id]')){
   const heading=button.closest('.card-heading-row,.detail-title-row')?.querySelector('h2,h1');
   if(heading&&button.dataset.favoriteId)result.set(button.dataset.favoriteId,heading);
  }
  return result;
 }
 function scheduleBirthday(){
  clearTimeout(midnight);
  const end=Date.parse(indiaDay()+'T00:00:00+05:30')+86400000;
  midnight=setTimeout(()=>{sync(true);scheduleBirthday()},Math.max(200,end-Date.now()+30));
 }
 async function sync(force=false){
  if(closed||document.hidden)return;
  const headings=targets(),ids=[...headings.keys()].sort(),key=ids.join(',');
  if(!force&&key===batch){
   for(const [id,heading] of headings)renderAge(heading,ages.get(id));
   return;
  }
  const seq=++sequence;
  batch=key;ages.clear();lastRead=Date.now();
  for(const heading of headings.values())clear(heading);
  if(!ids.length)return;
  try{
   const rows=[];
   for(let i=0;i<ids.length;i+=100){
    const response=await client.rpc('public_listing_ages_v1',{p_public_ids:ids.slice(i,i+100)});
    if(seq!==sequence||closed||response.error||!Array.isArray(response.data))return;
    rows.push(...response.data);
   }
   ages=new Map(rows.map(r=>[r.public_id,r.years]));
   for(const [id,heading] of targets())renderAge(heading,ages.get(id));
  }catch{/* Missing optional metadata leaves the name intact. */}
 }
 const observer=new MutationObserver(()=>void sync());
 observer.observe(root,{childList:true,subtree:true});
 const refresh=()=>void sync(Date.now()-lastRead>2000);
 const hide=()=>{
  sequence++;ages.clear();batch='';lastRead=0;
  for(const heading of targets().values())clear(heading);
 };
 const visibility=()=>document.hidden?hide():refresh();
 const changed=()=>void sync(true);
 document.addEventListener('visibilitychange',visibility);
 window.addEventListener('focus',refresh);
 window.addEventListener('pageshow',refresh);
 window.addEventListener('pagehide',hide);
 window.addEventListener('sathivo-age-changed',changed);
 const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('sathivo.age.v1'):null;
 if(channel)channel.onmessage=changed;
 scheduleBirthday();void sync();
 return ()=>{
  closed=true;observer.disconnect();clearTimeout(midnight);channel?.close();hide();
  document.removeEventListener('visibilitychange',visibility);
  window.removeEventListener('focus',refresh);
  window.removeEventListener('pageshow',refresh);
  window.removeEventListener('pagehide',hide);
  window.removeEventListener('sathivo-age-changed',changed);
 };
}
