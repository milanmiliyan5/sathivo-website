import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
test('private referral V2 is restricted to one adult female account and simulation only',async()=>{
 const a=await read('js/account-page.js'),j=await read('js/referrals-page.js'),h=await read('referrals.html'),s=await read('backend/referral-preview-v2-staged.sql');
 assert.match(a,/safety_id==='STV-E5883C60'&&data.gender==='female'&&data.adult_confirmed===true/);
 assert.match(a,/preview_version===2/);assert.match(j,/preview_version===2/);
 assert.match(j,/tiers=\[\[1,0\],\[2,0\],\[3,25\]\]/);assert.match(j,/n>=3/);assert.match(j,/\?test_ref=/);assert.match(h,/₹100/);assert.match(h,/No real cash rewards or payouts/);
 assert.match(s,/least\(approved\+1,3\)/);assert.match(s,/p\.approved\*25/);assert.doesNotMatch(s,/STV-FFDDCA24/);
});
