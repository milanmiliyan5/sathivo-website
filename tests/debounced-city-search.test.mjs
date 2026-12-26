import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {createDebouncedSearch} from '../js/debounced-search.js';
const source=await readFile(new URL('../js/companions-page.js',import.meta.url),'utf8');
function clock(){
 let now=0,next=0;const jobs=new Map();
 return {schedule(fn,delay){const id=++next;jobs.set(id,{fn,at:now+delay});return id;},clear(id){jobs.delete(id);},advance(ms){now+=ms;for(const [id,job] of [...jobs])if(job.at<=now){jobs.delete(id);job.fn();}},count:()=>jobs.size};
}
const settle=()=>new Promise(r=>setImmediate(r));
test('debouncer schedules one trailing action, cancels explicitly and ignores stale queued callback',()=>{
 const c=clock(),values=[];const d=createDebouncedSearch(v=>values.push(v),350,c);
 for(const v of ['B','Bh','Bhu','Bhub','Bhuba','Bhuban','Bhubane','Bhubanes','Bhubaneswar']){d.schedule(v);c.advance(30);}
 assert.deepEqual(values,[]);c.advance(319);assert.deepEqual(values,[]);c.advance(1);assert.deepEqual(values,['Bhubaneswar']);
 d.schedule('Delhi');assert.equal(d.cancel(),true);c.advance(1000);assert.deepEqual(values,['Bhubaneswar']);
 let stale;const guarded=createDebouncedSearch(v=>values.push(v),350,{schedule(fn){stale=fn;return 1;},clear(){}});
 guarded.schedule('old');const callback=stale;guarded.cancel();callback();assert.deepEqual(values,['Bhubaneswar']);
});
async function harness(){
 const c=clock(),nodes={},listeners={},pending=[],calls=[];let ctx;
 const $=id=>id==='explore-quick-categories'?null:nodes[id]??={id,value:'',hidden:false,checked:false,disabled:false,dataset:{},children:[],events:{},append(){},addEventListener(name,fn){this.events[name]=fn;},replaceChildren(...children){this.children=children;},focus(){},scrollIntoView(){}};
 const window={matchMedia:()=>({matches:false}),addEventListener(name,fn){listeners[name]=fn;}};
 ctx=vm.createContext({$,window,savedView:false,directory:true,filtersReady:false,request:0,page:0,
  directoryFilterKey:'',discoverCursors:new Map(),discoverSeed:'test',locationsLoaded:true,currentUser:null,
  document:{createElement:()=>({append(){}})},URLSearchParams,location:{search:''},Option:class{},
  statesAndUTs:[],experienceCategoryGroups:[],opts(){},districts(){},refreshCitySuggestions(){},syncCitySearch(){},
  setupExploreCategories(){},syncExploreCategories(){},selectedLocationIds:()=>null,
  selectedCity:()=>$('city').value==='__other__'?$('city-custom').value.trim():$('city').value,
  el:()=>({}),feedNodes:rows=>rows,enrichDirectoryCards:async()=>{},boundedRead:read=>read(),
  createDebouncedSearch:(run,delay)=>createDebouncedSearch(run,delay,c),
  publicClient:{rpc(name,args){return {select(){calls.push(args);return new Promise(r=>pending.push(r));}};}}
 });
 vm.runInContext(source.slice(source.indexOf('const publicReads=new Map();'),source.indexOf('const locationCacheKey=')),ctx);
 vm.runInContext(source.slice(source.indexOf('function scrollToDirectoryResults('),source.indexOf('function bookingForm(')),ctx);
 // The extracted list's category sync is stubbed; actual input handlers and list are exercised.
 vm.runInContext(source.slice(source.indexOf('function setupDirectory(){'),source.indexOf('function refreshAccountInBackground()')),ctx);
 ctx.setupDirectory();$('city').value='__other__';$('sort').value='discover';
 const change=(value,event='input',extra={})=>{$('city-custom').value=value;$('city-custom').events[event]({target:$('city-custom'),...extra});};
 return {c,$,ctx,calls,pending,change,listeners};
}
test('rapid input starts one RPC, old response cannot render during debounce, blur does not repeat',async()=>{
 const h=await harness();const original=h.ctx.list();await settle();assert.equal(h.calls.length,1);
 for(const city of ['B','Bh','Bhu','Bhub','Bhubaneswar']){h.change(city);h.c.advance(30);}
 assert.equal(h.calls.length,1);assert.equal(h.$('next').disabled,true);
 h.pending.shift()({data:[{public_id:'stale'}]});await original;assert.notEqual(h.$('results').children[0]?.public_id,'stale');
 h.c.advance(320);await settle();assert.equal(h.calls.length,2);assert.equal(h.calls[1].p_city,'Bhubaneswar');
 h.pending.shift()({data:[{public_id:'fresh'}]});await settle();assert.equal(h.$('results').children[0].public_id,'fresh');
 h.change('Bhubaneswar','change');h.c.advance(1000);await settle();assert.equal(h.calls.length,2);
});
test('submit and immediate filter change cancel trailing search; clearing city still loads all cities',async()=>{
 const h=await harness();h.change('De');h.$('filters').onsubmit({preventDefault(){}});await settle();
 assert.equal(h.calls.length,1);assert.equal(h.calls[0].p_city,'De');h.pending.shift()({data:[{public_id:'first'}]});await settle();
 h.c.advance(1000);await settle();assert.equal(h.calls.length,1);
 h.change('Delhi');h.$('gender-filter').value='female';h.$('filters').onchange({target:h.$('gender-filter')});await settle();
 assert.equal(h.calls.length,2);assert.equal(h.calls[1].p_gender,'female');assert.equal(h.calls[1].p_city,'Delhi');h.pending.shift()({data:[{public_id:'second'}]});await settle();
 h.c.advance(1000);await settle();assert.equal(h.calls.length,2);
 h.change('');h.c.advance(350);await settle();assert.equal(h.calls.length,3);assert.equal(h.calls[2].p_city,null);h.pending.shift()({data:[{public_id:'all'}]});await settle();
});
test('IME composition waits for committed text; pagehide cancels pending search and BFCache restore resumes it',async()=>{
 const h=await harness();h.$('city-custom').events.compositionstart({});
 h.change('ଭ','input',{isComposing:true});h.c.advance(1000);await settle();assert.equal(h.calls.length,0);
 h.change('ଭୁବନେଶ୍ୱର','input',{isComposing:true});h.$('city-custom').events.compositionend({});
 h.change('ଭୁବନେଶ୍ୱର');h.c.advance(350);await settle();assert.equal(h.calls.length,1);h.pending.shift()({data:[{public_id:'oriya'}]});await settle();
 h.change('Pune');h.listeners.pagehide({});h.c.advance(1000);await settle();assert.equal(h.calls.length,1);
 h.listeners.pageshow({persisted:true});await settle();assert.equal(h.calls.length,2);assert.equal(h.calls[1].p_city,'Pune');h.pending.shift()({data:[{public_id:'restored'}]});await settle();
});
test('late city suggestions preserve custom text while updating dropdown options',async()=>{
 let finish;const nodes={city:{value:'',add(){}},'city-custom':{value:'',hidden:true},state:{value:'Odisha'},district:{value:''},'city-filter-hint':{}};
 const ctx=vm.createContext({$:id=>nodes[id],citySuggestionRequest:0,popularIndianCities:[],selectedLocationIds:()=>[1],
  sharedPublicRead:(k,read)=>read(),boundedRead:read=>read(),publicClient:{rpc:()=>new Promise(r=>finish=r)},
  opts(){nodes.city.value='';},normalized:v=>v.toLowerCase(),Option:class{},});
 vm.runInContext(source.slice(source.indexOf('function syncCitySearch()'),source.indexOf('function districts()')),ctx);
 const pending=ctx.refreshCitySuggestions();nodes.city.value='__other__';nodes['city-custom'].value='Berhampur';nodes['city-custom'].hidden=false;
 finish({data:[{city_name:'Bhubaneswar'}]});await pending;
 assert.equal(nodes.city.value,'__other__');assert.equal(nodes['city-custom'].value,'Berhampur');assert.equal(nodes['city-custom'].hidden,false);
});
