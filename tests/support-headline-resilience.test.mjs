import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const script=readFileSync(new URL('../js/support-headline.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../support-headline.css',import.meta.url),'utf8');
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const popup=readFileSync(new URL('../js/legacy-support-prompt.js',import.meta.url),'utf8');
class El {
 constructor(){this.children=[];this.events={};this.hidden=false;this.attrs={};const classes=new Set();this.classList={add:c=>classes.add(c),remove:c=>classes.delete(c),contains:c=>classes.has(c),toggle:(c,v)=>v?classes.add(c):classes.delete(c)};this.style={setProperty(){}};}
 addEventListener(k,fn){this.events[k]=fn;}
 setAttribute(k,v){this.attrs[k]=v;}
 append(...xs){this.children.push(...xs);}
 replaceChildren(...xs){this.children=xs;}
 cloneNode(){return new El();}
 getBoundingClientRect(){return {width:180};}
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(responses,{hidden=false}={}){
 const shell=new El(),track=new El(),pause=new El(),viewport=new El();
 shell.querySelector=s=>({'.support-headline-track':track,'.support-headline-pause':pause,'.support-headline-window':viewport})[s];
 const document=new El(),window=new El();document.getElementById=()=>shell;document.createElement=()=>new El();document.hidden=hidden;
 const timers=new Map();let next=0,calls=0;
 vm.runInNewContext(script,{document,window,AbortController,Date,fetch:async()=>{calls++;const r=responses.shift();if(r instanceof Error)throw r;return {ok:true,json:async()=>({items:r})};},setTimeout:(fn,delay)=>{const id=++next;timers.set(id,{fn:()=>{timers.delete(id);fn();},delay});return id;},clearTimeout:id=>timers.delete(id)});
 return {shell,track,pause,document,window,timers,calls:()=>calls};
}
const item=name=>[{name,amount_paise:5000}];
test('visible neutral placeholder before fetch and retry after failure',async()=>{
 const f=fixture([Error('offline'),item('Supporter')]);assert.equal(f.shell.hidden,false);assert.ok(f.shell.classList.contains('is-fallback'));await flush();
 const retry=[...f.timers.values()].find(t=>t.delay===2000);assert.ok(retry);retry.fn();await flush();assert.equal(f.shell.classList.contains('is-fallback'),false);assert.equal(f.track.children[0].children[0].children[0].textContent,'Supporter');
});
test('consent event fetches updated name and empty feed removes old names',async()=>{
 const f=fixture([item('Anonymous supporter'),item('Approved name'),[]]);await flush();
 f.document.events['sathivo:recognition-changed']();await flush();assert.equal(f.calls(),2);assert.equal(f.track.children[0].children[0].children[0].textContent,'Approved name');
 f.document.events['sathivo:recognition-changed']();await flush();assert.ok(f.shell.classList.contains('is-fallback'));assert.equal(f.track.children[0].textContent,'Help Sathivo grow with your support.');
});
test('manual pause works and focus/hover cannot freeze the ticker',async()=>{
 const f=fixture([item('Supporter')]);await flush();f.pause.events.click();assert.ok(f.shell.classList.contains('is-paused'));f.pause.events.click();assert.equal(f.shell.classList.contains('is-paused'),false);
 assert.doesNotMatch(css,/support-headline:(hover|focus-within)\s+\.support-headline-track/);
 assert.match(popup,/dispatchEvent\(new Event\('sathivo:recognition-changed'\)\)/);
 assert.match(html,/id="support-headline" aria-label="Community support">/);
});

test('visible polling uses five minutes; short tab switches do not refetch',async()=>{
 const f=fixture([item('Supporter'),item('Updated')]);await flush();
 assert.ok([...f.timers.values()].some(t=>t.delay===300000));
 f.document.hidden=true;f.document.events.visibilitychange();
 assert.equal(f.timers.size,0);assert.equal(f.calls(),1);
 f.document.hidden=false;f.document.events.visibilitychange();await flush();
 assert.equal(f.calls(),1);
 f.window.events.storage({key:'sathivo.support-headline.changed.v1',newValue:'1'});
 await flush();assert.equal(f.calls(),2);
});
test('a hidden initial tab makes no feed requests until visible',async()=>{
 const f=fixture([item('Supporter')],{hidden:true});await flush();
 assert.equal(f.calls(),0);assert.equal(f.timers.size,0);
 f.document.hidden=false;f.document.events.visibilitychange();await flush();
 assert.equal(f.calls(),1);
});
test('consent invalidation in a hidden tab waits for visibility',async()=>{
 const f=fixture([item('Old'),item('New')]);await flush();
 f.document.hidden=true;f.document.events.visibilitychange();
 f.window.events.storage({key:'sathivo.support-headline.changed.v1',newValue:'1'});
 assert.equal(f.calls(),1);assert.ok(f.shell.classList.contains('is-fallback'));
 f.document.hidden=false;f.document.events.visibilitychange();await flush();
 assert.equal(f.calls(),2);assert.equal(f.track.children[0].children[0].children[0].textContent,'New');
});

test('spotlight rotates real names every three seconds and pause stops rotation',async()=>{
 const f=fixture([[{name:'First',amount_paise:1000},{name:'Second',amount_paise:2500}]]);await flush();
 const entries=f.track.children[0].children;
 assert.equal(entries.length,2);assert.ok(entries[0].classList.contains('is-current'));
 assert.equal(entries[1].attrs['aria-hidden'],'true');
 const tick=[...f.timers.values()].find(t=>t.delay===3000);assert.ok(tick);tick.fn();
 assert.ok(entries[1].classList.contains('is-current'));assert.equal(entries[0].attrs['aria-hidden'],'true');
 f.pause.events.click();assert.ok(f.shell.classList.contains('is-paused'));
 assert.ok(![...f.timers.values()].some(t=>t.delay===3000));
 f.pause.events.click();assert.ok([...f.timers.values()].some(t=>t.delay===3000));
 f.document.hidden=true;f.document.events.visibilitychange();assert.equal(f.timers.size,0);
});
test('spotlight retains contribution link, consent copy and responsive reduced-motion styles',()=>{
 assert.match(html,/Supporter spotlight/);assert.match(html,/Support Now/);assert.match(html,/Featured with permission/);
 assert.doesNotMatch(html,/Your name could be here/i);
 assert.match(css,/overflow-wrap:anywhere/);assert.match(css,/@media\(max-width:640px\)/);
 assert.match(css,/@media\(prefers-reduced-motion:reduce\)/);
});
