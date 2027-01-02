import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {popularIndianCities} from '../js/india-districts.js';
import {experienceCategoryGroups,experienceLabel} from '../js/experience-categories.js';
import {readFile} from 'node:fs/promises';
import {encryptExploreSnapshot,decryptExploreSnapshot} from '../js/explore-return-state.js';
import {createDebouncedSearch} from '../js/debounced-search.js';
const source=await readFile(new URL('../js/companions-page.js',import.meta.url),'utf8');
function clock(){
 let now=0,next=0;const jobs=new Map();
 return {schedule(fn,delay){const id=++next;jobs.set(id,{fn,at:now+delay});return id;},clear(id){jobs.delete(id);},advance(ms){now+=ms;for(const [id,job] of [...jobs])if(job.at<=now){jobs.delete(id);job.fn();}}};
}
const settle=()=>new Promise(r=>setImmediate(r));
test('shared debouncer still schedules one trailing action and cancels stale work',()=>{
 const c=clock(),values=[];const d=createDebouncedSearch(v=>values.push(v),350,c);
 for(const v of ['B','Bh','Bhu','Bhubaneswar']){d.schedule(v);c.advance(30);}
 c.advance(319);assert.deepEqual(values,[]);c.advance(1);assert.deepEqual(values,['Bhubaneswar']);
 d.schedule('Delhi');assert.equal(d.cancel(),true);c.advance(1000);assert.deepEqual(values,['Bhubaneswar']);
});
const testKey=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
async function harness({storage=new Map(),search='',state=null,scroll=0}={}){
 const nodes={},listeners={},pending=[],calls=[],scrolls=[];
 const $=id=>id==='explore-quick-categories'?null:nodes[id]??={id,value:'',hidden:false,checked:false,disabled:false,dataset:{},children:[],options:[],open:false,querySelector(selector){return id==='directory-filters'&&selector==='.directory-filter-copy strong'?$('directory-filter-label'):null;},append(){},add(option){this.options.push(option);},replaceChildren(...children){this.children=children;},focus(){},scrollIntoView(){}};
 const window={scrollY:scroll,scrollTo:opts=>scrolls.push(opts.top),matchMedia:()=>({matches:false}),addEventListener(name,fn){listeners[name]=fn;}};
 const history={state,scrollRestoration:'auto',replaceState(value){this.state=value;}};
 const sessionStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
 const ctx=vm.createContext({$,window,history,sessionStorage,sealExploreState:snapshot=>encryptExploreSnapshot(snapshot,testKey),openExploreState:envelope=>decryptExploreSnapshot(envelope,testKey),boundedTask:task=>task(),savedView:false,directory:true,bookingView:false,filtersReady:false,request:0,page:0,
  directoryFilterKey:'',discoverCursors:new Map(),discoverSeed:'0123456789abcdef',locationsLoaded:true,currentUser:null,initializing:false,
  document:{createElement:()=>({append(){}})},URLSearchParams,location:{search},Option:class{constructor(label,value){this.value=value;}},
  statesAndUTs:[],popularIndianCities,experienceCategoryGroups,experienceLabel,opts(){},districts(){$('district').value='';$('city').value='';$('city-custom').value='';},refreshCitySuggestions(){},syncCitySearch(){},
  setupExploreCategories(){},syncExploreCategories(){},selectedLocationIds:(state)=>state==='Odisha'?[4]:null,
  selectedCity:()=>$('city').value==='__other__'?$('city-custom').value.trim():$('city').value,
  el:()=>({}),feedNodes:rows=>rows,enrichDirectoryCards:async()=>{},boundedRead:read=>read(),requestAnimationFrame:fn=>fn(),
  publicClient:{rpc(name,args){return {select(){calls.push(args);return new Promise(r=>pending.push(r));}};}}
 });
 vm.runInContext(source.slice(source.indexOf('const publicReads=new Map();'),source.indexOf('const locationCacheKey=')),ctx);
 vm.runInContext(source.slice(source.indexOf('function scrollToDirectoryResults('),source.indexOf('function bookingForm(')),ctx);
 vm.runInContext(source.slice(source.indexOf('async function setupDirectory(){'),source.indexOf('let viewerReadPending=null;')),ctx);
 await ctx.setupDirectory();
 const change=(id,value)=>{$(id).value=value;$('filters').onchange({target:$(id)});};
 const apply=()=>$('filters').onsubmit({preventDefault(){}});
 return {$,ctx,calls,pending,change,apply,listeners,history,storage,scrolls};
}
test('dropdowns, sort and custom city are drafts until Apply; old request remains valid',async()=>{
 const h=await harness();const original=h.ctx.list();await settle();
 h.change('state','Odisha');h.change('gender-filter','female');h.change('city','__other__');h.change('city-custom','Bhubaneswar');h.change('sort','price_asc');
 await settle();assert.equal(h.calls.length,1);assert.equal(h.$('directory-filter-label').textContent,'Filters');
 h.pending.shift()({data:[{public_id:'original'}]});await original;assert.equal(h.$('results').children[0].public_id,'original');
 h.apply();await settle();assert.equal(h.calls.length,2);assert.equal(h.$('directory-filter-label').textContent,'Filters (3)');
 assert.equal(h.calls[1].p_city,'Bhubaneswar');assert.equal(h.calls[1].p_gender,'female');assert.equal(h.calls[1].p_location_ids[0],4);assert.equal(h.calls[1].p_sort,'price_asc');
 h.pending.shift()({data:[{public_id:'fresh'}]});await settle();
 assert.equal(h.$('results').children[0].public_id,'fresh');
});
test('pagination and retry keep applied filters even while the next draft is edited',async()=>{
 const h=await harness();h.change('gender-filter','female');h.apply();await settle();
 h.pending.shift()({data:Array.from({length:11},(_,i)=>({public_id:'p'+i}))});await settle();
 h.change('gender-filter','male');h.$('next').onclick();await settle();
 assert.equal(h.calls[1].p_gender,'female');assert.match(h.calls[1].p_sort,/:p9$/);
 h.pending.shift()({data:[{public_id:'p10'}]});await settle();
 const retry=h.ctx.list();await settle();assert.equal(h.calls[2].p_gender,'female');h.pending.shift()({data:[{public_id:'p10'}]});await retry;
});
test('back/return restores applied filters, Discover seed, cursor, page and scroll after render',async()=>{
 const h=await harness({scroll:840});h.change('gender-filter','female');h.apply();await settle();
 h.pending.shift()({data:Array.from({length:11},(_,i)=>({public_id:'p'+i}))});await settle();
 h.$('next').onclick();await settle();h.pending.shift()({data:[{public_id:'p10'}]});await settle();
 await h.ctx.prepareDirectoryPosition();
 h.change('gender-filter','male');h.listeners.pagehide();
 const envelope=h.history.state.sathivoExploreV2;
 const snapshot=await decryptExploreSnapshot(envelope,testKey);
 assert.equal(snapshot.filters.gender,'female');assert.equal(snapshot.page,1);
 assert.equal(envelope.scroll,840);
 assert.ok(!JSON.stringify(h.history.state).includes('female'));
 assert.ok(!JSON.stringify([...h.storage.values()]).includes('female'));
 for(const options of [{storage:h.storage,search:'?returnExplore='+snapshot.token},{state:h.history.state}]){
  const returned=await harness(options);const work=returned.ctx.list();await settle();
  assert.equal(returned.$('gender-filter').value,'female');
  assert.equal(returned.$('directory-filter-label').textContent,'Filters (1)');
  assert.equal(returned.calls[0].p_sort,h.calls[1].p_sort);
  assert.deepEqual(returned.scrolls,[]);
  returned.pending.shift()({data:[{public_id:'p10'}]});await work;
  assert.deepEqual(returned.scrolls,[840]);
 }
 const fresh=await harness({storage:h.storage});assert.equal(fresh.$('gender-filter').value,'');
});
test('city suggestions remove postal codes and broad phrases while keeping Indian-script names',async()=>{
 const h=await harness();
 const values=h.ctx.filterCitySuggestions(['200603','444001','All over pune','Pune','pune','भुवनेश्वर','New Delhi','Sector 15','']);
 assert.deepEqual([...values].sort(),['New Delhi','Pune','Sector 15','भुवनेश्वर'].sort());
});
test('late city suggestions preserve custom text while updating dropdown options',async()=>{
 let finish;const nodes={city:{value:'',add(){}},'city-custom':{value:'',hidden:true},state:{value:'Odisha'},district:{value:''},'city-filter-hint':{}};
 const ctx=vm.createContext({$:id=>nodes[id],citySuggestionRequest:0,popularIndianCities:[],selectedLocationIds:()=>[1],restoringCity:null,
  sharedPublicRead:(k,read)=>read(),boundedRead:read=>read(),publicClient:{rpc:()=>new Promise(r=>finish=r)},
  opts(){nodes.city.value='';},normalized:v=>v.toLowerCase(),Option:class{},filterCitySuggestions:n=>n});
 vm.runInContext(source.slice(source.indexOf('function syncCitySearch()'),source.indexOf('function districts()')),ctx);
 const pending=ctx.refreshCitySuggestions();nodes.city.value='__other__';nodes['city-custom'].value='Berhampur';nodes['city-custom'].hidden=false;
 finish({data:[{city_name:'Bhubaneswar'}]});await pending;
 assert.equal(nodes.city.value,'__other__');assert.equal(nodes['city-custom'].value,'Berhampur');assert.equal(nodes['city-custom'].hidden,false);
});


test('legacy plaintext preference is removed from session storage and history without altering unrelated state',async()=>{
 const storage=new Map([['sathivo.explore-return.v1','{"gender":"female","city":"sensitive city"}'],['unrelated','keep']]);
 const h=await harness({storage,state:{sathivoExplore:{filters:{gender:'female'}},other:'keep'}});
 assert.equal(storage.has('sathivo.explore-return.v1'),false);
 assert.equal(storage.get('unrelated'),'keep');
 assert.equal(h.history.state.sathivoExplore,undefined);
 assert.equal(h.history.state.other,'keep');
});
test('AES-GCM encrypted snapshot uses a fresh IV, no clear text; tampering and wrong keys fail closed',async()=>{
 const snapshot={token:'0123456789abcdef',savedView:false,filters:{gender:'female',city:'Private search'},filterKey:'female Private search'};
 const one=await encryptExploreSnapshot(snapshot,testKey),two=await encryptExploreSnapshot(snapshot,testKey);
 assert.notDeepEqual(one.iv,two.iv);assert.notEqual(JSON.stringify(one.ciphertext),JSON.stringify(two.ciphertext));
 assert.ok(!JSON.stringify(one).includes('Private search'));assert.ok(!JSON.stringify(one).includes('female'));
 assert.deepEqual(await decryptExploreSnapshot(one,testKey),snapshot);
 const bad={...one,ciphertext:[...one.ciphertext]};bad.ciphertext[0]^=1;
 assert.equal(await decryptExploreSnapshot(bad,testKey),null);
 assert.equal(await decryptExploreSnapshot({...one,token:'fedcba9876543210'},testKey),null);
 const another=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 assert.equal(await decryptExploreSnapshot(one,another),null);
 assert.equal(await decryptExploreSnapshot({...one,created:0},testKey),null);
 assert.equal(testKey.extractable,false);
 await assert.rejects(crypto.subtle.exportKey('raw',testKey));
});


test('applied count updates on apply and reset, counts each restriction once and ignores sorting',async()=>{
 const h=await harness();
 assert.equal(h.$('directory-filter-label').textContent,'Filters');
 h.change('gender-filter','female');h.change('mode','online');
 assert.equal(h.$('directory-filter-label').textContent,'Filters');
 h.apply();await settle();assert.equal(h.$('directory-filter-label').textContent,'Filters (2)');
 h.pending.shift()({data:[{public_id:'p'}]});await settle();
 h.change('category','Coffee');h.change('sort','price_asc');h.apply();await settle();
 assert.equal(h.$('directory-filter-label').textContent,'Filters (3)');
 h.pending.shift()({data:[{public_id:'p'}]});await settle();
 h.$('filters').onreset({preventDefault(){}});await settle();
 assert.equal(h.$('directory-filter-label').textContent,'Filters');
 h.pending.shift()({data:[{public_id:'p'}]});await settle();
 assert.equal(h.ctx.activeFilterCount({state:'Odisha',district:'Ganjam',city:'Berhampur',gender:'female',category:'Coffee',mode:'online',saved:true,sort:'newest'}),7);
 assert.equal(h.ctx.activeFilterCount({sort:'newest'}),0);
});

test('city guide links apply valid filters on first read, with an unfiltered fallback for unknown values',async()=>{
 const read=file=>readFile(new URL('../'+file,import.meta.url),'utf8');
 const [hub,explore,sitemap]=await Promise.all(['guides.html','companions.html','sitemap.xml'].map(read));
 for(const city of ['Delhi','Mumbai','Bengaluru','Hyderabad','Kolkata','Pune']){
  const file=city.toLowerCase()+'-companion.html';
  for(const page of [hub,explore,sitemap])assert.ok(page.includes(file));
  const guide=await read(file);
  const search=guide.match(/href="companions\.html(\?city=[^"]+&amp;category=[^"]+)"/)[1].replace('&amp;','&');
  const h=await harness({search});
  const first=h.ctx.list();await settle();
  assert.equal(h.calls[0].p_city,city);
  assert.equal(h.calls[0].p_category,new URLSearchParams(search).get('category'));
  assert.equal(h.$('directory-filter-label').textContent,'Filters (2)');
  assert.equal(h.$('city-context-label').textContent,city+' companions');
  h.pending.shift()({data:[{public_id:'test'}]});await first;
 }
 const other=await harness({search:'?city=Unknown&category=Unknown'});
 assert.equal(other.ctx.readDirectoryFilters().city,'');
 assert.equal(other.$('city-context').hidden,true);
});
