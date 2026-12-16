import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
test('public dashboard uses authoritative wallet, not test balances',async()=>{
 const page=await read('js/referrals-page.js'), wallet=await read('js/referrals-public.js'),html=await read('referrals.html');
 assert.match(page,/real.data\?\.visible===true&&real.data\?\.test_mode!==true/);
 assert.match(html,/id="ref-public-content" hidden/);
 assert.match(wallet,/data\.available/);
 assert.match(wallet,/data\.can_invite===true/);
 assert.match(wallet,/sathivo_referral_request_payout/);
 assert.doesNotMatch(wallet,/sathivo_referral_preview_action|innerHTML/);
 assert.match(wallet,/p_name:name.value.trim\(\),p_upi:upi.value.trim\(\)/);
});
test('Google referral capture occurs before onboarding and activity retries after profile save',async()=>{
 const a=await read('js/account-page.js'),p=await read('js/profile-page.js'),s=await read('js/site-presence.js');
 assert.ok(a.indexOf('sathivo_referral_google_start')<a.indexOf('const target=await beginGoogle'));
 assert.ok(a.indexOf('sathivo_referral_google_capture')<a.indexOf('if(result.needsSetup)'));
 assert.match(p,/client.rpc\('sathivo_referral_activity'\)/);
 assert.match(s,/app_metadata\?\.provider!=='google'/);
});
test('admin payment remains manual with reservation and confirmation',async()=>{
 const a=await read('js/admin-referrals.js');
 assert.match(a,/Reserve for manual payment/);
 assert.match(a,/p_action:'processing'/);
 assert.match(a,/p_action:'paid'/);
 assert.match(a,/Enter UTR only after the bank confirms/);
});
