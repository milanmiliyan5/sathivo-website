import {ageOn} from './age-date.js?v=20261230-2';

const byId=id=>document.getElementById(id);
const showAge=state=>state?.enabled===true&&Number.isInteger(state.years)&&state.years>=18;
function node(tag,cls,text){
 const item=document.createElement(tag);
 item.className=cls;
 if(text!==undefined)item.textContent=text;
 return item;
}

export function ageDialog(state,save,defer=()=>{}){
 const existing=Number.isInteger(state.years);
 const d=node('dialog','st-age');
 d.setAttribute('aria-labelledby','st-age-title');
 d.setAttribute('aria-describedby','st-age-note');
 d.innerHTML=`<form class="st-age-form" autocomplete="off">
  <div class="st-age-overline">PROFILE PRIVACY</div>
  <h2 class="st-age-title" id="st-age-title"></h2>
  <p class="st-age-note" id="st-age-note">We keep your date of birth private. Only your age in years can appear on your profile.</p>
  <output class="st-age-count" aria-live="polite"></output>
  <label class="st-age-check"><input type="checkbox"> Show my age on my public profile</label>
  <p class="st-age-note">You can hide your age at any time. Once saved, your birth date can only be corrected through <a href="support.html">Support</a>.</p>
  <p class="st-age-error" role="alert"></p>
  <button class="st-age-save" type="submit">Save &amp; Continue</button>
  <button class="st-age-later" type="button"></button>
 </form>`;
 const form=d.querySelector('form'),count=d.querySelector('output'),check=d.querySelector('input[type=checkbox]');
 const submit=d.querySelector('.st-age-save'),later=d.querySelector('.st-age-later'),error=d.querySelector('[role=alert]');
 d.querySelector('h2').textContent=existing?'Age visibility':'Add your date of birth';
 check.checked=state.enabled===true;
 const customer=state.companion===false;
 if(customer){
  d.querySelector('#st-age-note').textContent='Your date of birth is private. Age display applies only to public companion profiles.';
  if(!state.enabled){check.closest('label').remove();submit.remove();}
 }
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
 function close(){if(!busy){if(!existing)defer();d.close();}}
 later.onclick=close;
 d.oncancel=event=>{event.preventDefault();close();};
 d.addEventListener('close',()=>{if(date)date.value='';d.remove();},{once:true});
 form.onsubmit=async event=>{
  event.preventDefault();
  if(busy||submit.disabled||!d.open)return;
  if(customer&&check.checked){close();return;}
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

export function mountSettings(client,owner){
 let closed=false,state,dialog,timer,revision=0,lastRead=0,dayTimer,offered=false;
 const rows=[];
 const profile=byId('profile-panel-personal');
 function removeControls(){
  for(const item of rows)item.remove();
  rows.length=0;
 }
 function controls(){
  removeControls();
  if(!profile||!state)return;
  for(const id of ['profile-panel-personal','profile-panel-privacy']){
   const panel=byId(id);
   if(!panel)continue;
   const item=node('div','st-age-row');
   const registered=Number.isInteger(state.years);
   const info=registered?'Age '+state.years+' · '+(state.enabled?'Show on public profile':'Hidden'):'Age · Optional';
   const button=node('button','st-age-settings',registered?'Manage':'Add date of birth');
   button.type='button';button.onclick=open;
   item.append(node('span','',info),button);
   if(showAge(state)&&state.listing&&state.companion){
    const view=node('a','','View my profile with age →');
    view.href='companion.html?id='+encodeURIComponent(state.listing);
    item.append(view);
   }
   if(id==='profile-panel-personal'&&byId('display_name'))byId('display_name').after(item);
   else panel.append(item);
   rows.push(item);
  }
 }
 function open(){
  if(closed||dialog?.open||!state||document.querySelector('dialog[open],.incoming-video-alert'))return;
  clearTimeout(timer);
  const d=dialog=ageDialog(state,(value,enabled)=>request({p_birth_date:value,p_enabled:enabled}),
   ()=>{if(state?.prompt)void request({p_defer:true}).catch(()=>{});});
  const urgent=new MutationObserver(()=>{if(d.open&&document.querySelector('.incoming-video-alert'))d.close();});
  d.addEventListener('close',()=>{urgent.disconnect();if(dialog===d)dialog=null;},{once:true});
  document.body.append(d);
  try{d.showModal();urgent.observe(document.body,{childList:true});}
  catch{d.remove();dialog=null;}
 }
 function promptOnce(){
  if(offered||!state)return;
  const manual=profile&&['#age','#age-preview'].includes(location.hash);
  if(!manual&&(!state.prompt||location.hash||new URLSearchParams(location.search).has('saved')))return;
  offered=true;
  let attempts=0;
  function ready(){
   if(closed||!state||dialog?.open||(!manual&&!state.prompt))return;
   if(document.hidden||byId('fields')?.disabled||document.activeElement?.matches('input,textarea,select,[contenteditable]')||
      document.querySelector('dialog[open],[aria-modal="true"],.incoming-video-alert,.sathivo-launch-screen,#directory-filters[open],.mobile-header-menu[open]')){
    if(++attempts<18)timer=setTimeout(ready,1500);
    return;
   }
   open();
  }
  timer=setTimeout(ready,manual?350:8500);
 }
 async function request(args={}){
  const seq=++revision;
  const user=(await client.auth.getSession()).data?.session?.user?.id;
  if(closed||seq!==revision||user!==owner)throw Error();
  const {data,error}=await client.rpc('my_web_age_v1',args);
  if(closed||seq!==revision||error)throw Error();
  if(!data){
   state=null;removeControls();
   if(Object.keys(args).length)throw Error();
   return;
  }
  if(data.issue)return data.issue;
  state=data;lastRead=Date.now();
  controls();promptOnce();
  if('p_enabled' in args){
   window.dispatchEvent(new Event('sathivo-age-changed'));
   try{
    const channel=new BroadcastChannel('sathivo.age.v1');
    channel.postMessage('refresh');channel.close();
   }catch{/* Other tabs refresh when they regain focus. */}
  }
  clearTimeout(dayTimer);
  const midnight=Date.parse(state.today+'T00:00:00+05:30')+86400000;
  dayTimer=setTimeout(()=>refresh(true),Math.min(86400000,Math.max(60000,midnight-Date.now()+500)));
 }
 function refresh(force=false){
  if(closed||document.hidden||dialog?.open||(!force&&Date.now()-lastRead<15000))return;
  void request().catch(()=>{if(!closed){state=null;removeControls();}});
 }
 const foreground=()=>refresh();
 const updated=()=>refresh(true);
 document.addEventListener('visibilitychange',foreground);
 document.addEventListener('sathivo-age-profile-ready',updated);
 window.addEventListener('focus',foreground);
 refresh(true);
 return ()=>{
  closed=true;revision++;clearTimeout(timer);clearTimeout(dayTimer);
  document.removeEventListener('visibilitychange',foreground);
  document.removeEventListener('sathivo-age-profile-ready',updated);
  window.removeEventListener('focus',foreground);
  if(dialog?.open)dialog.close();
  removeControls();state=null;
 };
}
