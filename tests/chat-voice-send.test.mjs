import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {encodeVoiceWav,MAX_SAMPLES} from '../js/chat-voice-wav.js';
import {validateVoiceWav} from '../supabase/functions/_shared/voice-wav-validation.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('browser encoder and server validator agree on actual duration',async()=>{
 const blob=encodeVoiceWav(new Float32Array(16000));
 assert.equal(blob.type,'audio/wav');
 assert.equal(validateVoiceWav(new Uint8Array(await blob.arrayBuffer())).durationMs,1000);
 assert.throws(()=>encodeVoiceWav(new Float32Array(MAX_SAMPLES+1)));
 assert.throws(()=>encodeVoiceWav(new Float32Array(0)));
});
test('staged endpoint authenticates user, validates bytes and does not overwrite audio',()=>{
 const code=read('supabase/functions/send-booking-voice/index.ts');
 assert.match(code,/SATHIVO_VOICE_NOTES_ENABLED/);
 assert.match(code,/caller\.auth\.getUser/);
 assert.match(code,/validateVoiceWav\(bytes\)/);
 assert.match(code,/upsert:false/);
 assert.match(code,/admin\.rpc\("commit_booking_voice"/);
});
test('voice send uses stable retry ID and stays gated',()=>{
 const code=read('js/chat-page.js');
 assert.match(code,/VOICE_NOTES_ENABLED=false/);
 assert.match(code,/voiceRequests\.get\(draft\.blob\)/);
 assert.match(code,/sendVoice:sendStagedVoice/);
 assert.match(code,/functions\.invoke\('send-booking-voice'/);
});
test('staged DB schema keeps direct inserts closed and reads participant-only',()=>{
 const sql=read('supabase/staged/booking-voice-message-schema.sql');
 assert.match(sql,/as restrictive for insert to authenticated,anon/);
 assert.match(sql,/revoke all on function public\.commit_booking_voice/);
 assert.match(sql,/grant execute on function public\.commit_booking_voice.*to service_role/);
 assert.match(sql,/m\.deleted_for_everyone_at is null/);
 assert.match(sql,/auth\.uid\(\)\) in\(b\.customer_id,b\.companion_id\)/);
});
