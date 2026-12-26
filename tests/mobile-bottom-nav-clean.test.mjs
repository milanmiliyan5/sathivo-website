import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {assertVersionedAsset} from './versioned-asset.mjs';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
test('mobile nav keeps all five tabs and live counts',async()=>{
 const js=await read('js/mobile-nav.js');
 for(const label of ['Home','Explore','Requests','Chats','Account'])assert.ok(js.includes("'"+label+"'"));
 assert.match(js,/aria-current/);
 assert.match(js,/unreadChatCount\(client,user\.id\)/);
 assert.match(await read('js/navigation-reads.js'),/get_unread_chat_count/);
 assert.match(js,/mobile-nav-badge/);
 assert.match(js,/ensureMobileNavStyles/);
 assert.match(js,/mobile-nav-clean\.css\?v=20261216-bell-position-1/);
});
test('new CSS removes thick borders and raised active tabs',async()=>{
 const css=await read('mobile-nav-clean.css');
 assert.match(css,/@media\(max-width:640px\)/);
 assert.match(css,/\.mobile-bottom-nav::before\{display:none;content:none\}/);
 assert.match(css,/box-shadow:none;transform:none/);
 assert.match(css,/safe-area-inset-bottom/);
 assert.match(css,/:focus-visible/);
 assert.match(css,/@media\(max-width:360px\)/);
 assertVersionedAsset(await read('index.html'),'js/mobile-nav.js','20261226');
});

test('Modern Friendship highlights only the active tab with a readable colored pill and dot',async()=>{
 const css=await read('mobile-nav-clean.css');
 for(const [route,color] of [['./?view=home','#88512D'],['companions.html','#9C2858'],['requests.html','#8C591A'],['chats.html','#226B50'],['account.html','#62508C']])assert.ok(css.includes("href='"+route+"']{--tab-ink:"+color));
 assert.match(css,/\[aria-current=page\] \.mobile-nav-icon\{background:var\(--tab-soft/);
 assert.match(css,/\[aria-current=page\]::after\{content:/);
 assert.match(css,/background:transparent;color:#6C646A/);
});

test('tap motion is scoped to all five routes and respects reduced motion',async()=>{
 const css=await read('mobile-nav-clean.css'),js=await read('js/mobile-nav.js');
 for(const name of ['home','compass','request','lines','chat','head','body'])assert.ok(css.includes('@keyframes stv-nav-'+name));
 assert.match(css,/prefers-reduced-motion:no-preference/);
 assert.match(css,/prefers-reduced-motion:reduce/);
 const motion=js.slice(js.indexOf('function bindNavMotion('),js.indexOf('async function init('));
 assert.match(motion,/sessionStorage.removeItem\(key\)/);
 assert.match(motion,/pending.target===location.pathname\+location.search/);
 assert.match(motion,/event.metaKey\|\|event.ctrlKey/);
 assert.doesNotMatch(motion,/preventDefault\(|setTimeout\(|location\.assign\(/);
 assert.match(js,/bindNavMotion\(nav\);\s*if\(!refs.Requests/);
});
