import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
test('lifetime awards are private, additive, idempotent and independent of existing rankings',async()=>{
 const sql=await read('supabase/migrations/20261227170121_top_companions_lifetime_points.sql');
 assert.match(sql,/primary key\(user_id,kind,award_key\)/i);
 assert.match(sql,/references auth\.users\(id\) on delete cascade/i);
 assert.match(sql,/enable row level security/i);
 assert.match(sql,/on conflict\(user_id,kind,award_key\) do nothing/i);
 assert.match(sql,/revoke all on top_companions_internal\.lifetime_awards from public,anon,authenticated/i);
 assert.match(sql,/revoke all on function top_companions_internal\.refresh_lifetime_points\(\) from public,anon,authenticated/i);
 assert.match(sql,/not exists\(select 1 from top_companions_internal\.opt_out/i);
 assert.match(sql,/not exists\(select 1 from public\.user_blocks/i);
 assert.match(sql,/language sql stable security invoker set search_path='' /i);
 assert.match(sql,/sathivo-lifetime-points-daily','35 18 \* \* \*'/);
 assert.doesNotMatch(sql,/delete from top_companions_internal\.snapshot|refresh_rankings\(/i);
});
test('profile presents only a verified lifetime total after account state is settled; ranking remains 30-day',async()=>{
 const profile=await read('js/companions-page.js'),ranking=await read('js/top-companions-page.js');
 assert.match(profile,/if\(!detailAuthReady\|\|detailAuthFailed\)return/);
 assert.match(profile,/const pointsClient=viewer\?client:publicClient/);
 assert.match(profile,/rpc\('public_companion_lifetime_points',\{p_public_id:r\.public_id\}\)/);
 assert.match(profile,/data==null\|\|!Number\.isSafeInteger\(points\)\|\|points<100/);
 assert.match(profile,/Lifetime Points/);
 assert.match(ranking,/rpc\('top_companions_rankings'/);
 assert.match(ranking,/30-day points/);
});
