import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const start=Date.parse('2026-12-19T00:00:00+05:30');
const end=Date.parse('2027-01-01T00:00:00+05:30');
const js=read('js/seasonal-brand.js');
function boot(initial){
 let current=initial,style=null,timeout;
 const classes=new Set(),events={};
 const document={documentElement:{classList:{toggle(k,v){v?classes.add(k):classes.delete(k)}}},
  getElementById:()=>style,createElement:tag=>({tag,remove(){style=null}}),head:{append(el){style=el}},
  addEventListener(kind,fn){events[kind]=fn}};
 runInNewContext(js,{document,window:{addEventListener(kind,fn){events[kind]=fn}},
  Date:{parse:Date.parse,now:()=>current},setTimeout(fn){timeout=fn;return 1},clearTimeout(){}});
 return {classes,style:()=>style,advance(now){current=now;events.pageshow()},timer(now){current=now;timeout()}};
}
test('synchronous head script installs embedded Christmas artwork before first paint',()=>{
 const b=boot(start);
 assert.ok(b.classes.has('sathivo-christmas-logo-2026'));
 assert.ok(b.classes.has('sathivo-christmas-art-ready'));
 assert.equal(b.style().tag,'style');
 const css=b.style().textContent;
 const logo=readFileSync(new URL('../assets/seasonal/christmas-wordmark-gold-2026.webp',import.meta.url));
 assert.ok(logo.length<32000,'embedded artwork stays lightweight');
 assert.equal(css,read('seasonal-brand.css').replace('assets/seasonal/christmas-wordmark-gold-2026.webp','data:image/webp;base64,'+logo.toString('base64')));
 assert.match(css,/background:url\("data:image\/webp;base64,/);
 assert.match(css,/color:transparent!important/);
 assert.match(css,/-webkit-text-fill-color:transparent!important/);
 assert.match(css,/--seasonal-logo-width:clamp\(146px,54vw,216px\)/);
 assert.match(css,/forced-colors:active/);
 assert.doesNotMatch(js,/new Image|\.onload|createElement\('link'\)/);
});
test('season begins and ends exactly at midnight India time, and never repeats automatically',()=>{
 const b=boot(start-1);
 assert.equal(b.style(),null);
 b.timer(start);assert.ok(b.style());
 const same=b.style();b.advance(start+1);assert.equal(b.style(),same);
 b.timer(end);
 assert.deepEqual([...b.classes],['sathivo-new-year-2027']);
 assert.doesNotMatch(b.style().textContent,/webp/);
 assert.match(b.style().textContent,/ny-twinkle/);
 assert.match(b.style().textContent,/prefers-reduced-motion/);
 const restore=Date.parse('2027-01-04T00:00:00+05:30');
 b.advance(restore-1);assert.ok(b.classes.has('sathivo-new-year-2027'));
 b.timer(restore);assert.equal(b.style(),null);assert.equal(b.classes.size,0);
 assert.ok(boot(end).classes.has('sathivo-new-year-2027'));
 assert.equal(boot(Date.parse('2027-12-25T12:00:00+05:30')).style(),null);
 assert.equal(new Date(end).toISOString(),'2026-12-31T18:30:00.000Z');
});
test('public header pages load the blocking classic script in head, not as a deferred module',()=>{
 const pages=readdirSync(new URL('../',import.meta.url)).filter(p=>p.endsWith('.html'));
 const targets=pages.filter(p=>/<header[^>]*class="[^"]*(?:site-header|ref-heading)[^"]*"[^>]*>[\s\S]*?class="brand-mark"/.test(read(p)));
 assert.ok(targets.length>=30);
 for(const p of targets){
  const html=read(p),head=html.slice(0,html.indexOf('</head>'));
  assert.match(head,/<script src="js\/seasonal-brand\.js\?v=20261230-new-year-1"><\/script>/,p);
  assert.equal((html.match(/js\/seasonal-brand\.js/g)||[]).length,1,p);
 }
 assert.doesNotMatch(read('admin.html'),/seasonal-brand\.js/);
});

test('tree twinkles in alternating opacity-only groups, without changing the logo or layout',()=>{
 const css=boot(start).style().textContent;
 assert.match(css,/animation:sathivo-tree-twinkle 2\.8s ease-in-out infinite/);
 assert.match(css,/animation-delay:-1\.4s/);
 assert.match(css,/@keyframes sathivo-tree-twinkle\s*\{\s*0%,100% \{opacity:\.04\}\s*50% \{opacity:1\}\s*\}/);
 assert.match(css,/pointer-events:none/);
 assert.match(css,/@media \(prefers-reduced-motion:reduce\), \(forced-colors:active\)[\s\S]*animation:none/);
 assert.equal((css.match(/radial-gradient\(circle var\(--tree-glow-radius\)/g)||[]).length,11);
});
