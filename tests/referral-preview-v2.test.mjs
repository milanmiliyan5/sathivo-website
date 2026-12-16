import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
test('private referral V2 is restricted to one adult female account and simulation only',async()=>{
 const a=await read('js/account-page.js'),j=await read('js/referrals-page.js'),h=await read('referrals.html'),s=await read('backend/referral-preview-v2-staged.sql');
 assert.match(a,/safety_id==='STV-E5883C60'&&data.gender==='female'&&data.adult_confirmed===true/);
 assert.match(a,/preview_version===2/);assert.match(j,/preview_version===2/);
 assert.match(j,/i<3/);assert.match(j,/n>=3/);assert.match(j,/\?test_ref=/);assert.match(h,/₹100/);assert.match(h,/No real cash rewards or payouts/);
 assert.match(s,/least\(approved\+1,3\)/);assert.match(s,/p\.approved\*25/);assert.doesNotMatch(s,/STV-FFDDCA24/);
});

test('reward preview clearly explains female referrals and manual review',async()=>{const h=await read('referrals.html'),c=await read('referrals.css');const hero=h.match(/<section class="ref-hero">[\s\S]*?<\/section>/)[0];for(const copy of ['Invite friends &amp; earn','Invite 3 female friends.','Private test · No real payouts'])assert.ok(hero.includes(copy),copy);assert.doesNotMatch(hero,/EXCLUSIVE FOR WOMEN/);assert.match(h,/She stays active for 7 days/);assert.match(h,/Get ₹25 after manual approval/);assert.match(c,/\.ref-friend-slots/);});

test('compact referral layout keeps the reward and controls without duplicate hero slogan',async()=>{const h=await read('referrals.html'),c=await read('referrals.css');assert.match(h,/ref-reward-amount">₹100/);assert.match(h,/₹25 per referral \+ ₹25 completion bonus/);assert.doesNotMatch(h,/Invite\. Earn\. Repeat\./);for(const id of ['ref-earned','ref-demo-available','ref-count','ref-open-withdraw','ref-invite','ref-test-controls'])assert.equal((h.match(new RegExp('id="'+id+'"','g'))||[]).length,1);assert.match(c,/min-height:44px/);assert.match(c,/padding:14px 14px calc\(100px \+ env\(safe-area-inset-bottom\)\)/);});
