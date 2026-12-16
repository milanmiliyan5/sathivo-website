import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
test('mobile nav keeps all five tabs and live counts',async()=>{
 const js=await read('js/mobile-nav.js');
 for(const label of ['Home','Explore','Requests','Chats','Account'])assert.ok(js.includes("'"+label+"'"));
 assert.match(js,/aria-current/);
 assert.match(js,/get_unread_chat_count/);
 assert.match(js,/mobile-nav-badge/);
 assert.match(js,/ensureMobileNavStyles/);
 assert.match(js,/mobile-nav-clean\.css\?v=20261216-friendship-nav-1/);
});
test('new CSS removes thick borders and raised active tabs',async()=>{
 const css=await read('mobile-nav-clean.css');
 assert.match(css,/@media\(max-width:640px\)/);
 assert.match(css,/\.mobile-bottom-nav::before\{display:none;content:none\}/);
 assert.match(css,/box-shadow:none;transform:none/);
 assert.match(css,/safe-area-inset-bottom/);
 assert.match(css,/:focus-visible/);
 assert.match(css,/@media\(max-width:360px\)/);
 assert.match(await read('index.html'),/js\/mobile-nav\.js\?v=20261216-friendship-nav-1/);
});

test('Modern Friendship highlights only the active tab with a readable colored pill and dot',async()=>{
 const css=await read('mobile-nav-clean.css');
 for(const [route,color] of [['./?view=home','#88512D'],['companions.html','#9C2858'],['requests.html','#8C591A'],['chats.html','#226B50'],['account.html','#62508C']])assert.ok(css.includes("href='"+route+"']{--tab-ink:"+color));
 assert.match(css,/\[aria-current=page\] \.mobile-nav-icon\{background:var\(--tab-soft/);
 assert.match(css,/\[aria-current=page\]::after\{content:/);
 assert.match(css,/background:transparent;color:#6C646A/);
});
