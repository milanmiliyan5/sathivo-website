import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('scheduled cleanup uses one-time service-only tickets with a short expiry',()=>{
 const sql=read('supabase/migrations/20261214183047_secure_voice_cleanup_one_time_scheduler_ticket.sql');
 const edge=read('supabase/functions/cleanup-booking-voice/index.ts');
 assert.match(sql,/gen_random_bytes\(32\)/);
 assert.match(sql,/interval '2 minutes'/);
 assert.match(sql,/delete from sathivo_voice_internal\.cleanup_ticket/);
 assert.match(sql,/revoke all on function public\.consume_voice_cleanup_ticket\(text\) from public,anon,authenticated/);
 assert.match(sql,/grant execute on function public\.consume_voice_cleanup_ticket\(text\) to service_role/);
 assert.match(sql,/vault\.decrypted_secrets/);
 assert.match(edge,/consume_voice_cleanup_ticket/);
 assert.match(edge,/mode==="dry_run"/);
 assert.match(edge,/booking_voice_cleanup_candidates/);
 assert.match(edge,/storage\.from\("booking-chat-voice"\)\.remove/);
 assert.ok(edge.indexOf('consume_voice_cleanup_ticket')<edge.indexOf('booking_voice_cleanup_candidates'));
});
