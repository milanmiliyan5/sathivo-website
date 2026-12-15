import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
test('premium requests styling is isolated and uses a consistent light theme',async()=>{
 const html=await read('requests.html'),css=await read('requests-premium.css');
 assert.match(html,/body class="sathivo-2d requests-premium"/);
 assert.match(html,/requests-premium\.css\?v=20261215-1/);
 assert.match(css,/color-scheme:light;background:#fcf9f4/);
 assert.match(css,/:has\(\.mobile-bottom-nav\) \.site-header \.compact-header>\.mobile-header-menu\{display:none!important\}/);
 assert.match(html,/class="notification-shortcut" href="notifications.html"/);
 assert.match(css,/\.request-hub\{position:static;inset:auto/);
 assert.match(css,/\.request-hub-card\{min-height:67px/);
 assert.match(css,/\.request-hub-card\[data-view\] \.request-hub-count\{color:var\(--request-tone\)/);
 assert.match(html,/id="referral-rewards" hidden/);
 assert.match(css,/\.booking-actions>\.button:disabled\{opacity:\.55/);
 assert.doesNotMatch(css,/prefers-color-scheme:dark/);
 for(const page of ['bookings.html','companions.html','account.html'])assert.doesNotMatch(await read(page),/requests-premium\.css/);
});
