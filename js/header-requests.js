import {scheduleBookingDeadline} from './booking-expiry.js?v=20261227-1';
import {watchNavigation,navigationUser,pendingBookingCount} from './navigation-reads.js?v=20261231-1';
import {createRefreshQueue} from './refresh-queue.js?v=20261118-1';
import {getSathivoClient} from './supabase-client.js?v=20261228-session-1';
function placeIndicator(){
 const host=document.querySelector('.site-header .container');if(!host)return null;
 let link=host.querySelector('.desktop-header-links a[href="requests.html"],#navigation a[href="requests.html"]');
 if(!link&&host.classList.contains('compact-header')){
  link=document.createElement('a');link.href='requests.html';link.textContent='Incoming Requests';
  link.className='desktop-request-indicator';host.append(link);
 }
 if(!link)return null;
 if(document.body.classList.contains('home-2d'))link.classList.add('homepage-requests-link');
 else link.classList.add('desktop-request-indicator');
 if(!link.querySelector('.request-badge')){
  const badge=document.createElement('span');badge.className='request-badge';badge.hidden=true;badge.textContent='0';link.append(badge);
 }
 return link;
}
async function init(){
 try{
  const client=await getSathivoClient();
  watchNavigation(client,()=>navigationUser(client),user=>{
    const indicator=placeIndicator();const activity=document.querySelector('#account-incoming-requests');
    const reminder=document.querySelector('[data-booking-reminder]');
    const indicators=[indicator,activity].filter(Boolean);if(!indicators.length&&!reminder)return;
    let active=true,channel=null,expiryTimer=null;
    const clearReminder=()=>{
     if(!reminder)return;
     reminder.hidden=true;
     reminder.querySelector('strong').textContent='';
     reminder.querySelector('small').textContent='';
    };
    const refresh=async()=>{
     const {count,error,data}=await pendingBookingCount(client,user.id);
     if(!active)return;
     if(error){clearReminder();return}
     clearTimeout(expiryTimer);
     const deadline=Date.parse(data?.[0]?.requested_for);
     const n=count||0;
     expiryTimer=scheduleBookingDeadline((data||[]).map(r=>({...r,status:'pending'})),()=>{clearReminder();queued.request()});
     if(reminder){
      reminder.hidden=!(n>0&&deadline>Date.now());
      if(!reminder.hidden){
       reminder.querySelector('strong').textContent=n+' booking request'+(n===1?'':'s')+' awaiting your reply';
       const time=new Date(deadline).toLocaleString('en-IN',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit',timeZone:'Asia/Kolkata'});
       reminder.querySelector('small').textContent=(n===1?'Reply before ':'Earliest deadline · ')+time+' IST';
      }
     }
     indicators.forEach(link=>{
      const badge=link.querySelector('.request-badge');if(!badge)return;
      badge.textContent=n>99?'99+':String(n);badge.hidden=n===0;
      link.setAttribute('aria-label',n?(String(n)+' incoming request'+(n===1?'':'s')):'Requests, no pending incoming requests');
     });
    };
    const queued=createRefreshQueue(refresh,{onError:clearReminder});
    function start(){
     active=true;
     if(!channel)channel=client.channel('header-requests:'+user.id).on('postgres_changes',{event:'*',schema:'public',table:'booking_requests',filter:'companion_id=eq.'+user.id},queued.request).subscribe(status=>{if(status==='SUBSCRIBED')queued.request()});
     queued.start();
    }
    start();
    return {
     refresh:queued.request,
     stop(){
      active=false;clearReminder();clearTimeout(expiryTimer);queued.stop();
      if(channel){void client.removeChannel(channel);channel=null}
      for(const link of indicators){
       const badge=link.querySelector('.request-badge');
       if(badge){badge.hidden=true;badge.textContent='0'}
       link.setAttribute('aria-label','Incoming Requests');
      }
     }
    };
  });
 }catch{}
}
void init();