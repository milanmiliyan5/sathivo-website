import {getSathivoClient} from './supabase-client.js?v=20261228-session-1';

// Website homepage only. The server holds a fixed snapshot of legacy supporters.
// An explicit preference (including anonymous or hidden) permanently suppresses this campaign.
let client, activeId=null, generation=0, timer=null, dialog=null, shownFor=null,checkedFor=null,checking=false;
function closePrompt(){
 if(dialog){const d=dialog;dialog=null;if(d.open)d.close();d.remove();}
}
function reset(id){
 if(id===activeId)return;
 activeId=id;generation++;shownFor=null;checkedFor=null;
 if(timer!==null){clearTimeout(timer);timer=null;}
 closePrompt();
 if(id)schedule(id,generation,4500);
}
function schedule(id,token,delay){
 if(timer!==null)clearTimeout(timer);
 timer=null;
 if(document.hidden||!id||checkedFor===id||shownFor===id)return;
 timer=setTimeout(()=>{timer=null;void attempt(id,token);},delay);
}
function safe(){
 return !document.hidden&&!document.querySelector('dialog[open]')&&
 !document.body.classList.contains('modal-open')&&!document.body.classList.contains('auth-pending')&&
 !document.querySelector('.mobile-header-menu[open],form[aria-busy="true"]')&&
 !document.activeElement?.matches('input,textarea,select,[contenteditable]');
}
async function attempt(id,token){
 if(token!==generation||id!==activeId||shownFor===id||checkedFor===id||document.hidden)return;
 if(checking||!safe()){schedule(id,token,2000);return;}
 checking=true;
 try{
  const {data,error}=await client.from('contribution_legacy_recognition_prompt').select('user_id').eq('user_id',id).maybeSingle();
  if(error||token!==generation||id!==activeId)return;
  if(!data){checkedFor=id;return;}
  if(!safe()){schedule(id,token,2000);return;}
  show(id,token);
 }catch{/* No popup when eligibility cannot be confirmed. */}finally{checking=false;}
}
function show(id,token){
 const d=document.createElement('dialog');
 if(typeof d.showModal!=='function')return;
 d.className='legacy-support-prompt';
 d.setAttribute('aria-labelledby','legacy-support-title');
 d.setAttribute('aria-describedby','legacy-support-copy');
 d.innerHTML='<h2 id="legacy-support-title"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 5.8a5 5 0 0 0-7.1 0L12 7.5l-1.7-1.7a5 5 0 0 0-7.1 7.1L12 20l8.8-7.1a5 5 0 0 0 0-7.1Z"/></svg>Thank you for your support!</h2><p id="legacy-support-copy">Can we display your name and contribution amount on Sathivo’s homepage?</p><div class="legacy-support-actions"><button type="button" data-choice="anonymous" autofocus>Stay anonymous</button><button type="button" data-choice="named">Yes, allow</button></div><p class="legacy-support-status" role="status" hidden></p>';
 const previous=document.activeElement;
 const buttons=[...d.querySelectorAll('button')],status=d.querySelector('[role="status"]');
 let busy=false;
 // Escape dismisses for this page only, without inventing a consent response.
 d.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
 d.addEventListener('close',()=>{if(dialog===d)dialog=null;d.remove();if(previous?.isConnected)previous.focus({preventScroll:true});},{once:true});
 for(const button of buttons)button.addEventListener('click',async()=>{
  if(busy||token!==generation||id!==activeId)return;
  const value=button.dataset.choice;
  if(value!=='named'&&value!=='anonymous')return;
  busy=true;buttons.forEach(b=>b.disabled=true);status.hidden=true;
  try{
   const {data:auth,error:authError}=await client.auth.getUser();
   if(authError||auth?.user?.id!==id||token!==generation||id!==activeId)throw Error('Session changed');
   // Never overwrite a preference saved in another tab or on the contribution page.
   const {error}=await client.from('contribution_recognition_preferences').upsert({user_id:id,visibility:value},{onConflict:'user_id',ignoreDuplicates:true});
   if(error)throw error;
   const {data:saved,error:readError}=await client.from('contribution_recognition_preferences').select('visibility').eq('user_id',id).maybeSingle();
   if(readError||!saved)throw Error('Preference not confirmed');
   if(d.open)d.close();
   try{localStorage.setItem('sathivo.support-headline.changed.v1',String(Date.now()));}catch{}
   document.dispatchEvent(new Event('sathivo:recognition-changed'));
  }catch{
   if(d.isConnected){status.textContent='Could not save. Please try again.';status.hidden=false;buttons.forEach(b=>b.disabled=false);}
  }finally{busy=false;}
 });
 document.body.append(d);
 try{d.showModal();dialog=d;shownFor=id;}catch{d.remove();}
}
async function init(){
 try{
  client=await getSathivoClient();
  client.auth.onAuthStateChange((_event,session)=>{reset(session?.user?.id||null);});
  const {data,error}=await client.auth.getSession();
  if(!error)reset(data?.session?.user?.id||null);
  document.addEventListener('visibilitychange',()=>{
   if(document.hidden){if(timer!==null)clearTimeout(timer);timer=null;}
   else if(activeId&&!dialog)schedule(activeId,generation,1000);
  });
 }catch{}
}
if(typeof document!=='undefined'&&typeof location!=='undefined'&&/\/(?:index\.html)?$/.test(location.pathname))void init();
