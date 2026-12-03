import {getSathivoClient} from './supabase-client.js?v=20261025-polish-1';
const panel=document.getElementById('support-recognition');
if(panel){
 const choice=document.getElementById('support-recognition-choice'),hide=document.getElementById('support-recognition-hide'),status=document.getElementById('support-recognition-status');
 const allowed=['anonymous','named','hidden'];
 let client,userId,visibility='anonymous',saving=false;
 function render(){
  choice.checked=visibility==='named';
  choice.disabled=!userId||saving;
  hide.disabled=!userId||saving;
  hide.textContent=visibility==='hidden'?'Show anonymously instead':'Hide my contributions completely';
 }
 function message(){
  return visibility==='named'?'Your name and amount may appear after payment verification.':visibility==='hidden'?'Your contributions are hidden from the headline.':'Your contributions may appear anonymously.';
 }
 async function save(value){
  if(!userId||saving||!allowed.includes(value))return;
  const previous=visibility;
  saving=true;visibility=value;render();status.textContent='Saving preference…';
  try{
   const {error}=await client.from('contribution_recognition_preferences').upsert({user_id:userId,visibility:value},{onConflict:'user_id'});
   if(error)throw error;
   try{localStorage.setItem('sathivo.support-headline.changed.v1',String(Date.now()));}catch{}
   status.textContent=message();
  }catch{visibility=previous;status.textContent='Could not save this preference. Please try again.';}
  finally{saving=false;render();}
 }
 async function init(){
  try{
   client=await getSathivoClient();
   const auth=await client.auth.getUser();
   if(auth.error||!auth.data.user){status.textContent='Sign in to choose your headline preference.';return;}
   const uid=auth.data.user.id;
   const {data,error}=await client.from('contribution_recognition_preferences').select('visibility').eq('user_id',uid).maybeSingle();
   if(error)throw error;
   userId=uid;visibility=allowed.includes(data?.visibility)?data.visibility:'anonymous';
   render();status.textContent=message();
  }catch{status.textContent='Headline preference unavailable. You can still contribute.';}
 }
 choice.addEventListener('change',()=>void save(choice.checked?'named':'anonymous'));
 hide.addEventListener('click',()=>void save(visibility==='hidden'?'anonymous':'hidden'));
 render();void init();
}
