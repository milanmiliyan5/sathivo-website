import {getSathivoClient} from './supabase-client.js?v=20261025-polish-1';
const panel=document.getElementById('private-invite-sharing'),button=document.getElementById('private-invite-share-toggle'),status=document.getElementById('private-invite-share-status');
const screen=document.querySelector('[data-account-screen="privacy"]');
let shared=false,client,busy=false,uid=null,sequence=0;
function hide(){sequence++;uid=null;shared=false;panel.hidden=true;button.disabled=true;button.setAttribute('aria-checked','false');status.textContent='';}
function render(data){shared=data.shared===true;button.setAttribute('aria-checked',String(shared));status.textContent='';panel.hidden=false;}
async function load(){
 if(screen.hidden||document.hidden||busy)return;
 const current=++sequence;button.disabled=true;panel.hidden=true;uid=null;
 try{
  client=client||await getSathivoClient();const {data,error}=await client.auth.getSession();const owner=data?.session?.user?.id;
  if(current!==sequence||screen.hidden||error||!owner)return;
  const r=await client.rpc('sathivo_test_invite_sharing',{p_share:null});
  if(current!==sequence||screen.hidden||r.error||r.data?.visible!==true)return;
  uid=owner;render(r.data);button.disabled=false;
 }catch{if(current===sequence)hide();}
}
button.onclick=async()=>{
 if(busy||!uid||screen.hidden||button.disabled)return;
 busy=true;button.disabled=true;status.textContent='';const current=sequence,owner=uid,wanted=!shared;
 try{
  const {data}=await client.auth.getSession();
  if(current!==sequence||data?.session?.user?.id!==owner){if(current===sequence)hide();return;}
  const r=await client.rpc('sathivo_test_invite_sharing',{p_share:wanted});
  if(current!==sequence)return;
  if(r.error||r.data?.visible!==true)throw Error('Consent unavailable');
  render(r.data);status.textContent=shared?'Sharing enabled.':'Sharing off.';
 }catch{if(current===sequence)status.textContent='Could not update. Please reopen Privacy & Safety to retry.';}
 finally{busy=false;if(current===sequence&&uid===owner)button.disabled=false;else if(!screen.hidden)void load();}
};
new MutationObserver(()=>{if(screen.hidden)hide();else void load();}).observe(screen,{attributes:true,attributeFilter:['hidden']});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void load();});
(async()=>{try{client=await getSathivoClient();client.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT')hide();else if(event==='SIGNED_IN')setTimeout(()=>void load(),0);});if(!screen.hidden)void load();}catch{hide();}})();
