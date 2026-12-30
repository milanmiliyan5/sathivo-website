import {assertVersionedAsset} from './versioned-asset.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');

test('private chat keeps its current DOM controls inside responsive two-column workspace',async()=>{
 const html=await read('chat.html'),css=await read('chat-premium.css');
 assert.match(html,/<div class="chat-workspace container" aria-label="Sathivo private messenger">/);
 assert.match(html,/<aside class="chat-inbox-panel" aria-label="Your booking conversations">/);
 assert.match(html,/id="chat-inbox-list"/);
 assert.match(html,/<main id="main" class="chat-shell">/);
 for(const id of ['chat-avatar','chat-title','presence-status','chat-booking-pill','messages','jump-latest','message-form','photo-input','photo-draft','view-once','message','send-message','safety-actions','report-user','block-user']){
   assert.match(html,new RegExp('id="'+id+'"'),id);
 }
 assert.match(css,/\.chat-workspace\{[\s\S]*?grid-template-columns:minmax\(275px,330px\) minmax\(0,1fr\)/);
 assert.match(css,/@media\(max-width:960px\)\{[\s\S]*?\.chat-inbox-panel\{display:none\}/);
 assert.match(css,/@media\(max-width:640px\)\{[\s\S]*?\.chat-workspace\{/);
 assert.match(html,/class="chat-context"/);
 assert.match(html,/href="safety\.html#first-meeting"/);
 assert.match(html,/href="privacy\.html"/);
});
test('desktop inbox is an authorized one-shot view of the existing booking chat list',async()=>{
 const js=await read('js/chat-page.js');
 assert.match(js,/async function loadDesktopInbox\(\)/);
 assert.match(js,/if\(!list\|\|!client\|\|!user\|\|!booking\|\|desktopInboxLoaded\|\|desktopInboxLoading/);
 assert.match(js,/matchMedia\('\(min-width: 961px\)'\)/);
 assert.match(js,/client\.rpc\('get_chat_list'\)/);
 assert.match(js,/withCurrentBookingNames\(client,data\|\|\[\]\)/);
 assert.match(js,/a\.href='chat\.html\?booking='\+encodeURIComponent\(r\.booking_id\)/);
 assert.match(js,/r\.booking_id===booking\.id/);
 assert.match(js,/void showChatAvatars\(client,avatarContacts\)/);
 const sidebar=js.split('async function loadDesktopInbox()')[1].split('\nfunction nearBottom()')[0];
 assert.doesNotMatch(sidebar,/\.insert\(|\.update\(|\.delete\(|setInterval\(/);
});
test('real messaging functionality and private media are preserved',async()=>{
 const html=await read('chat.html'),js=await read('js/chat-page.js');
 assert.match(js,/\.from\('booking_messages'\)\.insert\(/);
 assert.match(js,/sendStagedPhoto\(\)/);
 assert.match(js,/openViewOnce\(r\)/);
 assert.match(js,/client\.channel\('booking-messages:'\+booking\.id\)/);
 assert.match(js,/setupPresence\(\)/);
 assert.match(js,/sendTyping\(\)/);
 assert.match(js,/const state=deliveryLabel\(r\),tick=el\('span',state==='Sent'\?'✓':'✓✓'/);
 assert.match(js,/tick\.title=state;tick\.setAttribute\('aria-label',state\)/);
 assert.match(html,/id="publish-consent"|Private booking conversation/);
});

test('mobile bottom tabs are omitted only from individual conversation and composer gets the space',async()=>{
 const html=await read('chat.html'),css=await read('chat-premium.css');
 assert.doesNotMatch(html,/js\/mobile-nav\.js/);
 assert.match(html,/<a class="chat-back" href="chats\.html"/);
 assertVersionedAsset(html,'chat-premium.css','20261230');
 assert.match(css,/body\.sathivo-2d\.chat-premium \.mobile-bottom-nav\{display:none!important\}/);
 assert.match(css,/\.chat-workspace\{\s*height:max\(330px,calc\(100dvh - 96px\)\)/);
 assert.match(css,/body\.sathivo-2d\.chat-premium\.chat-input-focused \.chat-workspace\{/);
});

test('keyboard-safe mobile composer and paperclip preserve real photo attachment',async()=>{
 const html=await read('chat.html'),css=await read('chat-premium.css'),js=await read('js/chat-page.js');
 assert.match(html,/interactive-widget=resizes-content/);
 assert.match(html,/id="attach-photo"[^>]*><svg/);
 assert.match(html,/id="photo-input" type="file"/);
 assert.doesNotMatch(html,/>📷<\/button>/);
 assert.match(css,/top:var\(--chat-visible-top,0px\)!important/);
 assert.match(css,/height:var\(--chat-visible-vh,100dvh\)!important/);
 assert.match(css,/\.chat-input-focused \.chat-compose-hint\{display:none!important\}/);
 assert.match(css,/\.chat-input-focused \.directory-footer\{display:none!important\}/);
 assert.match(js,/viewport\?\.height\?\?window\.innerHeight/);
 assert.match(js,/viewport\?\.offsetTop\?\?0/);
 assert.match(js,/requestAnimationFrame\(syncChatKeyboard\)/);
 assert.match(js,/addEventListener\('blur',resetChatKeyboard\)/);
 assert.match(js,/\$\('attach-photo'\)\.onclick=\(\)=>\$\('photo-input'\)\.click\(\)/);
});

test('approved mobile chat 2.0 retains native chat features and visual accessibility',async()=>{
 const html=await read('chat.html'),css=await read('chat-premium.css'),js=await read('js/chat-page.js');
 assert.match(html,/class="chat-back-icon"/);
 assert.match(html,/class="chat-safety-icon"/);
 assert.match(html,/class="chat-mobile-subtitle">Private booking chat/);
 assert.match(html,/<div class="chat-compose-input"><button id="attach-photo"/);
 assert.match(html,/id="send-message"[^>]*aria-label="Send message or photo"[^>]* hidden><svg/);
 assert.doesNotMatch(html,/class="chat-send-label"/);
 assert.match(html,/id="view-once" type="checkbox"/);
 assert.match(css,/\.chat-head-top,[\s\S]*?\.chat-person-row\{display:contents!important\}/);
 assert.match(css,/\.site-header,[\s\S]*?\.directory-footer\{display:none!important\}/);
 assert.match(css,/\.chat-workspace \.messages \.message\.view-once-message\{/);
 assert.match(css,/\.chat-workspace \.chat-compose-input:focus-within/);
 assert.match(css,/overflow-x:hidden!important;overflow-y:auto!important/);
 assert.match(js,/classList\.toggle\('is-online',otherOnline\)/);
 assert.match(js,/n\.classList\.add\('view-once-message'\)/);
 assert.match(js,/show-message-options/);
 assert.match(js,/pointerdown/);
 assert.match(js,/openMessageDeleteOptions\(r\)/);
 assert.match(js,/openViewOnce\(r\)/);
 assert.match(js,/sendStagedPhoto\(\)/);
 assert.match(js,/setupPresence\(\)/);
 assert.match(js,/\.from\('booking_messages'\)\.insert\(/);
});

test('chat composer keeps only private conversation label and no redundant photo details',async()=>{
 const html=await read('chat.html'),css=await read('chat-premium.css');
 assert.match(html,/<div class="chat-compose-hint"><span>🔒 Private booking conversation<\/span><\/div>/);
 assert.doesNotMatch(html,/Photo privacy &amp; limits|chat-photo-tips/);
 assert.doesNotMatch(css,/chat-photo-tips/);
 assert.match(html,/id="view-once" type="checkbox"/);
 assert.match(html,/id="photo-input" type="file"/);
});

test('compact bubble styles target text content without resizing media',async()=>{
 const css=await read('chat-premium.css'),js=await read('js/chat-page.js');
 const compact=css.split('/* Compact text-only bubbles; media and deleted-message layouts stay unchanged. */')[1];
 assert.ok(compact);
 const selector='.message:has(>.message-text):not(.message-deleted)';
 assert.ok(compact.includes(selector+'{'));
 assert.ok(compact.includes(selector+'>.message-meta{'));
 assert.match(compact,/flex-wrap:wrap;align-items:flex-end/);
 assert.match(compact,/font-size:14px!important/);
 assert.match(compact,/font-size:13px!important/);
 assert.match(compact,/overflow-wrap:anywhere/);
 assert.match(compact,/margin-block-start:-4px/);
 assert.doesNotMatch(compact,/\.voice-message|\.message-caption|\.view-once-message/);
 assert.match(js,/n\.append\(el\('p',r\.body,'message-text'\)\)/);
 assert.match(js,/n\.classList\.add\('voice-message'\)/);
 assert.match(js,/n\.append\(el\('p',r\.body,'message-caption'\)\)/);
});

test('friendship wallpaper is a high-resolution local WebP restricted to the conversation background',async()=>{
 const css=await read('chat-premium.css');
 const asset=await readFile(new URL('../assets/chat-friendship-doodle-hd.webp',import.meta.url));
 assert.equal(asset.toString('ascii',0,4),'RIFF');
 assert.equal(asset.toString('ascii',8,12),'WEBP');
 assert.ok(asset.length>=300*1024&&asset.length<=600*1024);
 assert.match(css,/\.chat-workspace \.messages\{[^}]*background-color:#f7f1e5;[^}]*background-image:linear-gradient\(rgba\(247,241,229,\.65\),rgba\(247,241,229,\.65\)\),url\("assets\/chat-friendship-doodle-hd\.webp"\);[^}]*background-blend-mode:normal,luminosity;[^}]*background-size:520px 520px;[^}]*background-repeat:repeat/);
 assert.equal(css.split('assets/chat-friendship-doodle-hd.webp').length,2);
});

 test('photo attachment uses a modal preview without changing normal chat drafts or privacy',async()=>{
 const html=await read('chat.html'),js=await read('js/chat-page.js'),css=await read('chat-photo-preview.css');
 assert.match(html,/<dialog id="photo-draft" class="photo-preview-dialog"/);
 assert.match(html,/id="photo-caption"[^>]*maxlength="1000"/);
 assert.match(html,/id="send-photo"[^>]*type="button"/);
 assert.doesNotMatch(html,/Photo ready to send|Open one time only/);
 assert.match(css,/object-fit:contain/);
 assert.match(js,/\$\('photo-draft'\)\.showModal\(\)/);
 assert.match(js,/caption=\$\('photo-caption'\)\.value\.trim\(\)\.slice\(0,1000\)/);
 assert.match(js,/view_once:viewOnce/);
 assert.match(js,/if\(photoSending\|\|!selectedPhotoFile\|\|!canSendVoice\(\)/);
 assert.match(js,/if\(selectedPhotoFile!==file\|\|!canSendVoice\(\)\)/);
 assert.match(js,/addEventListener\('cancel',event=>\{event.preventDefault\(\);if\(!photoSending\)clearPhotoDraft\(\)/);
 const draft=js.split('function clearPhotoDraft(){')[1].split('// Retain the same message UUID')[0];
 assert.doesNotMatch(draft,/\$\('message'\)\.value\s*=/);
 });

test('photo caption stays seamless despite global 2D input styles',async()=>{
 const html=await read('chat.html'),css=await read('chat-photo-preview.css'),global=await read('site-2d.css');
 assert.match(html,/chat-photo-preview\.css\?v=20261215-polish-2/);
 assert.match(global,/background:#fff!important/);
 const caption=css.match(/body\.chat-premium #photo-draft #photo-caption\{([^}]+)\}/)?.[1]||'';
 for(const declaration of ['background:transparent!important','border:0!important','box-shadow:none!important','color:#f7f3f6!important'])assert.ok(caption.includes(declaration),declaration);
 assert.match(css,/#photo-caption:focus\{[^}]*box-shadow:none!important/);
 assert.match(css,/\.photo-preview-input\{[^}]*border:0;[^}]*background:#302c30/);
 assert.match(css,/\.photo-preview-once\{[^}]*width:44px;height:44px/);
 assert.match(css,/\.photo-preview-send\{width:44px;height:44px/);
 assert.match(css,/input:checked\+span circle\{stroke-dasharray:none\}/);
});
