import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,statSync} from 'node:fs';
import {christmasLogoActive,CHRISTMAS_LOGO_START,CHRISTMAS_LOGO_END,syncChristmasLogo} from '../js/seasonal-brand.js';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('Christmas logo ends exactly at January 1 in India and does not recur next year',()=>{
 assert.equal(christmasLogoActive(CHRISTMAS_LOGO_START-1),false);
 assert.equal(christmasLogoActive(CHRISTMAS_LOGO_START),true);
 assert.equal(christmasLogoActive(CHRISTMAS_LOGO_END-1),true);
 assert.equal(christmasLogoActive(CHRISTMAS_LOGO_END),false);
 assert.equal(new Date(CHRISTMAS_LOGO_END).toISOString(),'2026-12-31T18:30:00.000Z');
 assert.equal(christmasLogoActive(Date.parse('2027-12-25T12:00:00+05:30')),false);
});
test('seasonal CSS is loaded only while active and removed without changing original logo markup',()=>{
 let link=null,active=false;
 const doc={documentElement:{classList:{toggle(k,v){assert.equal(k,'sathivo-christmas-logo-2026');active=v}}},
  getElementById:()=>link,createElement:tag=>({tag,remove(){link=null}}),head:{append(el){link=el}}};
 assert.equal(syncChristmasLogo(doc,CHRISTMAS_LOGO_START-1),false);assert.equal(link,null);
 assert.equal(syncChristmasLogo(doc,CHRISTMAS_LOGO_START),true);assert.equal(active,true);assert.equal(link.rel,'stylesheet');
 const same=link;syncChristmasLogo(doc,CHRISTMAS_LOGO_START+1);assert.equal(link,same);
 assert.equal(syncChristmasLogo(doc,CHRISTMAS_LOGO_END),false);assert.equal(active,false);assert.equal(link,null);
});
test('every original public header brand loads the date-limited script, with a lightweight overlay only',()=>{
 const pages=readdirSync(new URL('../',import.meta.url)).filter(p=>p.endsWith('.html'));
 const targets=pages.filter(p=>/<header[^>]*class="[^"]*(?:site-header|ref-heading)[^"]*"[^>]*>[\s\S]*?class="brand-mark"/.test(read(p)));
 assert.ok(targets.length>=30);
 for(const p of targets)assert.match(read(p),/js\/seasonal-brand\.js\?v=20261219-santa-4/,p);
 assert.doesNotMatch(read('admin.html'),/seasonal-brand\.js/);
 const css=read('seasonal-brand.css');
 assert.match(css,/\.sathivo-christmas-logo-2026\.sathivo-christmas-art-ready :is\(\.site-header,\.ref-heading\) \.brand > \.brand-mark::after/);
 assert.match(css,/position:absolute/);assert.match(css,/pointer-events:none/);
 assert.ok(statSync(new URL('../assets/seasonal/santa-holding-heart-2026.webp',import.meta.url)).size<15000);
});

test('single composite artwork scales around the original heart without affecting the wordmark',()=>{
 const css=read('seasonal-brand.css');
 assert.match(css,/left:50%/);
 assert.match(css,/top:50%/);
 assert.match(css,/transform:translate\(-50%,-50%\)/);
 assert.match(css,/width:\.80em/);
 assert.match(css,/height:min\(1\.23em,48px\)/);
 assert.match(css,/color:transparent!important/);
 assert.match(css,/santa-holding-heart-2026\.webp/);
 assert.doesNotMatch(css,/santa-peek-2026/);
 const js=read('js/seasonal-brand.js');
 assert.match(js,/art\.onload=\(\)=>\{artLoading=false;artReady=true;showArt\(\);\}/);
 assert.match(js,/art\.onerror=\(\)=>\{artLoading=false;showArt\(\);\}/);
 assert.match(js,/artReady&&christmasLogoActive\(\)/);
});
