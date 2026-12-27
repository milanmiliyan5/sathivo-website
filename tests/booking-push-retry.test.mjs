import test from 'node:test';
import assert from 'node:assert/strict';
import {retryDelay,retryOnce} from '../supabase/functions/send-booking-push/retry.mjs';
test('only explicit transient rejects receive bounded delay',()=>{
 assert.equal(retryDelay(503,null,0,0),10000);
 assert.equal(retryDelay(429,null,0,0),60000);
 assert.equal(retryDelay(503,'20',0,0),20000);
 assert.equal(retryDelay(503,'120',0,0),null);
 assert.equal(retryDelay(503,'bad',0,0),null);
 for(const code of [0,200,400,401,403,404,410,500])assert.equal(retryDelay(code,null,0,0),null);
});
test('retry rechecks eligibility, sends only once, reports ambiguous errors',async()=>{
 let n=0;const job={wait:10000,run:async()=>{n++;return 'sent'}};
 assert.equal(await retryOnce(job,async()=>false,async()=>{}),'skipped');assert.equal(n,0);
 assert.equal(await retryOnce(job,async()=>true,async()=>{}),'sent');assert.equal(n,1);
 assert.equal(await retryOnce({wait:10000,run:async()=>{throw Error('network')}},async()=>true,async()=>{}),'unknown');
});
