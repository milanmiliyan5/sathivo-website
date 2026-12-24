import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {active,START,END,CAMPAIGN,canShow,claimMemberPopup} from '../js/christmas-greeting.js';
test('Christmas greeting is active only on December 25 in India',()=>{
 assert.equal(new Date(START).toISOString(),'2026-12-24T18:30:00.000Z');
 assert.equal(new Date(END).toISOString(),'2026-12-25T18:30:00.000Z');
 assert.equal(active(START-1),false);assert.equal(active(START),true);
 assert.equal(active(END-1),true);assert.equal(active(END),false);
});
test('does not interrupt splash, auth, another modal, forms or hidden tabs',()=>{
 function doc({hidden=false,modal=false,activeInput=false,entry=false}={}){
  return {hidden,visibilityState:hidden?'hidden':'visible',documentElement:{classList:{contains:k=>entry&&k==='sathivo-entry-pending'}},body:{classList:{contains:()=>false}},querySelector:()=>modal?{}:null,activeElement:{matches:()=>activeInput}};
 }
 assert.ok(canShow(doc(),{hash:''}));
 for(const d of [doc({hidden:true}),doc({modal:true}),doc({entry:true}),doc({activeInput:true})])assert.equal(canShow(d,{hash:''}),false);
 assert.equal(canShow(doc(),{hash:'#login'}),false);
});
test('member claim updates only own campaign and unseen popup, independently from read state',async()=>{
 const calls=[];let first=true;
 const chain={update(v){calls.push(['update',v]);return this},eq(k,v){calls.push(['eq',k,v]);return this},is(k,v){calls.push(['is',k,v]);return this},select(v){calls.push(['select',v]);const data=first?[{id:'notice'}]:[];first=false;return Promise.resolve({data,error:null})}};
 const client={from(t){calls.push(['from',t]);return chain}};
 assert.equal(await claimMemberPopup(client,'member',START),true);
 assert.equal(await claimMemberPopup(client,'member',START),false);
 assert.deepEqual(calls.slice(0,5),[['from','website_notifications'],['update',{popup_seen_at:new Date(START).toISOString()}],['eq','user_id','member'],['eq','campaign_key',CAMPAIGN],['is','popup_seen_at',null]]);
 assert.equal(await claimMemberPopup(client,'member',END),false);
 assert.equal(calls.length,12);
});
test('only home, Explore and Account include the greeting module and scoped styles',()=>{
 for(const p of ['index.html','companions.html','account.html']){
  const h=readFileSync(new URL('../'+p,import.meta.url),'utf8');
  assert.equal((h.match(/js\/christmas-greeting\.js/g)||[]).length,1);
  assert.match(h,/christmas-greeting\.css\?v=20261225-1/);
 }
});
