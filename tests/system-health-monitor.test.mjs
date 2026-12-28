import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {probeStatus,countText,dispatchStatus,notificationMonitoringCards} from '../js/admin-system-health.js';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
test('owner only health section is lazy and unknown is not zero or healthy',async()=>{
 const html=await read('admin.html'),js=await read('js/admin-page.js'),loader=await read('js/admin-section-loader.js');
 assert.match(html,/id="health-nav"[^>]+hidden/);
 assert.match(html,/id="health-section" hidden/);
 assert.match(js,/if\(a\.data\.role==='owner'\)\{\$\('health-nav'\)\.hidden=false/);
 assert.match(loader,/'health-section':'health'/);
 assert.match(js,/health:\(\)=>loadSystemHealth\(client\)/);
 assert.equal(probeStatus('stale'),'Stale');
 assert.equal(probeStatus('unknown'),'Unknown');
 assert.equal(countText(null),'—');
 assert.equal(countText(0),'0');
});
test('health collection uses fixed public requests and privatized owner read',async()=>{
 const sql=await read('supabase/migrations/20261227171250_owner_system_health_monitor.sql');
 assert.match(sql,/primary key\(slot,probe\)/i);
 assert.match(sql,/pg_try_advisory_xact_lock/);
 assert.match(sql,/enable row level security/);
 assert.match(sql,/revoke all on function sathivo_monitor_internal\.tick\(\) from public,anon,authenticated/);
 assert.match(sql,/user_id=auth\.uid\(\) and role='owner'/);
 assert.match(sql,/net\.http_get\(url:='https:\/\/sathivo\.co\/'/);
 assert.match(sql,/auth\/v1\/health/);
 assert.match(sql,/rest\/v1\/rpc\/sathivo_referral_open/);
 assert.match(sql,/interval '15 minutes'/);
 assert.match(sql,/interval '14 days'/);
 assert.doesNotMatch(sql,/service_role|secret_key/i);
});

test('notification monitoring separates delivery failures, devices, and scheduler health',()=>{
 const rows=notificationMonitoringCards({booking_push_outcomes:[
 {channel:'web',phase:'initial',outcome:'sent',n:3},
 {channel:'android',phase:'initial',outcome:'failed',n:2},
 {channel:'web',phase:'initial',outcome:'no_device',n:10},
 {channel:'web',phase:'initial',outcome:'invalid',n:1}
 ],reminder_dispatch:{last:{result:'failed',http_status:401},http_pending:1,http_24h:{total:2,failed:1},events:{created:4,processed:1,waiting:2,processing:0,unfinished:1,aged_unclaimed:0,web_accepted:1,android_accepted:0}}});
 const byLabel=Object.fromEntries(rows.map(([label,value,note])=>[label,{value,note}]));
 assert.equal(byLabel['Push rejected / unknown'].value,'2');
 assert.equal(byLabel['No registered device'].value,'10');
 assert.equal(byLabel['Invalid devices'].value,'1');
 assert.equal(byLabel['Reminder scheduler'].value,'HTTP failed');
 assert.match(byLabel['Reminder scheduler'].note,/HTTP 401/);
 assert.equal(byLabel['Reminders waiting'].value,'2');
 assert.equal(byLabel['Reminders unfinished'].value,'1');
 assert.equal(dispatchStatus(null),'Awaiting first response');
 assert.equal(dispatchStatus({result:'ok'}),'HTTP accepted');
 assert.equal(notificationMonitoringCards({}).at(-1)[1],'—');
});
