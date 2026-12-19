self.addEventListener('push',event=>{
 let data={};try{data=event.data?.json()||{}}catch{data={body:event.data?.text()||'You have a new Sathivo update.'}}
 // Ignore delayed ring pushes; other app notifications retain their existing handling.
 if(data.expires_at!==undefined&&(!Number.isFinite(Date.parse(data.expires_at))||Date.parse(data.expires_at)<=Date.now()))return;
 const title=data.title||'Sathivo';
 const options={body:data.body||'You have a new Sathivo update.',tag:data.tag||'sathivo-update',renotify:true,data:{url:data.url||'',...(data.expires_at?{expires_at:data.expires_at}:{})}};
 event.waitUntil(self.registration.showNotification(title,options));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 const raw=event.notification?.data?.url||'';
 const target=new URL(raw||'./',self.registration.scope).href;
 event.waitUntil((async()=>{
  const clientsList=await clients.matchAll({type:'window',includeUncontrolled:true});
  // A ringing-call push must not reload an already open chat (and drop its call).
  if(event.notification?.data?.expires_at){
   const current=clientsList.find(client=>{try{const u=new URL(client.url),t=new URL(target);return u.origin===t.origin&&u.pathname===t.pathname&&u.searchParams.get('booking')===t.searchParams.get('booking');}catch{return false;}});
   if(current)return current.focus();
  }
  for(const client of clientsList){
   if('focus' in client){
    try{await client.navigate(target)}catch{}
    return client.focus();
   }
  }
  return clients.openWindow(target);
 })());
});