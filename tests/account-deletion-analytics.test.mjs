import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {csvCell,initDeletions,refreshDeletions} from '../js/admin-deletions.js';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
test('optional reason, feedback disclosure and post-success server event',async()=>{
 const html=await read('delete-account.html'),js=await read('js/delete-account-page.js'),edge=await read('supabase/functions/delete-my-account/index.ts');
 assert.match(html,/id="delete-reason"/);assert.match(html,/id="delete-feedback" maxlength="500"/);assert.doesNotMatch(html,/id="delete-reason"[^>]*required/);
 assert.match(js,/reason:\$\('delete-reason'\)\.value/);
 assert.ok(edge.indexOf('if (deleteError) throw deleteError;')<edge.indexOf('from("account_deletion_events").insert'));
 const insert=edge.split('from("account_deletion_events").insert')[1].split('});')[0];assert.doesNotMatch(insert,/user_id|email|display_name/);
});
test('owner-only database analytics and safe CSV',async()=>{
 const s=await read('supabase/migrations/20261126091135_account_deletion_analytics.sql');assert.match(s,/enable row level security/);assert.match(s,/a.role='owner'/);assert.match(s,/revoke all/);assert.doesNotMatch(s,/user_id uuid/);
 assert.equal(csvCell('=1+1'),'"\'=1+1"');assert.equal(csvCell('hello "world"'),'"hello ""world"""');
});
test('dashboard owner analytics wired into manual refresh',async()=>{
 assert.match(await read('admin.html'),/id="deletions-section" hidden/);assert.match(await read('js/admin-page.js'),/refreshDeletions\(client\)/);
 assert.match(await read('js/admin-deletions.js'),/account_deletion_events/);
});

test('owner deletion section loads on click, hash navigation and direct links without refreshing all',async()=>{
 const page=await read('js/admin-page.js'),html=await read('admin.html');
 assert.match(page,/if\(section==='deletions-section'\)\{\s*if\(client&&user&&founder\)await refreshDeletions\(client\);\s*return;/);
 assert.match(page,/if\(initialSection==='deletions-section'\|\|sidebarBadgeSections\[initialSection\]\)/);
 assert.match(page,/if\(section==='deletions-section'\|\|sidebarBadgeSections\[section\]\)/);
 assert.match(html,/js\/admin-page\.js\?v=20261220-deletions-auto-load-1/);
});
test('deletion history denies uninitialized loads, coalesces concurrent loads and retries after failure',async()=>{
 const old=globalThis.document, nodes=new Map();
 function element(){return {style:{},append(){},replaceChildren(){},setAttribute(){}};}
 globalThis.document={getElementById(id){if(!nodes.has(id))nodes.set(id,element());return nodes.get(id)},createElement:element};
 try{
  let calls=0,resolve;
  const client={from(table){assert.equal(table,'account_deletion_events');calls++;return {select(){return this},lte(){return this},order(){return this},range(){return new Promise(r=>{resolve=r})}}}};
  assert.equal(await refreshDeletions(client),true);assert.equal(calls,0);
  initDeletions();
  const a=refreshDeletions(client),b=refreshDeletions(client);assert.equal(a,b);assert.equal(calls,1);
  resolve({error:new Error('offline')});assert.equal(await a,false);
  assert.match(nodes.get('deletions-status').textContent,/unavailable/);
  const retry=refreshDeletions(client);assert.equal(calls,2);
  resolve({data:[{deleted_at:'2026-12-20T07:44:50Z',account_kind:'customer',account_age_days:2,reason:'no_responses',feedback:null}]});
  assert.equal(await retry,true);assert.equal(nodes.get('deletions-total').textContent,1);
  assert.match(nodes.get('deletions-status').textContent,/1 recorded deletions/);
 }finally{globalThis.document=old;}
});
