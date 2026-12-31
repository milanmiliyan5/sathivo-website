// Share only concurrent, identical navigation reads in this document.
// Never persist session/user data or reuse a completed response.
const readsByClient=new WeakMap();

function sharedRead(client,key,read){
 let pending=readsByClient.get(client);
 if(!pending){pending=new Map();readsByClient.set(client,pending);}
 const existing=pending.get(key);
 if(existing)return existing;
 const result=Promise.resolve().then(read).finally(()=>{
  if(pending.get(key)===result)pending.delete(key);
 });
 pending.set(key,result);
 return result;
}

// Only navigation callers use these helpers; booking/account authorization
// continues to perform its own verified user checks.
export function navigationUser(client){
 return sharedRead(client,'auth:user',()=>client.auth.getUser());
}
export function pendingBookingCount(client,userId){
 return sharedRead(client,'bookings:'+userId,()=>client.from('booking_requests')
  .select('requested_for',{count:'exact'}).eq('companion_id',userId).eq('status','pending').gt('requested_for',new Date().toISOString()).order('requested_for',{ascending:true}).limit(1));
}
export function unreadChatCount(client,userId){
 return sharedRead(client,'chats:'+userId,()=>client.rpc('get_unread_chat_count'));
}

// Recreate queues and subscriptions for each verified owner. A restored page
// can have missed a sign-out in another tab while in the back/forward cache.
export function watchNavigation(client,readUser,mount,doc=document,win=window){
 let owner=null,controls=null,revision=0,paused=false,timer;
 function reset(){
  revision++;
  clearTimeout(timer);
  controls?.stop();
  controls=null;
  owner=null;
 }
 async function reconcile(){
  if(paused||doc.hidden)return;
  const ticket=++revision;
  try{
   const session=await sharedRead(client,'nav-session',()=>client.auth.getSession());
   if(ticket!==revision||paused)return;
   const id=session.data?.session?.user?.id;
   if(!id||session.error){reset();return}
   if(owner===id&&controls){controls.refresh();return}
   controls?.stop();controls=null;
   owner=id;
   const result=await readUser();
   if(ticket!==revision||paused)return;
   if(result.error||result.data?.user?.id!==id){reset();return}
   controls=mount(result.data.user);
  }catch{if(ticket===revision)reset()}
 }
 function start(){paused=false;void reconcile()}
 function stop(){paused=true;reset()}
 client.auth.onAuthStateChange((event,session)=>{
  // Stay synchronous here. Do SDK reads only after the auth event has returned.
  if(event==='SIGNED_OUT'||(owner&&session?.user?.id!==owner)){
   readsByClient.delete(client);
   reset();
  }
  if(event==='SIGNED_OUT')return;
  if(event!=='SIGNED_IN'&&event!=='TOKEN_REFRESHED')return;
  if(owner&&owner===session?.user?.id)return;
  reset();
  if(!paused&&session?.user?.id)timer=setTimeout(reconcile,0);
 });
 doc.addEventListener('visibilitychange',()=>{
  if(doc.hidden)controls?.hide?.();
  else void reconcile();
 });
 win.addEventListener('pageshow',start);
 win.addEventListener('pagehide',stop);
 start();
}
