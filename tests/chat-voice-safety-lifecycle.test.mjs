import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('voice report and deletion retain exact-message and existing participant protections',()=>{
 const page=read('js/chat-page.js'),sql=read('supabase/staged/booking-voice-report-delete-cleanup.sql');
 assert.ok(page.includes("r.sender_id===otherId&&r.sender_id!==user.id&&(['text','image','voice'].includes(r.message_type))&&!r.deleted_for_everyone_at"));
 assert.match(sql,/m.booking_id=user_reports.booking_id/);
 assert.match(sql,/m.sender_id=user_reports.reported_user_id/);
 assert.match(sql,/m.deleted_for_everyone_at is null/);
 assert.match(sql,/new.voice_path:=null;new.voice_duration_ms:=null/);
 assert.match(sql,/for share/);
});
test('voice report review is explicitly requested, owner-only and audited',()=>{
 const sql=read('supabase/staged/booking-voice-report-delete-cleanup.sql'),edge=read('supabase/functions/review-reported-voice/index.ts'),admin=read('js/admin-page.js');
 assert.match(sql,/role='owner'/);
 assert.match(sql,/r.status in\('open','reviewed'\)/);
 assert.match(sql,/r.reason not in\('child-safety','underage'\)/);
 assert.match(sql,/'reported_voice_review'/);
 assert.ok(edge.includes('caller.auth.getUser(token)'));
 assert.ok(edge.includes('caller.rpc("authorize_reported_voice_review"'));
 assert.ok(edge.includes('createSignedUrl(path,30)'));
 assert.ok(!edge.includes('body.voice_path'));
 assert.ok(admin.includes("client.functions.invoke('review-reported-voice'"));
 assert.ok(admin.includes('audio.pause()'));
});
test('cleanup is bounded, private and excludes all linked reports',()=>{
 const sql=read('supabase/staged/booking-voice-report-delete-cleanup.sql'),edge=read('supabase/functions/cleanup-booking-voice/index.ts'),schema=read('supabase/staged/booking-voice-message-schema.sql');
 assert.match(sql,/not exists\(select 1 from public.booking_messages m where m.voice_path=o.name\)/);
 assert.match(sql,/not exists\(select 1 from public.user_reports r where r.reported_message_id=q.message_id\)/);
 assert.match(sql,/interval '24 hours'/);
 assert.match(schema,/interval '1 hour'/);
 assert.match(sql,/grant execute on function public.booking_voice_cleanup_candidates\(integer\) to service_role/);
 assert.match(edge,/SATHIVO_VOICE_CLEANUP_SECRET/);
 assert.match(edge,/SATHIVO_VOICE_CLEANUP_ENABLED/);
 assert.match(edge,/storage.from\("booking-chat-voice"\).remove/);
});
