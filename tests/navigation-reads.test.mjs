import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {navigationUser,pendingBookingCount,unreadChatCount} from '../js/navigation-reads.js';
import {createRefreshQueue} from '../js/refresh-queue.js';

const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
function mockClient(){
 const calls={auth:0,bookings:0,chats:0},gate=deferred(),filters=[];
 const client={
  auth:{getUser(){calls.auth++;return gate.promise.then(()=>({data:{user:{id:'viewer'}}}));}},
  from(table){assert.equal(table,'booking_requests');calls.bookings++;return {
   select(columns,options){assert.equal(columns,'requested_for');assert.deepEqual(options,{count:'exact'});return this;},
   eq(column,value){filters.push([column,value]);return this;},
   gt(column,value){assert.equal(column,'requested_for');assert.ok(Date.parse(value));return this;},
   order(column,options){assert.equal(column,'requested_for');assert.equal(options.ascending,true);return this;},
   limit(n){assert.equal(n,1);return this;},
   then(resolve,reject){return gate.promise.then(()=>({count:3,error:null})).then(resolve,reject);}
  }},
  rpc(name){assert.equal(name,'get_unread_chat_count');calls.chats++;return gate.promise.then(()=>({data:7,error:null}));}
 };
 return {client,calls,gate,filters};
}
test('three navigation modules share one verified auth read; both badge surfaces share each count',async()=>{
 const {client,calls,gate,filters}=mockClient();
 const auth=Array.from({length:3},()=>navigationUser(client));
 const bookings=Array.from({length:2},()=>pendingBookingCount(client,'viewer'));
 const chats=Array.from({length:2},()=>unreadChatCount(client,'viewer'));
 assert.equal(auth[0],auth[2]);assert.equal(bookings[0],bookings[1]);assert.equal(chats[0],chats[1]);
 await Promise.resolve();
 assert.deepEqual(calls,{auth:1,bookings:1,chats:1});
 assert.deepEqual(filters,[['companion_id','viewer'],['status','pending']]);
 gate.resolve();
 const results=await Promise.all([...auth,...bookings,...chats]);
 assert.equal(results[0].data.user.id,'viewer');assert.equal(results[3].count,3);assert.equal(results[5].data,7);
 await Promise.all([navigationUser(client),pendingBookingCount(client,'viewer'),unreadChatCount(client,'viewer')]);
 assert.deepEqual(calls,{auth:2,bookings:2,chats:2},'settled reads must never be cached');
});
test('different users and clients cannot share count responses',async()=>{
 const one=mockClient(),two=mockClient();
 const reads=[pendingBookingCount(one.client,'a'),pendingBookingCount(one.client,'b'),unreadChatCount(one.client,'a'),unreadChatCount(one.client,'b'),unreadChatCount(two.client,'a')];
 await Promise.resolve();
 assert.deepEqual(one.calls,{auth:0,bookings:2,chats:2});assert.equal(two.calls.chats,1);
 one.gate.resolve();two.gate.resolve();await Promise.all(reads);
});
test('failed network reads clear the in-flight entry and can retry',async()=>{
 let calls=0;
 const client={rpc(){calls++;return calls===1?Promise.reject(Error('offline')):Promise.resolve({data:2});}};
 const a=unreadChatCount(client,'viewer'),b=unreadChatCount(client,'viewer');
 assert.equal(a,b);await assert.rejects(a,/offline/);
 assert.deepEqual(await unreadChatCount(client,'viewer'),{data:2});assert.equal(calls,2);
});
test('separate refresh queues coalesce simultaneous counts and keep event types separate',async()=>{
 const {client,calls,gate}=mockClient();
 const q1=createRefreshQueue(()=>pendingBookingCount(client,'viewer'),{delay:0});
 const q2=createRefreshQueue(()=>pendingBookingCount(client,'viewer'),{delay:0});
 const chat=createRefreshQueue(()=>unreadChatCount(client,'viewer'),{delay:0});
 try{
  for(let i=0;i<20;i++){q1.request();q2.request();}
  await new Promise(r=>setTimeout(r,20));
  assert.deepEqual(calls,{auth:0,bookings:1,chats:0});
  chat.request();await new Promise(r=>setTimeout(r,20));
  assert.equal(calls.chats,1);
  gate.resolve();await new Promise(r=>setTimeout(r,10));
 }finally{q1.stop();q2.stop();chat.stop();}
});
test('all navigation modules use the shared read helpers and mobile can resume after pagehide',()=>{
 const read=f=>readFileSync(new URL('../js/'+f,import.meta.url),'utf8');
 const mobile=read('mobile-nav.js'),requests=read('header-requests.js'),notices=read('header-notifications.js');
 for(const src of [mobile,requests,notices]){assert.match(src,/watchNavigation\(client/);assert.match(src,/navigationUser\(client\)/);assert.doesNotMatch(src,/client\.auth\.getUser\(/);}
 for(const src of [mobile,requests])assert.match(src,/pendingBookingCount\(client,user\.id\)/);
 for(const src of [mobile,notices])assert.match(src,/unreadChatCount\(client,user\.id\)/);
 assert.match(mobile,/table:'booking_requests',filter:'companion_id=eq\.'\+user\.id\},bookingsRefresh\.request/);
 assert.match(mobile,/table:'booking_messages'\},chatsRefresh\.request/);
 assert.match(read('navigation-reads.js'),/addEventListener\('pagehide',stop\)/);
 assert.match(read('navigation-reads.js'),/addEventListener\('pageshow',start\)/);
});

test('a cached page that missed logout cannot start private queues on Back',async()=>{
 const {watchNavigation}=await import('../js/navigation-reads.js');
 const doc=new EventTarget(),win=new EventTarget();
 let user={id:'first'},mounts=0,stops=0,checks=0;
 const client={auth:{getSession:async()=>({data:{session:user?{user}:null}}),onAuthStateChange(){}}};
 watchNavigation(client,async()=>{checks++;return {data:{user}}},()=>{
  mounts++;
  return {stop(){stops++},refresh(){throw Error('Unexpected refresh')}};
 },doc,win);
 await new Promise(r=>setImmediate(r));
 win.dispatchEvent(new Event('pagehide'));
 user=null;
 win.dispatchEvent(new Event('pageshow'));
 doc.dispatchEvent(new Event('visibilitychange'));
 await new Promise(r=>setImmediate(r));
 assert.deepEqual({checks,mounts,stops},{checks:1,mounts:1,stops:1});
});
