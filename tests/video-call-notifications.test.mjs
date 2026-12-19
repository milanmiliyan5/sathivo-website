import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {incomingCallAlert} from '../js/incoming-video-alert.js';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const call={call_id:'00000000-0000-4000-8000-000000000001',booking_id:'00000000-0000-4000-8000-000000000002',caller_name:'Satya',server_time:'2026-12-19T00:00:00Z',expires_at:'2026-12-19T00:00:35Z'};
test('incoming website call alert only on other pages, no stale call or arbitrary route',()=>{
 assert.deepEqual(incomingCallAlert(call,'/companions.html',''),{id:call.call_id,href:'chat.html?booking='+call.booking_id,name:'Satya',remaining:35000});
 assert.equal(incomingCallAlert(call,'/chat.html','?booking='+call.booking_id),null);
 assert.ok(incomingCallAlert(call,'/chat.html','?booking=00000000-0000-4000-8000-000000000003'));
 assert.equal(incomingCallAlert({...call,expires_at:call.server_time},'/index.html',''),null);
 assert.equal(incomingCallAlert({...call,booking_id:'https://evil.invalid'},'/index.html',''),null);
 const header=read('js/header-notifications.js');assert.match(header,/rpc\('booking_video_incoming'\)/);
 assert.match(header,/table:'booking_video_updates'/);
});
test('video push uses server-claimed receiver and short expiry, without changing recording or call access',()=>{
 const sql=read('supabase/staged/booking-video-notifications.sql'),edge=read('supabase/functions/send-booking-push/index.ts'),android=read('supabase/functions/send-booking-push/fcm.ts'),js=read('js/chat-video-call.js'),sw=read('sw.js');
 assert.match(sql,/v\.caller_id=p_actor/);assert.match(sql,/v\.status='ringing'/);
 assert.match(sql,/v\.push_claimed_at is null/);assert.match(sql,/grant execute on function public\.booking_video_claim_push\(uuid,uuid,uuid\) to service_role/);
 assert.match(sql,/c\.receiver_id=auth\.uid\(\)/);
 assert.match(edge,/admin\.rpc\("booking_video_claim_push",\{p_booking:booking.id,p_call:callId,p_actor:user.id\}\)/);
 assert.match(edge,/target:claim.receiver_id/);assert.match(edge,/TTL: ttl/);
 assert.match(android,/video_call:"Incoming video call"/);assert.match(android,/ttl:ttl\+"s"/);
 assert.match(sw,/Date.parse\(data.expires_at\)<=Date.now\(\)/);
 assert.match(js,/if\(!incoming&&result.call.status==='ringing'\)void client.functions.invoke/);
 assert.match(js,/call_id:result.call.id/);assert.doesNotMatch(js,/MediaRecorder|\.storage\./);
});
