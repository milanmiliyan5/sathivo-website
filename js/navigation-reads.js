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
