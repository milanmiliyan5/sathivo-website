import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
test('guest login theme preserves all auth routes, forms and consent gates',async()=>{
 const h=await read('account.html'),css=await read('auth-premium.css');
 assert.match(h,/auth-premium\.css\?v=20261215-create-account-1/);
 assert.match(css,/body\.account-page\.sathivo-2d:not\(\.account-hub-active,\.auth-pending\)\{color-scheme:light;background:#fcf9f4/);
 assert.match(css,/\.auth-premium-brand,\.auth-premium-trust,\.auth-premium-legal\{display:none\}/);
 for(const panel of ['login','signup','forgot','verify-email','otp','new-password','account'])assert.equal((h.match(new RegExp('data-panel="'+panel+'"','g'))||[]).length,1,panel);
 for(const id of ['login-form','signup-form','recovery-form','verification-form','otp-form','password-form','account-tabs','account-status','account-boundaries'])assert.equal((h.match(new RegExp('id="'+id+'"','g'))||[]).length,1,id);
 assert.equal((h.match(/data-google-signin disabled/g)||[]).length,2);
 assert.match(h,/name="adult" required/);
 assert.match(h,/name="boundaries" required/);
 assert.match(h,/name="nearby_email_opt_in"/);
 assert.match(h,/autocomplete="current-password"/);
 assert.match(h,/autocomplete="one-time-code"/);
 assert.match(h,/data-email-send/);
 assert.match(h,/data-toggle-password="login-password"/);
 assert.match(h,/auth-new-account[\s\S]*?data-route="signup"/);
 assert.match(h,/auth-premium-legal[\s\S]*?href="privacy.html"[\s\S]*?href="terms.html"[\s\S]*?href="support.html"/);
 assert.match(h,/id="account-boundaries"[\s\S]*?strictly platonic companionship/);
 assert.match(css,/\.form-submit:disabled/);
 assert.doesNotMatch(css,/prefers-color-scheme:dark/);
 assert.doesNotMatch(await read('profile.html'),/auth-premium\.css/);
});

test('compact Google recommendation stays outside the official button and within its existing visibility gate',async()=>{
 const h=await read('account.html'),css=await read('auth-premium.css');
 const entries=[...h.matchAll(/<div class="google-entry" data-google-entry hidden>([\s\S]*?)<div class="google-divider">/g)];
 assert.equal(entries.length,2);
 for(const [,entry] of entries){
  assert.match(entry,/^<p class="google-recommendation">[\s\S]*?Recommended for quick sign-in<\/span><\/p><button type="button" class="google-signin" data-google-signin disabled>/);
  const button=entry.match(/<button[\s\S]*?<\/button>/)?.[0];
  assert.ok(button);
  assert.match(button,/Continue with Google<\/button>$/);
  assert.doesNotMatch(button,/Recommended/);
  assert.match(button,/<svg width="20" height="20"/);
 }
 assert.match(css,/\.google-signin\{box-sizing:border-box;height:46px;min-height:46px/);
 assert.match(css,/\.google-signin svg\{width:20px;height:20px;flex:0 0 20px\}/);
 assert.match(css,/\.google-recommendation\{[^}]*font-size:\.72rem/);
 const js=await read('js/account-page.js');
 assert.match(js,/for\(const control of googleControls\)control\.hidden=!googleEnabled/);
});

test('login puts the full-width signup link below sign in and hides the redundant branding only on login',async()=>{
 const h=await read('account.html'),css=await read('auth-premium.css');
 const login=h.slice(h.indexOf('<section data-panel="login"'),h.indexOf('<section data-panel="signup"'));
 assert.doesNotMatch(h,/class="auth-create-top"/);
 assert.match(login,/type="submit">Sign in<\/button>[\s\S]*?<\/form>[\s\S]*?class="auth-new-account"[\s\S]*?href="#signup" data-route="signup" class="auth-create-account form-link"[\s\S]*?Create New Account<\/a>/);
 assert.match(login,/href="#verify-email" data-route="verify-email"/);
 assert.match(css,/:has\(\[data-panel="login"\]:not\(\[hidden\]\)\) \.auth-premium-logo,[^{}]*\.auth-premium-brand>p\{display:none\}/);
 assert.match(css,/a\.auth-create-account\{[^}]*width:100%;min-height:50px/);
 assert.match(h,/class="auth-home-back"/);
});
