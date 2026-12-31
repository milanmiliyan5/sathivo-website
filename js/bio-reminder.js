import {needsBioPrompt} from './bio-guidance.js?v=20261231-brief-1';
import {classifyBio} from './bio-moderation.js?v=20261229-1';

const week=7*24*60*60*1000;
let timer;

export function cancelBioReminder(){
  clearTimeout(timer);
  const dialog=document.getElementById('bio-reminder');
  if(dialog?.open)dialog.close();
}

export function scheduleBioReminder(uid,profile,isCurrent){
  cancelBioReminder();
  if(!uid||!needsBioPrompt(profile)||classifyBio(profile.bio)!=='allow')return;
  const dialog=document.getElementById('bio-reminder');
  if(!dialog?.showModal)return;
  // The existing safety notice runs first. Never queue a second modal behind it.
  const key='sathivo.bio-tip.v1:'+uid;
  timer=setTimeout(()=>{
    if(!isCurrent()||document.hidden||document.fullscreenElement||
      document.querySelector('dialog[open], .mobile-header-menu[open], form[aria-busy="true"]')||
      [...document.querySelectorAll('[aria-modal="true"]')].some(el=>el.getClientRects().length)||
      document.activeElement?.matches('input,textarea,select,[contenteditable="true"]'))return;
    try{
      const last=Number(localStorage.getItem(key));
      if(last>0&&Date.now()-last<week)return;
      dialog.showModal();
      localStorage.setItem(key,String(Date.now()));
    }catch{
      // Storage and optional prompts must never interrupt account navigation.
      if(dialog.open)dialog.close();
    }
  },3500);
}

if(typeof window!=='undefined')window.addEventListener('pagehide',cancelBioReminder);
