import {assertVersionedAsset} from './versioned-asset.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
async function harness({reduced=false}={}){
 const source=await read('js/companions-page.js');
 const fragment=source.slice(source.indexOf('function scrollToDirectoryResults('),source.indexOf('function bookingForm('));
 const calls=[],pending=[],nodes={};
 const $=id=>nodes[id]??=( {value:'',checked:false,dataset:{},hidden:true,replaceChildren(...children){this.children=children},focus(options){calls.push({id,focus:options})},scrollIntoView(options){calls.push({id,scroll:options,rendered:this.children?.length})}} );
 const context=vm.createContext({$,window:{matchMedia:()=>({matches:reduced})},savedView:false,request:0,page:1,directoryFilterKey:'',discoverCursors:new Map(),discoverSeed:'test-seed',locationsLoaded:true,currentUser:null,selectedLocationIds:()=>null,selectedCity:()=>'',scopeName:()=>'',sortLabel:()=>'',el:()=>({}),feedNodes:rows=>rows,withCompletedCounts:async rows=>rows,publicClient:{rpc:()=>({select:()=>new Promise(resolve=>pending.push(resolve))})}});
 vm.runInContext(source.slice(source.indexOf('const publicReads=new Map();'),source.indexOf('const locationCacheKey=')),context);
 vm.runInContext(fragment,context);
 return {calls,pending,nodes,list:options=>context.list(options)};
}
test('pagination scrolls only after fresh profiles render, with reduced-motion support',async()=>{
 const h=await harness();
 const load=h.list({fromPagination:true});
 assert.equal(h.calls.length,0);
 await Promise.resolve();h.pending.shift()({data:[{},{}]});await load;
 assert.equal(h.calls[0].id,'results');assert.equal(h.calls[0].focus.preventScroll,true);
 assert.equal(h.calls[1].rendered,2);assert.equal(h.calls[1].scroll.block,'start');assert.equal(h.calls[1].scroll.behavior,'smooth');
 const reduced=await harness({reduced:true});
 const next=reduced.list({fromPagination:true});await Promise.resolve();reduced.pending.shift()({data:[{}]});await next;
 assert.equal(reduced.calls[1].scroll.behavior,'instant');
});
test('initial/filter loads do not scroll; stale and failed loads are handled',async()=>{
 const h=await harness();
 const initial=h.list();await Promise.resolve();h.pending.shift()({data:[{}]});await initial;
 assert.equal(h.calls.length,0);
 const old=h.list({fromPagination:true});h.nodes['gender-filter'].value='male';const fresh=h.list();await Promise.resolve();
 h.pending.shift()({data:[{}]});await old;h.pending.shift()({data:[{}]});await fresh;
 assert.equal(h.calls.length,0);
 const failed=h.list({fromPagination:true});await Promise.resolve();h.pending.shift()({error:Error('network')});await failed;
 assert.equal(h.calls[1].id,'status');
 const empty=h.list({fromPagination:true});await Promise.resolve();h.pending.shift()({data:[]});await empty;
 assert.equal(h.calls[3].id,'empty');
});
test('both pagination buttons opt in and directory scroll targets are focusable',async()=>{
 const source=await read('js/companions-page.js');
 assert.match(source,/page--;void list\(\{fromPagination:true\}\)/);
 assert.match(source,/page\+\+;void list\(\{fromPagination:true\}\)/);
 const html=await read('companions.html');
 assert.match(html,/id="results" tabindex="-1"/);
 assert.match(html,/id="status" tabindex="-1"/);
 assert.match(html,/id="empty" tabindex="-1"/);
 for(const page of ['companions.html','companion.html'])assertVersionedAsset(await read(page), 'js/companions-page.js', '20261126');
});

test('identical concurrent directory loads share one network request',async()=>{
 const h=await harness();const first=h.list(),second=h.list();await Promise.resolve();assert.equal(h.pending.length,1);h.pending.shift()({data:[{}]});await Promise.all([first,second]);
 const later=h.list();await Promise.resolve();assert.equal(h.pending.length,1);h.pending.shift()({data:[{}]});await later;
});

test('Explore renders ten cards and enables next only with a lookahead row',async()=>{
 const h=await harness();
 const first=h.list();await Promise.resolve();
 h.pending.shift()({data:Array.from({length:11},(_,i)=>({public_id:'p'+i}))});await first;
 assert.equal(h.nodes.results.children.length,10);assert.equal(h.nodes.next.disabled,false);
 const last=h.list();await Promise.resolve();h.pending.shift()({data:[{public_id:'last'}]});await last;
 assert.equal(h.nodes.results.children.length,1);assert.equal(h.nodes.next.disabled,true);
});
test('signed photo requests wait for a visible tab and nearby viewport',async()=>{
 const source=await read('js/signed-listing-photo.js');
 const listeners={};let observerCallback,calls=0;
 const document={hidden:true,addEventListener:(name,cb)=>{listeners[name]=cb}};
 const host={isConnected:true,replaceChildren(){}},img={};
 const context=vm.createContext({document,queueMicrotask,IntersectionObserver:class {
  constructor(cb){observerCallback=cb;}observe(){}unobserve(){}
 }});
 vm.runInContext(source.replace('export function loadSignedListingPhoto','function loadSignedListingPhoto'),context);
 context.loadSignedListingPhoto(host,img,async()=>{calls++;return {data:{signedUrl:'https://example.invalid/photo'}};},()=>{});
 await Promise.resolve();
 observerCallback([{target:host,isIntersecting:true}]);
 assert.equal(calls,0);
 document.hidden=false;listeners.visibilitychange();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(calls,1);assert.equal(img.src,'https://example.invalid/photo');
});
