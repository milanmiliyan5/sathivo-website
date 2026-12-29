// Website-only profile review reminder. Recipients are selected by existing RLS-protected notices.
import {getSathivoClient} from './supabase-client.js?v=20261228-session-1';
import {classifyBio} from './bio-moderation.js?v=20261210-2';
export const campaigns=['profile-safety-dec10:explicit','profile-safety-dec10:correction','profile-safety-dec10:clarify'];
export const reminderInterval=86400000;
export function needsReminder(notice,listing,previous,now){
 return !!(notice&&campaigns.includes(notice.campaign_key)&&listing?.published&&classifyBio(listing.bio)!=='allow'&&(!previous||now-previous>=reminderInterval));
}
const memory=new Map();
let dialog=null,client=null,checking=false,timer=null,revision=0;
const key=(uid,notice)=>'sathivo:profile-review:v1:'+uid+':'+notice.id;
function previous(k){try{return Number(localStorage.getItem(k))||memory.get(k)||0}catch{return memory.get(k)||0}}
function remember(k){const now=Date.now();memory.set(k,now);try{localStorage.setItem(k,String(now))}catch{}}
function hide(){const d=dialog;dialog=null;if(d?.open)d.close();d?.remove()}
function schedule(ms=2200){clearTimeout(timer);timer=setTimeout(()=>void check().catch(()=>{}),ms)}
function el(tag,cls,txt){const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e}
function styles(){
 if(document.getElementById('profile-safety-style'))return;
 const s=el('style');s.id='profile-safety-style';
 s.textContent='.st-profile-review{box-sizing:border-box;width:min(420px,calc(100% - 32px));max-height:calc(100dvh - 40px);overflow:auto;padding:26px;border:1px solid #e8d5df;border-radius:22px;background:#fff;color:#392531;box-shadow:0 22px 70px #32102140;font:inherit;text-align:center}.st-profile-review::backdrop{background:#28142488}.st-profile-review .spr-icon{display:grid;place-items:center;margin:0 auto 13px;width:56px;height:56px;border-radius:50%;background:#f9eaf0;color:#6b2146}.st-profile-review h2{margin:10px 0;font-size:1.4rem;color:#6b2146;line-height:1.25}.st-profile-review p{font-size:.95rem;line-height:1.55;margin:12px 0}.st-profile-review .spr-label{font-size:.77rem;letter-spacing:.04em;font-weight:700;color:#6b2146}.st-profile-review .spr-note{font-size:.83rem;color:#6f6068}.st-profile-review button{display:block;width:100%;border-radius:12px;padding:13px 10px;min-height:44px;font:inherit;font-weight:650;cursor:pointer}.st-profile-review .spr-update{background:#6b2146;color:white;border:1px solid #6b2146;margin-top:18px}.st-profile-review .spr-dismiss{background:#fff;color:#6b2146;border:1px solid #dfc4d3;margin-top:9px}.st-profile-review a{color:#6b2146;font-size:.82rem;display:inline-block;margin-top:15px}@media(max-width:420px){.st-profile-review{padding:20px}}';
 document.head.append(s);
}
function show(notice,user,k){
 if(dialog||document.querySelector('dialog[open]'))return false;
 styles();const d=el('dialog','st-profile-review');d.setAttribute('aria-labelledby','spr-title');
 const icon=el('div','spr-icon');icon.innerHTML='<svg width="27" height="27" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M12 3 4 6v5c0 5 3 8 8 10 5-2 8-5 8-10V6l-8-3Z"/><path d="M12 8v5m0 3h.01"/></svg>';
 const title=el('h2','',notice.title);title.id='spr-title';
 const update=el('button','spr-update','Update My Profile');update.type='button';
 const understand=el('button','spr-dismiss','I Understand');understand.type='button';
 const guide=el('a','','Community Guidelines');guide.href='safety.html';guide.target='_blank';guide.rel='noopener';
 d.append(icon,el('div','spr-label','SATHIVO TRUST & SAFETY'),title,el('p','',notice.body),el('p','spr-note','This reminder does not suspend your account. Please review and save your bio. You may turn off your Public Profile while making changes.'),update,understand,guide);
 function dismiss(){remember(k);hide()}
 understand.addEventListener('click',dismiss);
 d.addEventListener('cancel',e=>{e.preventDefault();dismiss()});
 update.addEventListener('click',()=>{dismiss();location.assign('profile.html')});
 d.addEventListener('close',()=>{if(dialog===d)dialog=null;d.remove()},{once:true});
 dialog=d;document.body.append(d);
 try{d.showModal();remember(k);return true}catch{hide();return false}
}
async function check(){
 if(!client||checking||document.hidden||dialog?.open)return;
 checking=true;const epoch=revision;
 try{
  const {data:session,error:sessionError}=await client.auth.getSession();
  const user=session?.session?.user;if(sessionError||!user)return;
  const result=await client.from('website_notifications').select('id,campaign_key,title,body').eq('user_id',user.id).in('campaign_key',campaigns).limit(1).maybeSingle();
  if(result.error||!result.data||epoch!==revision)return;
  const notice=result.data,k=key(user.id,notice);
  if(previous(k)&&Date.now()-previous(k)<reminderInterval)return;
  const {data:listing,error}=await client.from('companion_listings').select('bio,published').eq('user_id',user.id).maybeSingle();
  if(error||!needsReminder(notice,listing,previous(k),Date.now()))return;
  // A current correction takes precedence over the older reminder. This read never starts the clock.
  const current=await client.rpc('my_bio_notice');
  if(current.error||current.data||epoch!==revision)return;
  const identity=await client.auth.getUser();
  if(identity.error||identity.data.user?.id!==user.id||epoch!==revision||document.hidden)return;
  if(document.querySelector('dialog[open]')){schedule(2500);return}
  show(notice,user,k);
 }finally{checking=false}
}
if(typeof document!=='undefined')void(async()=>{
 try{
  client=await getSathivoClient();
  client.auth.onAuthStateChange(event=>{
   if(event==='SIGNED_OUT'){revision++;hide();clearTimeout(timer)}
   else if(event==='SIGNED_IN'||event==='USER_UPDATED'){revision++;hide();schedule()}
  });
  schedule();
  window.addEventListener('pageshow',()=>schedule());
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule()});
 }catch{/* Fail closed: no verified recipient, no popup. */}
})();
