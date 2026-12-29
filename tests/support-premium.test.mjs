import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('premium help page retains all request fields, limits and safety routes',()=>{
 const h=read('support.html'),css=read('support-premium.css'),js=read('js/support-page.js');
 assert.match(h,/support-premium\.css\?v=20261229-1/);
 assert.match(h,/class="sathivo-2d support-premium"/);
 for(const id of ['support-status','support-form','support-email','support-category','support-subject','support-message','support-website'])assert.equal((h.match(new RegExp('id="'+id+'"','g'))||[]).length,1,id);
 for(const value of ['account','privacy','safety','technical','feedback','other'])assert.match(h,new RegExp('<option value="'+value+'"'));
 assert.match(h,/name="email" type="email" autocomplete="email" maxlength="254"/);
 assert.match(h,/name="subject" maxlength="120" minlength="3"/);
 assert.match(h,/name="message" minlength="10" maxlength="3000"/);
 assert.match(h,/name="website" tabindex="-1" autocomplete="off"/);
 assert.match(h,/Do not send passwords, OTP codes, card details or government ID numbers/);
 assert.match(h,/For child-safety concerns, choose Safety report, use the subject Child Safety, and describe the concern without attaching or forwarding suspected illegal imagery/);
 assert.match(h,/visible only to authorized Sathivo admins/);
 assert.equal((h.match(/class="support-quick-row"/g)||[]).length,7);
 for(const href of ['mailto:sathivoofficial@gmail.com','account.html#forgot','safety.html','safety.html#child-safety','privacy.html','feedback.html','delete-account.html'])assert.ok(h.includes('class="support-quick-row" href="'+href+'"'),href);
 assert.match(h,/role="status" aria-live="polite"/);
 assert.match(js,/client\.functions\.invoke\('submit-support',\{body\}\)/);
 assert.match(js,/button\.disabled=true/);
 assert.match(js,/case_id/);
 assert.match(css,/body\.support-premium\.sathivo-2d/);
 assert.match(css,/grid-template-columns:minmax\(0,1fr\)/);
 for(const file of ['support-chat.html','feedback.html','account.html'])assert.doesNotMatch(read(file),/support-premium\.css/);
});

test('sign-in and booking help is available without submitting the support form',()=>{
 const h=read('support.html').split('</form>')[1];
 assert.match(h,/<details><summary>Signed in but missing a booking/);
 assert.match(h,/href="booking-status-help\.html"/);
 assert.match(h,/<details><summary>Stuck during sign-in/);
});
