import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('voice composer starts disabled and only enables on explicit server capability',()=>{
 const js=read('js/chat-page.js');
 assert.match(js,/let VOICE_NOTES_ENABLED=false/);
 assert.match(js,/client\.rpc\('booking_voice_available',\{p_booking:booking\.id\}\)/);
 assert.match(js,/return !error&&data===true;\}catch\{return false;\}/);
 assert.match(js,/VOICE_NOTES_ENABLED=await voiceAvailability/);
});
test('pilot is booking scoped, matches both original participants, expires, and is closed by default',()=>{
 const sql=read('supabase/migrations/20261214174105_stage_booking_specific_voice_pilot_closed.sql');
 assert.match(sql,/create table sathivo_voice_internal\.pilot_bookings/);
 assert.match(sql,/p\.booking_id=b\.id and p\.customer_id=b\.customer_id and p\.companion_id=b\.companion_id and p\.expires_at>now\(\)/);
 assert.match(sql,/actor in\(b\.customer_id,b\.companion_id\)/);
 assert.match(sql,/revoke all on function public\.booking_voice_available\(uuid\) from public,anon,authenticated,service_role/);
 assert.doesNotMatch(sql,/insert into sathivo_voice_internal\.pilot_bookings/i);
});
test('send endpoint uses scoped reservation and retains emergency kill switch',()=>{
 const edge=read('supabase/functions/send-booking-voice/index.ts');
 assert.ok(edge.includes('Deno.env.get("SATHIVO_VOICE_NOTES_ENABLED")==="false"'));
 assert.ok(edge.includes('admin.rpc("prepare_booking_voice"'));
 assert.ok(edge.includes('admin.rpc("commit_booking_voice"'));
});
