import {avatarAsset} from './avatar-utils.js?v=20261121-avatars-1';
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const glyphs={user:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21v-2a8 8 0 0 1 16 0v2',arrow:'m9 18 6-6-6-6',pin:'M12 22s8-7 8-13a8 8 0 1 0-16 0c0 6 8 13 8 13M12 9a2 2 0 1 0 0 .01',shield:'M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6zM8 12l3 3 5-6',calendar:'M3 5h18v16H3zM7 3v4M17 3v4M3 10h18',check:'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20m-5-10 3 3 6-6',id:'M3 5h18v14H3zM7 9h4m-4 4h4m4-3h3m-3 3h3'};
function icon(name){const ns='http://www.w3.org/2000/svg',s=document.createElementNS(ns,'svg'),p=document.createElementNS(ns,'path');s.setAttribute('viewBox','0 0 24 24');s.setAttribute('aria-hidden','true');s.setAttribute('focusable','false');p.setAttribute('d',glyphs[name]);s.append(p);return s;}
function control(label,cls,fn){const b=el('button',label,cls);b.type='button';b.onclick=fn;return b;}
let current=null;
export function closeRequestProfileDialog(allowedIds){if(current&&(!Array.isArray(allowedIds)||!allowedIds.includes(current.bookingId)))current.dialog.close();}
function modal(title,bookingId,trigger){
 closeRequestProfileDialog();
 const dialog=el('dialog',undefined,'request-customer-profile-dialog');
 dialog.setAttribute('aria-labelledby','request-customer-profile-title');
 const top=el('div',undefined,'rcp-top'),h=el('h2',title);h.id='request-customer-profile-title';
 const close=control('×','rcp-close',()=>dialog.close());close.setAttribute('aria-label','Close profile');
 top.append(h,close);
 const body=el('div',undefined,'rcp-body'),back=control('Back to Request','rcp-back',()=>dialog.close());
 dialog.append(top,body,back);document.body.append(dialog);
 const handle={dialog,body,bookingId,active:()=>current===handle&&dialog.open};
 current=handle;
 dialog.addEventListener('close',()=>{dialog.remove();if(current===handle)current=null;if(trigger?.isConnected)trigger.focus({preventScroll:true});},{once:true});
 dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}});
 try{dialog.showModal();close.focus({preventScroll:true});}catch{dialog.remove();if(current===handle)current=null;return null;}
 return handle;
}
const clean=x=>typeof x==='string'&&x.trim()?x.trim():'';
export function profileFields(data){
 const location=[data.city,data.district,data.state].map(clean).filter(Boolean).filter((x,i,a)=>a.indexOf(x)===i).join(', ');
 const genders={female:'Female',male:'Male',other:'Other'};
 const month=clean(data.member_since);let since='';
 if(/^\d{4}-(0[1-9]|1[0-2])$/.test(month))since=new Intl.DateTimeFormat('en-IN',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(month+'-01T00:00:00Z'));
 return [
  ['id','Sathivo ID',clean(data.safety_id)||'Not available'],
  ['pin','Location',location||'Not shared'],
  ['user','Gender',genders[data.gender]||'Not shared'],
  ['shield','Age declaration',data.adult_declared===true?'18+ declared':'Not confirmed'],
  ['calendar','Member since',since||'Not available'],
  ['check','Email',data.email_verified===true?'Verified':'Not verified']
 ];
}
async function loadPhoto(client,data,avatar,handle){
 const path=clean(data.photo_path);
 let src=avatarAsset(path);
 if(!src&&/^[0-9a-f-]{36}\/avatar\.webp$/i.test(path)&&['profile-photos','listing-photos'].includes(data.photo_bucket)){
  try{const r=await client.storage.from(data.photo_bucket).createSignedUrl(path,60);if(!r.error)src=r.data?.signedUrl;}catch{}
 }
 if(!src||!handle.active())return;
 const image=el('img');image.alt='';image.decoding='async';image.referrerPolicy='no-referrer';
 image.onload=()=>{if(handle.active())avatar.replaceChildren(image);};
 image.src=src;
}
function status(body,text){const p=el('p',text,'rcp-status');p.setAttribute('role','status');body.replaceChildren(p);return p;}
async function openCustomer(client,booking,trigger){
 const m=modal('Customer Profile',booking.id,trigger);if(!m)return;
 status(m.body,'Loading profile…');
 try{
  const {data,error}=await client.rpc('sathivo_request_customer_profile',{p_booking_id:booking.id});
  if(!m.active())return;
  if(error)throw error;
  if(!data){status(m.body,'This profile is no longer available for this request.');return;}
  const identity=el('div',undefined,'rcp-identity'),name=clean(data.display_name)||'Sathivo member',avatar=el('span',name.slice(0,1).toUpperCase(),'rcp-avatar');
  identity.append(avatar,el('h3',name),el('p','Sathivo Member'));
  const info=el('dl',undefined,'rcp-info');
  for(const [symbol,label,value] of profileFields(data)){
   const row=el('div',undefined,'rcp-row'),text=el('div');text.append(el('dt',label),el('dd',value));row.append(icon(symbol),text);info.append(row);
  }
  const privacy=el('p','Personal contact details and exact home address are kept private.','rcp-note');
  m.body.replaceChildren(identity,info,privacy);
  void loadPhoto(client,data,avatar,m);
 }catch{if(m.active()){status(m.body,'Could not load the profile. Please try again.');m.body.append(control('Retry','rcp-secondary',()=>{m.dialog.close();void openCustomer(client,booking,trigger);}));}}
}
async function openShare(client,booking,trigger){
 const m=modal('Share Profile Details',booking.id,trigger);if(!m)return;
 status(m.body,'Loading sharing preference…');
 try{
  const r=await client.rpc('sathivo_request_profile_share',{p_booking_id:booking.id,p_share:null});
  if(!m.active())return;if(r.error)throw r.error;
  if(r.data?.visible!==true){status(m.body,'This request is no longer pending.');return;}
  let shared=r.data.shared===true;
  const p=el('p','You can optionally share your profile photo, declared gender and selected city, district and state with the recipient of this request. Your exact address, phone number and email address stay private.','rcp-share-copy');
  const b=control('','rcp-secondary',async()=>{
   b.disabled=true;feedback.textContent='Saving…';
   try{const result=await client.rpc('sathivo_request_profile_share',{p_booking_id:booking.id,p_share:!shared});
    if(!m.active())return;
    if(result.error||result.data?.visible!==true)throw Error('Unavailable');
    shared=result.data.shared===true;paint();feedback.textContent='Preference saved.';
   }catch{if(m.active())feedback.textContent='Could not save. Close and reopen to check the current setting.';}
   finally{if(m.active())b.disabled=false;}
  });
  const label=el('p',undefined,'rcp-share-state'),feedback=el('p',undefined,'rcp-status');feedback.setAttribute('role','status');
  function paint(){label.textContent=shared?'Sharing on':'Sharing off';b.textContent=shared?'Stop sharing':'Allow sharing';}
  paint();m.body.replaceChildren(p,label,b,feedback);
 }catch{if(m.active())status(m.body,'Could not load your sharing preference. Please try again.');}
}
function link(label,symbol,callback){
 const b=control(undefined,'request-profile-link',()=>void callback(b));b.append(icon(symbol),el('span',label),icon('arrow'));return b;
}
export function createCustomerProfileButton(client,booking){return link('View Profile','user',b=>openCustomer(client,booking,b));}
export function createRequestProfileShareButton(client,booking){return link('Share profile details','shield',b=>openShare(client,booking,b));}
