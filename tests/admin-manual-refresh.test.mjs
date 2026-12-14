import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');

test('Admin has one global manual data refresh button covering every section',async()=>{
 const html=await read('admin.html');
 const page=await read('js/admin-page.js');
 assert.match(html,/id="refresh-dashboard"[^>]*>↻ Refresh All/);
 assert.equal((html.match(/id="refresh-dashboard"/g)||[]).length,1);
 assert.doesNotMatch(html,/id="contribution-admin-refresh"/);
 assert.match(html,/Updated with the top Refresh All button/);
 for(const section of ['overview','users-section','bookings-section','support-section','feedback-section','contributions-section','reports-section','listings-section']){
   assert.match(html,new RegExp('id="'+section+'"'));
 }
 assert.match(page,/\$\('refresh-dashboard'\)\.addEventListener\('click',\(\)=>void refreshAll\(\)\)/);
 assert.match(page,/Promise\.allSettled\(\[load\(\),loadStats\(\),refreshContributions\(client\),refreshSidebarBadges\(\),founder\?\.refresh\(\),includeHistory\?refreshDeletions\(client\):Promise\.resolve\(true\),refreshOfficialInbox\(client\),refreshPrivateMediaStats\(\),includeHistory\?founder\?\.refreshAudit\(\):Promise\.resolve\(true\)\]\)/);
 assert.match(page,/await refreshAll\(\{includeHistory:false\}\);startPresence\(\)/);
});
test('Admin does not automatically fetch all records every few seconds or on section navigation',async()=>{
 const page=await read('js/admin-page.js');
 const badges=await read('js/admin-sidebar-badges.js');
 const contributions=await read('js/admin-contributions.js');
 // Only explicit local photo and voice preview expiry timers are allowed; neither fetches data.
 assert.equal((page.match(/setTimeout\(hide,30000\)/g)||[]).length,1);
 assert.equal((page.match(/setTimeout\(hide,60000\)/g)||[]).length,1);
 assert.doesNotMatch(page.replace('setTimeout(hide,30000)','').replace('setTimeout(hide,60000)',''),/startBadgeUpdates|startSidebarBadgePolling|setInterval\s*\(|setTimeout\s*\(/);
 assert.doesNotMatch(badges,/setInterval\s*\(|setTimeout\s*\(|visibilitychange|addEventListener\('focus'/);
 assert.doesNotMatch(page,/refreshAll\(false\)/);
 assert.match(page,/async function onSidebarSectionSelected\(section\)/);
 const route=page.split('async function onSidebarSectionSelected(section)')[1].split('let statsRequest=null')[0];
 assert.doesNotMatch(route,/refreshAll\s*\(|fetchStats\s*\(|\bload\s*\(|refreshSidebarBadges\s*\(/);
 assert.doesNotMatch(contributions,/contribution-admin-refresh/);
});
test('User action updates its row locally; no full data fetch until owner clicks Refresh',async()=>{
 const page=await read('js/admin-page.js');
 for(const method of ['setSupport','setReport','setListing']){
   const block=page.split('async function '+method+'(')[1].split('\n}')[0];
   assert.doesNotMatch(block,/refreshAll/);
 }
 const reopen=page.split('async function adminReopen(')[1].split('\n}')[0];
 assert.doesNotMatch(reopen,/refreshAll/);
 assert.match(page,/badgeCounts=\{\.\.\.badgeCounts,\[key\]:0\}/);
 assert.match(page,/p_seen_through:badgeSnapshot/);
});
test('Online presence remains subscribed but only updates displayed snapshot on initial sync and manual refresh',async()=>{
 const html=await read('admin.html'),page=await read('js/admin-page.js');
 assert.match(html,/Online snapshot/);
 assert.match(html,/Manual updates/);
 assert.match(page,/if\(!initialSnapshotShown\)\{initialSnapshotShown=true;updateOnline\(\);\}/);
 assert.doesNotMatch(page,/event:'join'/);
 assert.doesNotMatch(page,/event:'leave'/);
});

test('detailed activity logs only load after an explicit refresh',async()=>{
 const html=await read('admin.html'),module=await read('js/founder-controls.js');
 assert.match(html,/id="founder-audit-refresh"/);
 assert.match(html,/id="founder-audit-status"/);
 const controls=module.split('async function load(){')[1].split('function refreshAudit(){')[0];
 assert.doesNotMatch(controls,/from\('founder_audit'\)/);
 assert.equal((module.match(/from\('founder_audit'\)/g)||[]).length,1);
 assert.match(module,/auditButton\.addEventListener\('click',\(\)=>void refreshAudit\(\)\)/);
 assert.match(module,/if\(auditRequest\)return auditRequest/);
 assert.match(module,/\.limit\(50\)/);
});

test('listing moderation requires explicit confirmation and a confirmed server row',async()=>{
 const page=await read('js/admin-page.js');
 const block=page.split('async function setListing(')[1].split('\n}')[0];
 assert.ok(block.includes('if(input===null)return;'));
 assert.ok(block.includes('note.length<5||note.length>500'));
 assert.ok(block.includes("if(!confirm('Suspend the public listing"));
 assert.ok(block.includes(".eq('moderation_status',current.moderation_status).select("));
 assert.ok(block.includes('if(!error&&data)'));
});

test('Reported photo preview is explicit, owner-only and short-lived',async()=>{
 const page=await read('js/admin-page.js'),edge=await read('supabase/functions/review-reported-photo/index.ts');
 assert.ok(page.includes("if(!founder||!['open','reviewed'].includes(r.status))"));
 assert.ok(page.includes("if(childSafetyReport(r))"));
 assert.ok(page.includes("if(data.view_once)"));
 assert.ok(page.includes("body:{report_id:r.id}"));
 assert.ok(page.includes("URL.revokeObjectURL(blobUrl)"));
 assert.ok(page.includes("setTimeout(hide,30000)"));
 assert.ok(edge.includes("caller.auth.getUser(token)"));
 assert.ok(edge.includes('caller.rpc("authorize_reported_photo_review"'));
 assert.ok(edge.includes('createSignedUrl(path,30)'));
 assert.ok(!edge.includes('body.photo_path'));
});
