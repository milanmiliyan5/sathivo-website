import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
const pages=["companions.html","companion.html","profile.html","requests.html","bookings.html","chats.html","chat.html","account.html","notifications.html"];
test('internal pages share a compact mobile header with exactly one notification shortcut',async()=>{
 for(const page of pages){
  const html=await read(page);
  const header=html.match(/<header class="site-header">[\s\S]*?<\/header>/)?.[0]||'';
  assert.match(header,/compact-header/,page);
  assert.match(header,/desktop-header-links/,page);
  assert.equal((header.match(/class="notification-shortcut"/g)||[]).length,1,page);
  assert.equal((header.match(/class="mobile-header-menu"/g)||[]).length,1,page);
  assert.match(header,/mobile-header-panel[\s\S]*?href="bookings.html"/,page);
  assert.match(html,/mobile-header\.css\?v=20261118-hamburger-1/,page);
 }
 assert.doesNotMatch(await read('index.html'),/mobile-header\.css|compact-header/);
});
test('requests use a text indicator and mobile layout hides desktop navigation',async()=>{
 const css=await read('mobile-header.css');
 assert.match(css,/\.desktop-header-links,[\s\S]*?display:none!important/);
 assert.match(css,/\.mobile-header-menu:not\(\[open\]\)/);
 assert.match(css,/\.mobile-bottom-nav small[^{]*\{[^}]*text-overflow:clip/);
 const js=await read('js/header-requests.js');
 assert.doesNotMatch(js,/createBell|request-bell/);
 assert.match(js,/request-badge/);
 assert.match(js,/booking_requests/);
});

test('home and internal headers have three hamburger lines and close-state animation',async()=>{
 const home=await read('index.html');
 const button=home.match(/<button class="menu-toggle"[^>]*>([\s\S]*?)<\/button>/)[1];
 assert.equal((button.match(/<span><\/span>/g)||[]).length,3);
 for(const page of pages){
  const html=await read(page);
  const summary=html.match(/<details class="mobile-header-menu"><summary[^>]*>([\s\S]*?)<\/summary>/)[1];
  assert.equal((summary.match(/class="menu-line menu-line-/g)||[]).length,3,page);
 }
 assert.match(await read('home-2d.css'),/menu-toggle\[aria-expanded=true\] > span:nth-child\(2\)\{opacity:0/);
 assert.match(await read('mobile-header.css'),/mobile-header-menu\[open\] > summary \.menu-line-middle\{opacity:0/);
});

test('unified mobile headers retain a native fallback and use a single rounded square notification link',async()=>{
 const home=await read('index.html'),css=await read('mobile-nav-clean.css');
 const header=home.match(/<header class="site-header">[\s\S]*?<\/header>/)?.[0]||'';
 assert.equal((header.match(/class="notification-shortcut"/g)||[]).length,1);
 assert.match(header,/class="notification-shortcut" href="notifications.html" aria-label="Notifications"/);
 assert.match(header,/class="menu-toggle"/);
 assert.match(css,/body\.sathivo-2d:not\(\.chat-premium\):has\(\.mobile-bottom-nav\) \.site-header \.compact-header>\.mobile-header-menu/);
 assert.match(css,/body\.home-2d:has\(\.mobile-bottom-nav\) \.site-header \.nav-wrap>\.menu-toggle\{display:none!important\}/);
 assert.match(css,/width:44px!important;height:44px!important/);
 assert.match(css,/border-radius:12px!important;background:#f4e7eb!important;color:#6b2146!important/);
 assert.match(css,/\.notification-badge\[hidden\]\{display:none!important\}/);
 const js=await read('js/header-notifications.js');
 assert.match(js,/const previous=host\.querySelector\('\.notification-shortcut'\);\s*if\(previous\)return previous;/);
 assert.match(js,/notificationBadges\.forEach/);
 assert.match(await read('js/mobile-nav.js'),/document\.body\.append\(nav\)/);
});
