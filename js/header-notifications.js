import {watchNavigation,navigationUser,unreadChatCount} from './navigation-reads.js?v=20261231-1';
import {importantNotificationQuery} from './notification-feed.js?v=20261126-notify-compact-1';
import {createRefreshQueue} from './refresh-queue.js?v=20261118-1';
import {getSathivoClient} from './supabase-client.js?v=20261228-session-1';
import './incoming-booking-popup.js?v=20261228-session-1';
import {createIncomingVideoAlert} from './incoming-video-alert.js?v=20261219-video-notify-1';

function addBadge(link,kind){
 const cls=kind==='chat'?'chat-header-badge':'notification-badge';
 const existing=link.querySelector('.'+cls);
 if(existing)return existing;
 link.classList.add('notification-link');
 const badge=document.createElement('span');
 badge.className=cls;
 badge.hidden=true;
 badge.textContent='0';
 link.append(badge);
 return badge;
}
function mobileNotificationShortcut(){
 const host=document.querySelector('.site-header .container');
 if(!host)return;
 const previous=host.querySelector('.notification-shortcut');
 if(previous)return previous;
 const link=document.createElement('a');
 link.href='notifications.html';
 link.className='notification-shortcut';
 link.setAttribute('aria-label','Notifications');
 link.setAttribute('title','Notifications');
 link.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>';
 const requestBell=host.querySelector('.request-bell');
 const toggle=host.querySelector('.menu-toggle');
 const nav=host.querySelector('nav');
 if(requestBell)requestBell.after(link);
 else if(toggle)toggle.before(link);
 else if(nav)nav.before(link);
 else host.append(link);
 return link;
}
async function init(){
 try{
  const client=await getSathivoClient();
  watchNavigation(client,()=>navigationUser(client),user=>{
    // Delayed, once-per-new-listing popup for signed-in users with a saved location.
    void import('./nearby-discovery.js?v=20270102-booking-1').catch(()=>{});
    mobileNotificationShortcut();
    const notificationLinks=[...document.querySelectorAll('a[href="notifications.html"]')]
     .filter(a=>!a.closest('.mobile-bottom-nav'));
    const chatLinks=[...document.querySelectorAll('a[href="chats.html"]')]
     .filter(a=>!a.closest('.mobile-bottom-nav'));
    const notificationBadges=notificationLinks.map(a=>addBadge(a,'notification'));
    const chatBadges=chatLinks.map(a=>addBadge(a,'chat'));
    let active=true,channel=null;
    const videoAlert=createIncomingVideoAlert();
    const videoRefresh=createRefreshQueue(async()=>{
     const {data,error}=await client.rpc('booking_video_incoming');
     if(active)videoAlert.show(error?null:data);
    },{onError:()=>videoAlert.clear()});
    const noticesRefresh=createRefreshQueue(async()=>{
     const [notices,website]=await Promise.all(['notifications','website_notifications'].map(table=>importantNotificationQuery(client.from(table).select('id',{count:'exact',head:true}).eq('user_id',user.id),table).is('read_at',null)));
     if(!active||notices.error)return;
     const n=(notices.count||0)+(website.error?0:website.count||0);
     notificationBadges.forEach(b=>{b.textContent=n>99?'99+':String(n);b.hidden=n===0});
     notificationLinks.forEach(a=>a.setAttribute('aria-label',n?'Notifications, '+n+' unread':'Notifications, all caught up'));
    });
    const chatsRefresh=createRefreshQueue(async()=>{
     const chats=await unreadChatCount(client,user.id);
     if(!active||chats.error)return;
     const n=Math.max(0,Number(chats.data)||0);
     chatBadges.forEach(b=>{b.textContent=n>99?'99+':String(n);b.hidden=n===0});
     chatLinks.forEach(a=>a.setAttribute('aria-label',n?'Chats, '+n+' unread messages':'Chats'));
    });
    function start(){
     active=true;
     if(!channel)channel=client.channel('header-counts:'+user.id)
      .on('postgres_changes',{event:'*',schema:'public',table:'notifications',filter:'user_id=eq.'+user.id},noticesRefresh.request)
      .on('postgres_changes',{event:'*',schema:'public',table:'website_notifications',filter:'user_id=eq.'+user.id},noticesRefresh.request)
      .on('postgres_changes',{event:'*',schema:'public',table:'booking_messages'},chatsRefresh.request)
      .on('postgres_changes',{event:'*',schema:'public',table:'booking_video_updates'},videoRefresh.request)
      .subscribe(status=>{if(status==='SUBSCRIBED'){noticesRefresh.request();chatsRefresh.request();videoRefresh.request()}});
     noticesRefresh.start();chatsRefresh.start();videoRefresh.start();
    }
    function disconnect(){
     active=false;noticesRefresh.stop();chatsRefresh.stop();videoRefresh.stop();videoAlert.clear();
     if(channel){void client.removeChannel(channel);channel=null}
    }
    start();
    return {
     hide:()=>videoAlert.clear(),
     refresh(){noticesRefresh.request();chatsRefresh.request();videoRefresh.request()},
     stop(){
      disconnect();
      for(const b of [...notificationBadges,...chatBadges]){b.hidden=true;b.textContent='0'}
      notificationLinks.forEach(a=>a.setAttribute('aria-label','Notifications'));
      chatLinks.forEach(a=>a.setAttribute('aria-label','Chats'));
     }
    };
  });
 }catch{}
}
void init();
