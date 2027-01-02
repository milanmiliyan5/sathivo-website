import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {requestDeliveryCards} from '../js/admin-system-health.js';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const source=path=>read(path).replace(/^import .*;$/gm,'').replace(/^export /gm,'');

function fixture(permission='default',subscription=null){
 const enable={},later={focus(){}},note={},stored=new Map(),calls=[];
 const box={hidden:true,dataset:{offerFor:'a'},querySelector:s=>s==='[data-enable-alerts]'?enable:s==='[data-later]'?later:note};
 const ctx={
  window:{Notification:{},PushManager:{}},Notification:{permission},
  navigator:{serviceWorker:{getRegistration:async()=>({pushManager:{getSubscription:async()=>subscription}})}},
  sessionStorage:{getItem:k=>stored.get(k),setItem:(k,v)=>stored.set(k,v)},
  subscriptionUsesCurrentKey:s=>s.valid,enableDevicePush:async id=>calls.push(id)
 };
 vm.runInNewContext(source('js/booking-alert-offer.js'),ctx);
 return {box,enable,later,note,calls,show:()=>ctx.offerBookingAlerts(box,'a')};
}
test('only active published companions are offered push, with a per-session dismissal and no automatic opt-in',async()=>{
 assert.match(read('js/profile-page.js'),/companion&&visibility.published&&visibility.active\?user.id/);
 for(const f of [fixture('denied'),fixture('granted',{valid:true})]){
  await f.show();assert.equal(f.box.hidden,true);assert.deepEqual(f.calls,[]);
 }
 const f=fixture();
 await f.show();assert.equal(f.box.hidden,false);assert.deepEqual(f.calls,[]);
 f.later.onclick();await f.show();assert.equal(f.box.hidden,true);assert.deepEqual(f.calls,[]);
 const stale=fixture('granted');const wait=stale.show();stale.box.dataset.offerFor='';await wait;
 assert.equal(stale.box.hidden,true);
 const g=fixture('granted',{valid:false});await g.show();
 await Promise.all([g.enable.onclick(),g.enable.onclick()]);
 assert.deepEqual(g.calls,['a']);assert.equal(g.enable.hidden,true);
});
test('push registration stops if the account changed after publication',async()=>{
 const ctx={window:{Notification:{},PushManager:{}},navigator:{serviceWorker:{}},Notification:{permission:'granted'},
  document:{querySelectorAll:()=>[]},getSathivoClient:async()=>({auth:{getUser:async()=>({data:{user:{id:'other'}}})}})};
 vm.runInNewContext(source('js/push-settings.js'),ctx);
 await assert.rejects(ctx.enableDevicePush('publisher'),/sign in again/);
});
test('visible reminder expires and clears on sign out without extra booking reads',async()=>{
 const title={},detail={},reminder={hidden:true,querySelector:s=>s==='strong'?title:detail};
 let result,stop,refresh,expire,reads=0;
 const channel={on(){return this},subscribe(){return this}};
 const ctx={document:{querySelector:s=>s==='[data-booking-reminder]'?reminder:null},clearTimeout,
  getSathivoClient:async()=>({channel:()=>channel,removeChannel(){}}),
  watchNavigation:(c,read,mount)=>{stop=mount({id:'test'}).stop},
  createRefreshQueue:fn=>{refresh=fn;return {request(){},start(){},stop(){}}},
  pendingBookingCount:async()=>{reads++;return result},
  scheduleBookingDeadline:(rows,fn)=>{expire=fn}};
 vm.runInNewContext(source('js/header-requests.js'),ctx);
 await new Promise(resolve=>setImmediate(resolve));
 result={count:2,data:[{requested_for:new Date(Date.now()+60000).toISOString()}]};
 await refresh();assert.equal(reads,1);assert.equal(reminder.hidden,false);
 assert.match(title.textContent,/2 booking requests/);assert.match(detail.textContent,/IST/);
 expire();assert.equal(reminder.hidden,true);
 await refresh();stop();assert.equal(reminder.hidden,true);
 await refresh();assert.equal(reminder.hidden,true);
 assert.match(read('companions.html'),/data-booking-reminder href="requests.html\?view=received"/);
});
test('request delivery counts separate channels, retries, no device and unavailable summaries',()=>{
 const rows=requestDeliveryCards({channels:[
  {phase:'initial',channel:'web',outcome:'sent',n:2},{phase:'retry',channel:'web',outcome:'sent',n:1},
  {phase:'initial',channel:'android',outcome:'no_device',n:5}
 ],pending_reminders:{bookings:4,with_acceptance:3,email_due:1}});
 assert.match(rows[0][1],/^2 accepted/);assert.match(rows[0][2],/Retry accepted 1/);
 assert.match(rows[1][2],/No device 5/);assert.match(rows[1][2],/Failed 0/);
 assert.equal(rows[2][1],'3 / 4');assert.ok(requestDeliveryCards().every(row=>row[1]==='—'));
 const sql=read('supabase/migrations/20270102035205_owner_request_delivery.sql');
 assert.match(sql,/role='owner'/);assert.match(sql,/where event='request'/);
 assert.match(sql,/stage between 1 and 9/);assert.match(sql,/count\(distinct booking_id\) filter/);
 assert.doesNotMatch(sql,/\bgrant\b|\binsert into\b/i);
});
