import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {prepareGoogleReferral,captureGoogleReferral,clearGoogleReferral} from '../js/google-referral.js';
const code='A'.repeat(32);
const ticket=code+'.1760000000000000.'+'a'.repeat(32)+'.'+'b'.repeat(64);
const memory=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k),size:()=>m.size}};
test('normal Google login makes no referral request',async()=>{
 const s=memory();const client={rpc:()=>{throw Error('unexpected RPC')}};
 assert.equal(await prepareGoogleReferral(client,s,undefined),'none');
 assert.equal(await captureGoogleReferral(client,s),'none');assert.equal(s.size(),0);
});
test('signed ticket goes through verified callback only once',async()=>{
 const s=memory(),calls=[];
 const client={rpc:async(name,args)=>{calls.push([name,args]);return {data:name.endsWith('_start')?ticket:true}}};
 assert.equal(await prepareGoogleReferral(client,s,code),'ready');
 assert.equal(await captureGoogleReferral(client,s),'captured');
 assert.equal(await captureGoogleReferral(client,s),'none');
 assert.deepEqual(calls,[['sathivo_referral_google_start',{p_code:code}],['sathivo_referral_google_capture',{p_ticket:ticket}]]);
});
test('closed campaign and malformed token cannot retain an old ticket',async()=>{
 const s=memory();
 assert.equal(await prepareGoogleReferral({rpc:async()=>({data:ticket})},s,code),'ready');
 assert.equal(await prepareGoogleReferral({rpc:async()=>({data:null})},s,code),'closed');
 assert.equal(s.size(),0);
 await assert.rejects(prepareGoogleReferral({rpc:async()=>({data:'bad'})},s,code));
 assert.equal(s.size(),0);
});
test('network failure keeps the ticket for a retry; server denial clears it',async()=>{
 const s=memory();await prepareGoogleReferral({rpc:async()=>({data:ticket})},s,code);
 assert.equal(await captureGoogleReferral({rpc:async()=>({error:{message:'offline'}})},s),'retry');
 assert.equal(s.size(),1);
 assert.equal(await captureGoogleReferral({rpc:async()=>({data:false})},s),'not-eligible');
 assert.equal(s.size(),0);clearGoogleReferral(s);
});
test('server and frontend enforce the new-account and qualifying profile rules',async()=>{
 const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');
 const [sql,account,profile,presence]=await Promise.all(['backend/referral-google-oauth-staged.sql','js/account-page.js','js/profile-page.js','js/site-presence.js'].map(read));
 assert.match(sql,/joined<issued/);assert.match(sql,/raw_app_meta_data->>'provider'='google'/);
 assert.match(sql,/google_ticket text unique/);assert.match(sql,/not sathivo_referrals\.eligible\(uid\)/);
 assert.match(sql,/not public\.sathivo_referral_open\(\)/);assert.match(sql,/on conflict do nothing/);
 assert.match(sql,/grant execute on function public\.sathivo_referral_google_capture\(text\) to authenticated/);
 assert.match(account,/prepareGoogleReferral\(appClient,sessionStorage,pendingReferralCode\(\)\)/);
 assert.ok(account.indexOf('const result=await finishGoogle(')<account.indexOf('const referral=await captureGoogleReferral(client,sessionStorage)'));
 assert.match(profile,/visibility\.published&&visibility\.active&&companion&&data\.gender==='female'/);
 assert.match(presence,/app_metadata\?\.provider!=='google'/);
});
