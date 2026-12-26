import test from 'node:test';
import assert from 'node:assert/strict';
import {readWithDeadline,isAuthTemporarilyUnavailable} from '../js/read-deadline.js';
import {readFile} from 'node:fs/promises';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
test('successful read retains exact response, single request and no late abort',async()=>{
 let requests=0,signal;
 const payload={data:[{id:'1'}],error:null,status:200};
 const result=await readWithDeadline(()=>{requests++;return {abortSignal(s){signal=s;return Promise.resolve(payload)}}},20);
 assert.equal(result,payload);assert.equal(requests,1);
 await new Promise(r=>setTimeout(r,30));assert.equal(signal.aborted,false);
});
test('stalled query releases callers, aborts SDK and never retries',async()=>{
 let requests=0,signal,late;
 const result=await readWithDeadline(()=>{requests++;return {abortSignal(s){signal=s;return new Promise((_,reject)=>{late=reject})}}},15);
 assert.equal(result.data,null);assert.equal(result.status,0);assert.equal(result.error.name,'ReadTimeoutError');assert.equal(signal.aborted,true);assert.equal(requests,1);
 late(Error('late rejection'));await new Promise(r=>setImmediate(r));
});
test('non-abortable optional read also releases callers; explicit network failure preserved',async()=>{
 assert.equal((await readWithDeadline(()=>new Promise(()=>{}),10)).error.name,'ReadTimeoutError');
 await assert.rejects(readWithDeadline(()=>Promise.reject(Error('offline')),20),/offline/);
 const denied={data:null,error:{code:'42501'},status:403};
 assert.equal(await readWithDeadline(()=>Promise.resolve(denied)),denied);
});
test('offline auth is not treated as a signed-out session',()=>{
 assert.equal(isAuthTemporarilyUnavailable({error:{name:'AuthRetryableFetchError',status:0}}),true);
 assert.equal(isAuthTemporarilyUnavailable({error:{name:'AuthSessionMissingError'}}),false);
 assert.equal(isAuthTemporarilyUnavailable({error:{status:401}}),false);
 assert.equal(isAuthTemporarilyUnavailable({data:{user:{id:'u'}}}),false);
});
test('read deadlines cover list, profile, booking, and chat reads, never mutation endpoints',async()=>{
 const [explore,profile,bookings,requests,chat,chats]=await Promise.all(['companions','profile','bookings','requests','chat','chats'].map(p=>read('js/'+p+'-page.js')));
 assert.match(explore,/boundedRead\(\(\)=>publicClient.rpc\('browse_public_companions_v3'/);
 assert.match(profile,/readWithDeadline\(\(\)=>client.from\('member_profiles'\).select/);
 for(const source of [bookings,requests,chat])assert.match(source,/readWithDeadline\(\(\)=>client.from\('booking_requests'\).select/);
 assert.match(chat,/readWithDeadline\(\(\)=>client.from\('booking_messages'\).select/);
 assert.match(chats,/readWithDeadline\(\(\)=>client.rpc\('get_chat_list'/);
 for(const source of [explore,profile,bookings,requests,chat,chats]){
  for(const line of source.split('\n').filter(l=>/readWithDeadline\(\(\)=>|boundedRead\(\(\)=>/.test(l))){
   const scoped=line.slice(line.indexOf('()=>'));
   assert.doesNotMatch(scoped,/\.(insert|update|upsert|delete|upload|remove)\(|create_booking_request_with_offer|mark-chat-read|open_view_once/);
  }
 }
});
