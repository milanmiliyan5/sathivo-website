import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
test('premium Account groups existing actions without changing permissions',async()=>{
 const html=await read('account.html'),css=await read('account-premium.css');
 const home=html.split('data-account-screen="home"')[1].split('data-account-screen="public-preview"')[0];
 assert.match(html,/account-premium\.css\?v=20261216-invite-card-1/);
 assert.match(css,/:is\(\.account-hub-active,\.auth-pending\)\{color-scheme:light;background:#fcf9f4/);
 assert.match(home,/account-identity-name-row"><strong id="account-name">[^<]+<\/strong><button class="account-public-preview-pill"/);
 for(const id of ['account-name','account-email','account-email-verification','account-avatar-photo','private-referral-entry','signout'])assert.equal((home.match(new RegExp('id="'+id+'"','g'))||[]).length,1,id);
 for(const label of ['Your account','Preferences','Support &amp; community'])assert.ok(home.includes('aria-label="'+label+'"'),label);
 assert.match(home,/id="private-referral-entry"[^>]*hidden/);
 assert.match(css,/#private-referral-entry\[hidden\]\{display:none!important\}/);
 assert.match(css,/clip-path:inset\(50%\)/);
 const sk=html.split('class="account-loading-skeleton"')[1].split('class="account-loading-accessible"')[0];
 assert.equal((sk.match(/account-hub-row account-skeleton-row/g)||[]).length,9);
 assert.equal((sk.match(/account-skeleton-group-label/g)||[]).length,3);
 assert.doesNotMatch(sk,/account-email|private-referral-entry|data-account-open/);
 assert.doesNotMatch(css,/data-panel="login"|google-signin|prefers-color-scheme:dark/);
 assert.doesNotMatch(await read('profile.html'),/account-premium\.css/);
});

test('private invite card sits immediately after account identity and remains gated',async()=>{
 const h=await read('account.html'),j=await read('js/account-page.js'),c=await read('account-premium.css');
 const home=h.split('data-account-screen="home"')[1].split('data-account-screen="public-preview"')[0];
 assert.ok(home.indexOf('account-hub-identity')<home.indexOf('id="private-referral-entry"'));
 assert.ok(home.indexOf('id="private-referral-entry"')<home.indexOf('aria-label="Your account"'));
 assert.match(home,/id="private-referral-entry"[^>]*hidden/);
 assert.match(home,/Earn up to ₹100/);assert.match(home,/Invite 3 female friends\. Grow together\./);assert.match(home,/Private test · No real payouts/);
 assert.match(home,/id="account-referral-progress" max="3" value="0"/);
 assert.match(j,/safety_id==='STV-E5883C60'&&data.gender==='female'&&data.adult_confirmed===true/);
 assert.match(j,/current\(\)&&!r.error&&r.data\?\.test_mode===true&&r.data\?\.preview_version===2/);
 assert.match(c,/#private-referral-entry\[hidden\]\{display:none!important\}/);
});
