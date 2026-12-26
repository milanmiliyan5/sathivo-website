import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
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
function harness({storage=new Map(),search='',state=null,scroll=0}={}){
 const nodes={},listeners={},pending=[],calls=[],scrolls=[];
 const $=id=>id==='explore-quick-categories'?null:nodes[id]??={id,value:'',hidden:false,checked:false,disabled:false,dataset:{},children:[],options:[],open:false,append(){},add(option){this.options.push(option);},replaceChildren(...children){this.children=children;},focus(){},scrollIntoView(){}};
 const window={scrollY:scroll,scrollTo:opts=>scrolls.push(opts.top),matchMedia:()=>({matches:false}),addEventListener(name,fn){listeners[name]=fn;}};
 const history={state,scrollRestoration:'auto',replaceState(value){this.state=value;}};
 const sessionStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
 const ctx=vm.createContext({$,window,history,sessionStorage,savedView:false,directory:true,bookingView:false,filtersReady:false,request:0,page:0,
  directoryFilterKey:'',discoverCursors:new Map(),discoverSeed:'0123456789abcdef',locationsLoaded:true,currentUser:null,initializing:false,
  document:{createElement:()=>({append(){}})},URLSearchParams,location:{search},Option:class{constructor(label,value){this.value=value;}},
  statesAndUTs:[],experienceCategoryGroups:[],opts(){},districts(){$('district').value='';$('city').value='';$('city-custom').value='';},refreshCitySuggestions(){},syncCitySearch(){},
  setupExploreCategories(){},syncExploreCategories(){},selectedLocationIds:(state)=>state==='Odisha'?[4]:null,
  selectedCity:()=>$('city').value==='__other__'?$('city-custom').value.trim():$('city').value,
  el:()=>({}),feedNodes:rows=>rows,enrichDirectoryCards:async()=>{},boundedRead:read=>read(),requestAnimationFrame:fn=>fn(),
  publicClient:{rpc(name,args){return {select(){calls.push(args);return new Promise(r=>pending.push(r));}};}}
 });
 vm.runInContext(source.slice(source.indexOf('const publicReads=new Map();'),source.indexOf('const locationCacheKey=')),ctx);
 vm.runInContext(source.slice(source.indexOf('function scrollToDirectoryResults('),source.indexOf('function bookingForm(')),ctx);
 vm.runInContext(source.slice(source.indexOf('function setupDirectory(){'),source.indexOf('function refreshAccountInBackground()')),ctx);
 ctx.setupDirectory();
 const change=(id,value)=>{$(id).value=value;$('filters').onchange({target:$(id)});};
 const apply=()=>$('filters').onsubmit({preventDefault(){}});
 return {$,ctx,calls,pending,change,apply,listeners,history,storage,scrolls};
}
test('dropdowns, sort and custom city are drafts until Apply; old request remains valid',async()=>{
 const h=harness();const original=h.ctx.list();await settle();
 h.change('state','Odisha');h.change('gender-filter','female');h.change('city','__other__');h.change('city-custom','Bhubaneswar');h.change('sort','price_asc');
 await settle();assert.equal(h.calls.length,1);
 h.pending.shift()({data:[{public_id:'original'}]});await original;assert.equal(h.$('results').children[0].public_id,'original');
 h.apply();await settle();assert.equal(h.calls.length,2);
 assert.equal(h.calls[1].p_city,'Bhubaneswar');assert.equal(h.calls[1].p_gender,'female');assert.equal(h.calls[1].p_location_ids[0],4);assert.equal(h.calls[1].p_sort,'price_asc');
 h.pending.shift()({data:[{public_id:'fresh'}]});await settle();
 assert.equal(h.$('results').children[0].public_id,'fresh');
});
test('pagination and retry keep applied filters even while the next draft is edited',async()=>{
 const h=harness();h.change('gender-filter','female');h.apply();await settle();
 h.pending.shift()({data:Array.from({length:11},(_,i)=>({public_id:'p'+i}))});await settle();
 h.change('gender-filter','male');h.$('next').onclick();await settle();
 assert.equal(h.calls[1].p_gender,'female');assert.match(h.calls[1].p_sort,/:p9$/);
 h.pending.shift()({data:[{public_id:'p10'}]});await settle();
 const retry=h.ctx.list();await settle();assert.equal(h.calls[2].p_gender,'female');h.pending.shift()({data:[{public_id:'p10'}]});await retry;
});
test('back/return restores applied filters, Discover seed, cursor, page and scroll after render',async()=>{
 const h=harness({scroll:840});h.change('gender-filter','female');h.apply();await settle();
 h.pending.shift()({data:Array.from({length:11},(_,i)=>({public_id:'p'+i}))});await settle();
 h.$('next').onclick();await settle();h.pending.shift()({data:[{public_id:'p10'}]});await settle();
 h.change('gender-filter','male');h.listeners.pagehide();
 const snapshot=h.history.state.sathivoExplore;
 assert.equal(snapshot.filters.gender,'female');assert.equal(snapshot.page,1);
 for(const options of [{storage:h.storage,search:'?returnExplore='+snapshot.token},{state:h.history.state}]){
  const returned=harness(options);const work=returned.ctx.list();await settle();
  assert.equal(returned.$('gender-filter').value,'female');
  assert.equal(returned.calls[0].p_sort,h.calls[1].p_sort);
  assert.deepEqual(returned.scrolls,[]);
  returned.pending.shift()({data:[{public_id:'p10'}]});await work;
  assert.deepEqual(returned.scrolls,[840]);
 }
 const fresh=harness({storage:h.storage});assert.equal(fresh.$('gender-filter').value,'');
});
test('city suggestions remove postal codes and broad phrases while keeping Indian-script names',()=>{
 const h=harness();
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
