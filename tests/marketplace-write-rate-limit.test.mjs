import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
const sql=await read('supabase/migrations/20261226111226_marketplace_write_rate_limits.sql');
test('marketplace rate counters are bounded, private, and removed with account deletion',()=>{
 assert.match(sql,/CREATE TABLE private\.marketplace_write_limits/);
 assert.match(sql,/actor_id uuid NOT NULL REFERENCES auth\.users\(id\) ON DELETE CASCADE/);
 assert.match(sql,/PRIMARY KEY \(actor_id, scope\)/);
 assert.match(sql,/ENABLE ROW LEVEL SECURITY/);
 assert.match(sql,/REVOKE ALL ON TABLE private\.marketplace_write_limits FROM PUBLIC, anon, authenticated, service_role/);
 assert.match(sql,/REVOKE ALL ON FUNCTION private\.consume_marketplace_write_limit\(uuid,text\) FROM PUBLIC, anon, authenticated, service_role/);
 assert.match(sql,/REVOKE ALL ON FUNCTION private\.guard_marketplace_write_rate\(\) FROM PUBLIC, anon, authenticated, service_role/);
 assert.doesNotMatch(sql,/CREATE (?:TABLE|FUNCTION) public\./);
});
test('rate windows use server time and a single atomic conditional upsert',()=>{
 for(const [scope,seconds,max] of [['booking_hour',3600,30],['booking_day',86400,60],['message_minute',60,60],['message_hour',3600,600]])
  assert.ok(sql.includes("WHEN '"+scope+"' THEN window_seconds:="+seconds+"; max_hits:="+max+";"));
 assert.match(sql,/pg_catalog\.clock_timestamp\(\)/);
 assert.match(sql,/ON CONFLICT\(actor_id,scope\) DO UPDATE/);
 assert.match(sql,/WHERE counter\.window_start<excluded\.window_start OR counter\.hits<max_hits/);
 assert.match(sql,/RETURN FOUND/);
 assert.doesNotMatch(sql,/NEW\.created_at/);
});
test('new inserts only are limited, across direct and server-verified voice paths',()=>{
 for(const table of ['booking_requests','booking_messages'])
  assert.ok(sql.includes('CREATE TRIGGER zz_marketplace_write_rate BEFORE INSERT ON public.'+table));
 assert.match(sql,/NEW\.customer_id,'booking_hour'/);
 assert.match(sql,/NEW\.customer_id,'booking_day'/);
 assert.match(sql,/NEW\.sender_id,'message_minute'/);
 assert.match(sql,/NEW\.sender_id,'message_hour'/);
 assert.match(sql,/ERRCODE='PT429'/);
 assert.match(sql,/SECURITY DEFINER\s+SET search_path = ''/);
 assert.doesNotMatch(sql,/DROP POLICY|DISABLE ROW LEVEL SECURITY|BEFORE UPDATE|BEFORE DELETE/);
});
test('rollback-only DB regression exercises actual guard on temporary tables',async()=>{
 const smoke=await read('tests/marketplace-write-rate-limits-db.sql');
 assert.match(smoke,/CREATE TEMP TABLE booking_requests/);
 assert.match(smoke,/CREATE TEMP TABLE booking_messages/);
 assert.match(smoke,/EXECUTE FUNCTION private\.guard_marketplace_write_rate\(\)/);
 assert.match(smoke,/SQLSTATE 'PT429'/);
 assert.match(smoke,/ROLLBACK;\s*$/);
 assert.doesNotMatch(smoke,/INSERT INTO public\.(booking_requests|booking_messages)/i);
});
