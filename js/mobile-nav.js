import {scheduleBookingDeadline} from './booking-expiry.js?v=20261227-1';
import {watchNavigation,navigationUser,pendingBookingCount,unreadChatCount} from './navigation-reads.js?v=20261231-1';
import {createRefreshQueue} from './refresh-queue.js?v=20261118-1';
import {getSathivoClient} from './supabase-client.js?v=20261228-session-1';

const items=[
  ['Home','./?view=home','<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 10.5 12 3.6l8.5 6.9v9.1a1.4 1.4 0 0 1-1.4 1.4h-5.2v-6.1h-3.8V21H4.9a1.4 1.4 0 0 1-1.4-1.4z"/></svg>'],
  ['Explore','companions.html','<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m15.8 8.2-2.4 5.2-5.2 2.4 2.4-5.2z"/></svg>'],
  ['Requests','requests.html','<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="4.5" width="14" height="16" rx="2"/><rect x="9" y="2.5" width="6" height="4" rx="1"/><path d="M9 11h6M9 15h6"/></svg>'],
  ['Chats','chats.html','<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 11.6a8.5 8.5 0 0 1-8.5 8.5 9 9 0 0 1-3.4-.7L3 21l1.6-5.4a8.5 8.5 0 1 1 15.9-4Z"/><path d="M8.5 11h7M8.5 14h4.5"/></svg>'],
  ['Account','account.html','<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.2" r="3.2"/><path d="M5.5 20c.6-3.5 3-5.5 6.5-5.5s5.9 2 6.5 5.5"/></svg>']
];

function badge(n){
  const b=document.createElement('span');
  b.className='mobile-nav-badge';
  b.hidden=!n;
  b.textContent=n>99?'99+':String(n||0);
  return b;
}

function ensureMobileNavStyles(){
 const existing=document.querySelector('link[href*="mobile-nav-clean.css"]');
 if(existing)return;
 const link=document.createElement('link');
 link.rel='stylesheet';
 link.href='mobile-nav-clean.css?v=20261216-bell-position-1';
 link.dataset.mobileNavClean='true';
 document.head.append(link);
}


/* Replay the selected icon after normal multi-page navigation, without delaying links. */
function bindNavMotion(nav){
 const key='sathivo.nav.motion.v1';
 const reduce=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches;
 const mobile=()=>window.matchMedia('(max-width:640px)').matches;
 const play=link=>{
  if(reduce()||!mobile())return;
  link.classList.remove('nav-motion');
  void link.offsetWidth;
  link.classList.add('nav-motion');
 };
 try{
  const raw=sessionStorage.getItem(key);
  sessionStorage.removeItem(key);
  if(raw&&!reduce()&&mobile()){
   const pending=JSON.parse(raw);
   const age=Date.now()-pending.at;
   if(age>=0&&age<10000&&pending.target===location.pathname+location.search){
    const active=nav.querySelector('a[aria-current="page"]');
    if(active)play(active);
   }
  }
 }catch{}
 nav.addEventListener('click',event=>{
  const link=event.target.closest('a');
  if(!link||link.parentElement!==nav||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||link.hasAttribute('download')||(link.target&&link.target!=='_self')||reduce()||!mobile())return;
  const target=new URL(link.href,location.href);
  if(target.origin!==location.origin)return;
  play(link);
  try{sessionStorage.setItem(key,JSON.stringify({target:target.pathname+target.search,at:Date.now()}));}catch{}
 });
 // A restored page should never replay an old animation on back/forward.
 window.addEventListener('pageshow',event=>{
  if(event.persisted)nav.querySelectorAll('.nav-motion').forEach(link=>link.classList.remove('nav-motion'));
 });
}

async function init(){
  ensureMobileNavStyles();
  let nav=document.querySelector('.mobile-bottom-nav[data-static-mobile-nav]');
  const refs={};
  if(nav){
    // Static navigation exists before modules, auth, or network requests.
    refs.Requests=nav.querySelector('a[href="requests.html"] .mobile-nav-badge');
    refs.Chats=nav.querySelector('a[href="chats.html"] .mobile-nav-badge');
  }else{
  nav=document.createElement('nav');
  nav.className='mobile-bottom-nav';
  nav.setAttribute('aria-label','Primary mobile navigation');

  const path=location.pathname.split('/').pop()||'index.html';
  const activePath=({'companion.html':'companions.html','chat.html':'chats.html','profile.html':'account.html','referrals.html':'account.html','delete-account.html':'account.html'})[path]||path;
  for(const [label,href,icon] of items){
    const a=document.createElement('a');
    a.href=href;
    if(href==='requests.html')a.setAttribute('aria-label','Requests');
    if((label==='Home'&&['','index.html'].includes(path))||activePath===href)a.setAttribute('aria-current','page');

    const iconWrap=document.createElement('span');
    iconWrap.className='mobile-nav-icon';
    iconWrap.innerHTML=icon;

    const t=document.createElement('small');
    t.textContent=label;
    a.append(iconWrap,t);

    if(label==='Requests'||label==='Chats'){
      const b=badge(0);
      a.append(b);
      refs[label]=b;
    }
    nav.append(a);
  }

  document.body.append(nav);
  }
  bindNavMotion(nav);
  if(!refs.Requests||!refs.Chats)return;

  try{
    const client=await getSathivoClient();
    watchNavigation(client,()=>navigationUser(client),user=>{
      let active=true,channel=null,expiryTimer=null;
      const bookingsRefresh=createRefreshQueue(async()=>{
        const rq=await pendingBookingCount(client,user.id);
        if(active&&!rq.error){
          clearTimeout(expiryTimer);expiryTimer=scheduleBookingDeadline((rq.data||[]).map(r=>({...r,status:'pending'})),bookingsRefresh.request);
          const rn=rq.count||0;
          refs.Requests.textContent=rn>99?'99+':String(rn);
          refs.Requests.hidden=rn===0;
          refs.Requests.parentElement?.setAttribute('aria-label',rn?'Requests, '+rn+' pending':'Requests');
        }
      });
      const chatsRefresh=createRefreshQueue(async()=>{
        const cq=await unreadChatCount(client,user.id);
        if(active&&!cq.error){
          const cn=Math.max(0,Number(cq.data)||0);
          refs.Chats.textContent=cn>99?'99+':String(cn);
          refs.Chats.hidden=cn===0;
          refs.Chats.parentElement?.setAttribute('aria-label',cn?'Chats, '+cn+' unread messages':'Chats');
        }
      });
      function start(){
        active=true;
        if(!channel)channel=client.channel('mobile-nav-counts:'+user.id)
          .on('postgres_changes',{event:'*',schema:'public',table:'booking_requests',filter:'companion_id=eq.'+user.id},bookingsRefresh.request)
          .on('postgres_changes',{event:'*',schema:'public',table:'booking_messages'},chatsRefresh.request)
          .subscribe(status=>{if(status==='SUBSCRIBED'){bookingsRefresh.request();chatsRefresh.request();}});
        bookingsRefresh.start();chatsRefresh.start();
      }
      function disconnect(){
        active=false;clearTimeout(expiryTimer);bookingsRefresh.stop();chatsRefresh.stop();
        if(channel){void client.removeChannel(channel);channel=null;}
      }
      start();
      return {
        refresh(){bookingsRefresh.request();chatsRefresh.request()},
        stop(){
          disconnect();
          for(const [label,b] of Object.entries(refs)){
            b.hidden=true;b.textContent='0';
            b.parentElement?.setAttribute('aria-label',label);
          }
        }
      };
    });
   }catch{}
}
void init();
