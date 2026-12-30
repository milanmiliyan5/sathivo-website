// Display is owner-only. No profile/listing row, shared link, or cache contains this value.
export function ageOn(value,today){
 if(!/^\d{4}-\d\d-\d\d$/.test(value)||value<'1900-01-01'||value>today)return null;
 const d=new Date(value+'T00:00:00Z');
 if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==value)return null;
 return Number(today.slice(0,4))-Number(value.slice(0,4))-Number(today.slice(5)<value.slice(5));
}

const byId=id=>document.getElementById(id);
const prefix='sathivo.web-age-preview.dismissed.v1';
const showAge=state=>state?.enabled===true&&Number.isInteger(state.years)&&state.years>=18;
function node(tag,cls,text){
 const item=document.createElement(tag);
 item.className=cls;
 if(text!==undefined)item.textContent=text;
 return item;
}

export function clearNames(){
 for(const line of document.querySelectorAll('.st-age-line')){
  const link=line.querySelector('.companion-profile-link');
  if(link)line.replaceWith(link);
 }
 document.querySelectorAll('.st-age-number').forEach(n=>n.remove());
 const status=byId('public-preview-status');
 if(status?.textContent===previewLabel)status.textContent='This is how your card appears to others on Explore.';
}
const previewLabel='Only you can see the age in this preview.';
export function renderNames(state){
 if(!showAge(state)||!state.listing)return;
 const list=byId('results'),detail=byId('detail');
 for(const root of [list,detail]){
  if(!root)continue;
  for(const favorite of root.querySelectorAll('[data-favorite-id]')){
   if(favorite.dataset.favoriteId!==state.listing)continue;
   const heading=favorite.closest('.card-heading-row,.detail-title-row')?.querySelector('h2,h1');
   if(!heading||heading.querySelector('.st-age-number'))continue;
   const number=node('span','st-age-number',String(state.years));
   number.setAttribute('aria-label','Age '+state.years+', private preview');
   const link=heading.querySelector('a.companion-profile-link');
   if(link){
    const line=node('span','st-age-line');
    link.replaceWith(line);
    line.append(link,number);
    const status=byId('public-preview-status');
    if(status)status.textContent=previewLabel;
   }else if(heading.tagName==='H1'&&heading.firstChild){
    number.textContent=' '+state.years;
    heading.firstChild.after(number);
   }
  }
 }
}

export function ageDialog(state,save){
 const existing=Number.isInteger(state.years);
 const d=node('dialog','st-age');
 d.setAttribute('aria-labelledby','st-age-title');
 d.setAttribute('aria-describedby','st-age-note');
 d.innerHTML=`<form class="st-age-form" autocomplete="off">
  <div class="st-age-overline">PRIVATE PREVIEW</div>
  <h2 class="st-age-title" id="st-age-title"></h2>
  <p class="st-age-note" id="st-age-note">Only you can see this test. Your date of birth stays private.</p>
  <output class="st-age-count" aria-live="polite"></output>
  <label class="st-age-check"><input type="checkbox"> Preview age next to my name</label>
  <p class="st-age-note">Your date of birth is saved once. Contact support for corrections.</p>
  <p class="st-age-error" role="alert"></p>
  <button class="st-age-save" type="submit">Save &amp; Continue</button>
  <button class="st-age-later" type="button"></button>
 </form>`;
 const form=d.querySelector('form'),count=d.querySelector('output'),check=d.querySelector('input[type=checkbox]');
 const submit=d.querySelector('.st-age-save'),later=d.querySelector('.st-age-later'),error=d.querySelector('[role=alert]');
 d.querySelector('h2').textContent=existing?'Age visibility':'Add your date of birth';
 check.checked=state.enabled===true;
 later.textContent=existing?'Cancel':'Maybe later';
 let date,busy=false;
 if(existing)count.textContent='Your age: '+state.years;
 else{
  const label=node('label','','Date of birth');
  date=node('input','st-age-date');date.type='date';date.required=true;date.autocomplete='off';
  date.min='1900-01-01';date.max=state.today;
  label.append(date);count.before(label);
  const sync=()=>{
   const years=ageOn(date.value,state.today);
   error.textContent='';
   count.textContent=years===null?'Enter a valid date of birth.':years<18?'You must be 18 or older.':'Your age: '+years;
   if(!date.value)count.textContent='Your age will appear here.';
   submit.disabled=busy||years===null||years<18;
  };
  date.oninput=sync;date.onchange=sync;sync();
 }
 function close(){if(!busy)d.close();}
 later.onclick=close;
 d.oncancel=event=>{if(busy)event.preventDefault()};
 d.addEventListener('close',()=>{if(date)date.value='';d.remove();},{once:true});
 form.onsubmit=async event=>{
  event.preventDefault();
  if(busy||submit.disabled||!d.open)return;
  const value=date?.value??null;
  if(!existing&&(ageOn(value,state.today)??0)<18)return;
  busy=true;submit.disabled=check.disabled=later.disabled=true;
  if(date)date.disabled=true;
  submit.textContent='Saving…';error.textContent='';
  try{
   const reply=await save(value,check.checked);
   if(reply==='locked')error.textContent='Already saved. Refresh to see your age.';
   else if(reply==='invalid_date')error.textContent='Enter a valid birth date for an adult.';
   else if(reply)throw Error();
   else if(d.open)d.close();
  }catch{error.textContent='Could not confirm your changes. Refresh and try again.';}
  finally{
   busy=false;submit.disabled=check.disabled=later.disabled=false;
   if(date)date.disabled=false;
   submit.textContent='Save & Continue';
  }
 };
 return d;
}

export function mountPreview(client,owner){
 let closed=false,state,dialog,timer,revision=0,lastRead=0,dayTimer;
 const sheet=node('link','');sheet.rel='stylesheet';sheet.href=new URL('../age-preview.css?v=20261230-1',import.meta.url).href;
 document.head.append(sheet);
 const rows=[];
 function controls(){
  for(const item of rows)item.remove();
  rows.length=0;
  for(const id of ['profile-panel-personal','profile-panel-privacy']){
   const panel=byId(id);
   if(!panel)continue;
   const item=node('div','st-age-row');
   const registered=Number.isInteger(state.years);
   const info=registered?'Age '+state.years+' · '+(state.enabled?'Preview on':'Hidden'):'Age · Private preview';
   const button=node('button','st-age-settings',registered?'Manage':'Add date of birth');
   button.type='button';button.onclick=open;
   item.append(node('span','',info),button);
   if(showAge(state)&&state.listing){
    const view=node('a','','View my profile with age →');
    view.href='companion.html?id='+encodeURIComponent(state.listing);
    item.append(view);
   }
   if(id==='profile-panel-personal'&&byId('display_name'))byId('display_name').after(item);
   else panel.append(item);
   rows.push(item);
  }
 }
 const observer=new MutationObserver(()=>{if(!closed)renderNames(state);});
 for(const id of ['results','detail']){
  const root=byId(id);if(root)observer.observe(root,{childList:true,subtree:true});
 }
 function open(){
  if(closed||dialog?.open||!state||document.querySelector('dialog[open],.incoming-video-alert'))return;
  clearTimeout(timer);
  const d=dialog=ageDialog(state,(value,enabled)=>request({p_birth_date:value,p_enabled:enabled}));
  const urgent=new MutationObserver(()=>{if(d.open&&document.querySelector('.incoming-video-alert'))d.close();});
  d.addEventListener('close',()=>{urgent.disconnect();if(dialog===d)dialog=null;},{once:true});
  document.body.append(d);
  try{d.showModal();urgent.observe(document.body,{childList:true});}
  catch{d.remove();dialog=null;return;}
  if(!Number.isInteger(state.years))try{localStorage.setItem(prefix,'1');}catch{}
 }
 function promptOnce(){
  const personal=byId('profile-panel-personal');
  const explore=byId('filters')&&!new URLSearchParams(location.search).has('saved');
  if(!personal&&!explore)return;
  const manual=personal&&location.hash==='#age-preview';
  if(!manual){
   if(state.years!=null||location.hash)return;
   try{if(localStorage.getItem(prefix)==='1')return;}catch{}
  }
  let attempts=0;
  function ready(){
   if(closed||!state||dialog?.open)return;
   if(document.hidden||byId('fields')?.disabled||document.activeElement?.matches('input,textarea,select,[contenteditable]')||
      document.querySelector('dialog[open],.incoming-video-alert,.sathivo-launch-screen,#directory-filters[open],.mobile-header-menu[open]')){
    if(++attempts<12)timer=setTimeout(ready,1500);
    return;
   }
   if(manual||state.years==null)open();
  }
  timer=setTimeout(ready,manual?350:6500);
 }
 async function request(args={}){
  const seq=++revision;
  const user=(await client.auth.getSession()).data?.session?.user?.id;
  if(closed||seq!==revision||user!==owner)throw Error();
  const {data,error}=await client.rpc('web_age_preview_v1',args);
  if(closed||seq!==revision||error||!data)throw Error();
  if(data.issue)return data.issue;
  const first=!state;
  state=data;lastRead=Date.now();
  clearNames();renderNames(state);controls();
  if(first)promptOnce();
  clearTimeout(dayTimer);
  const midnight=Date.parse(state.today+'T00:00:00+05:30')+86400000;
  dayTimer=setTimeout(()=>refresh(true),Math.min(86400000,Math.max(60000,midnight-Date.now()+500)));
 }
 function refresh(force=false){
  if(closed||document.hidden||dialog?.open||(!force&&Date.now()-lastRead<1500))return;
  void request().catch(()=>{
   if(!closed){clearNames();state=null;for(const item of rows)item.remove();}
  });
 }
 const foreground=()=>refresh();
 document.addEventListener('visibilitychange',foreground);
 window.addEventListener('focus',foreground);
 refresh(true);
 return ()=>{
  closed=true;revision++;clearTimeout(timer);clearTimeout(dayTimer);
  document.removeEventListener('visibilitychange',foreground);
  window.removeEventListener('focus',foreground);
  observer.disconnect();
  if(dialog?.open)dialog.close();
  clearNames();for(const item of rows)item.remove();
  sheet.remove();state=null;
 };
}
