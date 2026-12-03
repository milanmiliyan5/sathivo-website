import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
test('booking RPC serializes exact active requests while preserving participant access',async()=>{
 const sql=await read('supabase/migrations/20261203122406_deduplicate_exact_active_booking_rpc_requests.sql');
 assert.match(sql,/pg_advisory_xact_lock/);
 assert.match(sql,/b\.customer_id = uid and b\.companion_id = companion_row\.user_id/);
 assert.match(sql,/b\.status in \('pending','accepted'\)/);
 assert.match(sql,/b\.requested_for = p_requested_for and b\.duration_minutes = p_duration_minutes/);
 assert.match(sql,/b\.offered_hourly_rate = offer_rate and coalesce\(b\.note,''\) = coalesce\(p_note,''\)/);
 assert.ok(sql.indexOf('if found then return new_id')<sql.indexOf('insert into public.booking_requests'));
 assert.doesNotMatch(sql,/security definer/i);
});
test('both booking lists serialize concurrent reads and retain a trailing update',async()=>{
 for(const [file,readName,pendingName,dirtyName,disposedName,scheduleName] of [
 ['js/bookings-page.js','readBookings','loadPending','loadDirty','disposed','scheduleRefresh'],
 ['js/requests-page.js','readRequests','requestLoad','requestDirty','requestDisposed','scheduleRequestRefresh']]){
  const source=await read(file);const pending=[];
  const ctx=vm.createContext({[pendingName]:null,[dirtyName]:false,[disposedName]:false,[readName]:()=>new Promise(r=>pending.push(r)),[scheduleName]:()=>{}});
  vm.runInContext(source.slice(source.indexOf('function load(){'),source.indexOf('function '+scheduleName+'(){')),ctx);
  const first=ctx.load(),second=ctx.load();assert.equal(first,second);assert.equal(pending.length,1);
  pending.shift()();await new Promise(r=>setImmediate(r));assert.equal(pending.length,1);
  pending.shift()();await first;assert.equal(ctx[pendingName],null);
  assert.match(source,/\.eq\('id',id\)\.eq\('status',expected\)\.select\('id,status'\)\.maybeSingle\(\)/);
  assert.match(source,/if\(!data\|\|data\.status!==status\)/);
 }
});
test('receipt lookup is serialized and cannot overwrite in-progress verification',async()=>{
 const source=await read('js/contribution-page.js');let calls=0,resolve;const receipts=[];
 const ctx=vm.createContext({pendingId:'order',busy:false,checkoutOpen:false,verifyInFlight:false,lastReceiptCheck:0,receiptUserId:'u',state(){},status(){},api:()=>{calls++;return new Promise(r=>{resolve=r;});},displayReceipt:r=>receipts.push(r),sessionStorage:{setItem(){},getItem(){},removeItem(){}},pendingKey:()=> 'scope'});
 vm.runInContext(source.slice(source.indexOf('async function check(){'),source.indexOf('function recoverReceipt(){')),ctx);
 const first=ctx.check();await ctx.check();assert.equal(calls,1);
 ctx.verifyInFlight=true;resolve({status:'pending'});await first;assert.equal(receipts.length,0);assert.equal(ctx.busy,true);
 ctx.verifyInFlight=false;ctx.busy=false;ctx.checkoutOpen=true;await ctx.check();assert.equal(calls,1);
 assert.match(source,/function pendingKey\(\)\{return 'sathivo\.contribution\.pending\.'\+receiptUserId\}/);
 assert.match(source,/if\(verifyInFlight\|\|pendingId!==o\.id\)return/);
 assert.match(source,/if\(!allowed\|\|busy\|\|pendingId\)return/);
});
