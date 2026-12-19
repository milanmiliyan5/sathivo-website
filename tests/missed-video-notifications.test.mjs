import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('missed call notifications are tied to one true expired ring and only its receiver',()=>{
 const sql=read('supabase/staged/booking-video-missed-notifications.sql');
 assert.match(sql,/old\.status='ringing' and new\.status='missed'/);
 assert.match(sql,/new\.expires_at>clock_timestamp\(\)/);
 assert.match(sql,/eligible\(new\.booking_id,new\.receiver_id\)/);
 assert.match(sql,/p\.user_id=new\.receiver_id/);
 assert.match(sql,/on conflict\(kind,event_key,target_user_id\) do nothing/);
 assert.match(sql,/if found then\s+insert into public\.notifications/);
 assert.match(sql,/values\(gen_random_uuid\(\),new\.receiver_id,'system','Missed video call'/);
 assert.match(sql,/when 'missed_video' then exists/);
 assert.match(sql,/c\.receiver_id=e\.target_user_id/);
 assert.doesNotMatch(sql,/MediaRecorder|storage\.|\.offer|\.answer/);
});
test('existing scheduled web push also delivers Android missed call events without changing other events',()=>{
 const edge=read('supabase/functions/extra-web-push/index.ts'),fcm=read('supabase/functions/extra-web-push/fcm.ts');
 assert.match(edge,/authorize_extra_web_push/);
 assert.match(edge,/extra_web_push_still_valid/);
 assert.match(edge,/if\(row\.kind!=="missed_video"\)return/);
 assert.match(edge,/event:"missed_video_call"/);
 assert.match(edge,/Promise\.allSettled/);
 assert.match(fcm,/missed_video_call:"Missed video call"/);
 assert.match(fcm,/android_push_devices/);
});
