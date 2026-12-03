import {getSathivoClient} from './supabase-client.js?v=20261025-polish-1';
const panel=document.getElementById('support-recognition');
if(panel){
 const choice=document.getElementById('support-recognition-choice'),save=document.getElementById('support-recognition-save'),status=document.getElementById('support-recognition-status');
 const allowed=['anonymous','named','hidden'];let client,userId;
 const init=async()=>{
  try{
   client=await getSathivoClient();
   const auth=await client.auth.getUser();
   if(auth.error||!auth.data.user)return;
   userId=auth.data.user.id;
   const {data,error}=await client.from('contribution_recognition_preferences').select('visibility').eq('user_id',userId).maybeSingle();
   if(error)throw error;
   choice.value=allowed.includes(data?.visibility)?data.visibility:'anonymous';
   panel.hidden=false;choice.disabled=false;save.disabled=false;
  }catch{/* Payment flow stays independent. */}
 };
 save.addEventListener('click',async()=>{
  if(!userId||!allowed.includes(choice.value))return;
  const value=choice.value;save.disabled=true;choice.disabled=true;status.textContent='Saving…';
  try{
   const {error}=await client.from('contribution_recognition_preferences').upsert({user_id:userId,visibility:value},{onConflict:'user_id'});
   if(error)throw error;
   try{localStorage.setItem('sathivo.support-headline.changed.v1',String(Date.now()));}catch{}
   status.textContent='Preference saved. It applies to the community support headline.';
  }catch{status.textContent='Could not save. Please try again.';}
  finally{choice.disabled=false;save.disabled=false;}
 });
 void init();
}
