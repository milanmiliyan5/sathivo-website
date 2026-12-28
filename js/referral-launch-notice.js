import {getSathivoClient} from './supabase-client.js?v=20261228-session-1';
import {canShowActivityAnnouncement} from './activity-update-announcement-policy.js?v=20261122-1';
export const REFERRAL_NOTICE_TITLE='Invite & Earn is now live!';
export const REFERRAL_NOTICE_LINK='referrals.html';
let timer=null,working=false,dialog=null,disposed=false,retries=0;
const safe=()=>canShowActivityAnnouncement(document,location)&&typeof HTMLDialogElement!=='undefined';
function schedule(ms=5000){if(disposed||timer!==null)return;timer=setTimeout(()=>{timer=null;void check()},ms);}
function retry(){if(retries++<25)schedule(2500);}
function createPopup(){
 const d=document.createElement('dialog');d.className='referral-launch-dialog';d.setAttribute('aria-labelledby','referral-launch-title');d.setAttribute('aria-describedby','referral-launch-desc');
 d.innerHTML='<button type="button" class="rln-close" aria-label="Close announcement">×</button><div class="rln-art" aria-hidden="true"><svg viewBox="0 0 150 130"><circle cx="75" cy="65" r="59" fill="#f8eaf1"/><circle cx="75" cy="65" r="46" fill="#f1dce7"/><rect x="37" y="56" width="76" height="51" rx="8" fill="#6b2146"/><rect x="32" y="45" width="86" height="18" rx="5" fill="#913c65"/><rect x="68" y="45" width="14" height="62" fill="#f4d38b"/><path d="M75 45C41 44 44 12 61 26L75 45C109 44 106 12 89 26Z" fill="none" stroke="#d6a550" stroke-width="6" stroke-linejoin="round"/><path d="M15 35v10m-5-5h10m115 42v10m-5-5h10M119 16v10m-5-5h10" stroke="#c49a4e" stroke-width="2" stroke-linecap="round"/></svg></div><span class="rln-kicker">INTRODUCING INVITE &amp; EARN</span><h2 id="referral-launch-title">Good friendships.<br>Great rewards.</h2><p id="referral-launch-desc">Invite your female friends to Sathivo and earn up to</p><strong class="rln-reward">₹100</strong><div class="rln-breakdown"><div><span>Each approved referral</span><strong>₹25</strong></div><div><span>Complete 3 referrals</span><strong>+ ₹25</strong></div></div><a class="rln-cta" href="referrals.html">Start Inviting</a><button type="button" class="rln-later">Maybe Later</button><small>Eligibility and manual approval apply.</small>';
 const previous=document.activeElement;
 for(const b of d.querySelectorAll('.rln-close,.rln-later'))b.onclick=()=>d.close();
 d.addEventListener('close',()=>{d.remove();if(dialog===d)dialog=null;if(previous?.isConnected)previous.focus({preventScroll:true});},{once:true});
 return d;
}
async function check(){
 if(disposed||working||dialog?.open)return;
 if(!safe()){retry();return;}
 working=true;
 try{
  const client=await getSathivoClient();
  const {data:session}=await client.auth.getSession();if(!session?.session?.user)return;
  const {data:auth,error:authError}=await client.auth.getUser();const user=auth?.user;if(authError||!user)return;
  const {data:notice,error}=await client.from('notifications').select('id').eq('user_id',user.id).eq('kind','system').eq('title',REFERRAL_NOTICE_TITLE).eq('link',REFERRAL_NOTICE_LINK).is('read_at',null).limit(1).maybeSingle();
  if(error||!notice)return;
  const [gate,campaign]=await Promise.all([client.rpc('sathivo_referral_access'),client.rpc('sathivo_referral_open')]);
  if(gate.error||gate.data?.eligible!==true||gate.data?.preview===true||campaign.error||campaign.data!==true)return;
  if(!safe()){retry();return;}
  // Opening the announcement counts as reading the same notification. Atomic claim
  // prevents repeat popups across tabs/devices without affecting any other notice.
  const {data:claimed,error:claimError}=await client.from('notifications').update({read_at:new Date().toISOString()}).eq('id',notice.id).eq('user_id',user.id).eq('title',REFERRAL_NOTICE_TITLE).eq('link',REFERRAL_NOTICE_LINK).is('read_at',null).select('id');
  if(claimError||!claimed?.length)return;
  if(disposed)return;
  dialog=createPopup();document.body.append(dialog);try{dialog.showModal()}catch{dialog.remove();dialog=null;}
 }catch{/* Never show an unverified launch notice. */}finally{working=false;}
}
if(typeof document!=='undefined'){
 schedule();document.addEventListener('visibilitychange',()=>{if(!document.hidden){retries=0;schedule(800);}});
 window.addEventListener('pagehide',()=>{disposed=true;if(timer!==null)clearTimeout(timer);timer=null;},{once:true});
 window.addEventListener('pageshow',e=>{if(e.persisted){disposed=false;retries=0;schedule(800);}});
}
