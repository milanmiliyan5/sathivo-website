import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,mkdtempSync,existsSync,writeFileSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {runInNewContext} from 'node:vm';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {START,END,active} from '../js/new-year-greeting.js';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const src=read('js/new-year-greeting.js');
const code=src.split("if(typeof document!=='undefined'")[0].replaceAll('export ','');
test('one Indian calendar day only, on low-interruption pages',()=>{
 assert.equal(new Date(START).toISOString(),'2026-12-31T18:30:00.000Z');
 assert.equal(END-START,86400000);
 assert.deepEqual([START-1,START,END-1,END,END+365*86400000].map(active),[false,true,true,false,false]);
 for(const name of readdirSync(new URL('../',import.meta.url)).filter(x=>x.endsWith('.html'))){
  const html=read(name),wanted=['index.html','companions.html','account.html'].includes(name);
  for(const asset of ['new-year-greeting.css','new-year-greeting.js'])
   assert.equal(html.split(asset).length-1,Number(wanted),name);
 }
 assert.doesNotMatch(src,/Notification\(|requestPermission|serviceWorker|sendBeacon|\.insert\(|\.update\(/);
});
function setup({userId=null,now=START-25,storage=new Map(),claim=true}={}){
 const events={},timers=new Map(),d=()=>false;
 let id=0,shows=0,claims=0,busy=false,typing=false,focused=true;
 const doc={hidden:false,hasFocus:()=>focused,documentElement:{matches:d},body:{matches:d},
  querySelector:()=>busy,activeElement:{matches:()=>typing},addEventListener:(k,f)=>events[k]=f};
 const localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
 const ctx={document:doc,window:{addEventListener:(k,f)=>events[k]=f},navigator:{},location:{pathname:'/companions.html',hash:''},
  Date:{now:()=>now,parse:Date.parse},localStorage,sessionStorage:localStorage,
  setTimeout(fn,ms){timers.set(++id,{fn,due:now+ms});return id},clearTimeout(k){timers.delete(k)}};
 const start=runInNewContext(code+'\nstartGreeting',ctx);
 let dialog;
 start(async()=>({userId,client:{rpc:async name=>{
  assert.equal(name,'claim_new_year_2027');claims++;return {data:claim};
 }}}),()=>{
  shows++;let onClose;
  return dialog={open:true,addEventListener:(k,fn)=>onClose=fn,close(){this.open=false;onClose()}};
 });
 return {doc,events,storage,shows:()=>shows,claims:()=>claims,isOpen:()=>dialog?.open,
  block:v=>busy=v,typing:v=>typing=v,focus:v=>focused=v,
  async advance(t){
   now=t;
   for(let i=0;i<10;i++){
    const entry=[...timers.entries()].find(([,x])=>x.due<=now);
    if(!entry)return;
    timers.delete(entry[0]);await entry[1].fn();
   }
   throw Error('Unexpected timer loop');
  }};
}
test('already open at midnight, expiry and guest deduplication on refresh',async()=>{
 const a=setup();await a.advance(START-1);assert.equal(a.shows(),0);
 await a.advance(START);assert.equal(a.shows(),1);assert.equal(a.isOpen(),true);
 const b=setup({storage:a.storage,now:START});await b.advance(START+6000);assert.equal(b.shows(),0);
 await a.advance(END);assert.equal(a.isOpen(),false);
});
test('hidden tab waits for return and respects a call, form and another modal',async()=>{
 const a=setup({userId:'fixture'});a.doc.hidden=true;a.events.visibilitychange();
 await a.advance(START);assert.equal(a.claims(),0);
 a.doc.hidden=false;a.block(true);a.events.visibilitychange();await a.advance(START+300);
 a.block(false);a.typing(true);await a.advance(START+3300);
 a.typing(false);a.focus(false);await a.advance(START+6300);assert.equal(a.claims(),0);
 a.focus(true);a.events.focus();await a.advance(START+6600);
 assert.equal(a.shows(),1);assert.equal(a.claims(),1);
 a.events.pagehide();a.events.pageshow({persisted:true});await a.advance(START+9500);assert.equal(a.shows(),1);
});
test('only the winning device displays a member greeting and sign-in after a guest view stays quiet',async()=>{
 const other=setup({userId:'fixture',claim:false});await other.advance(START);assert.equal(other.shows(),0);
 const guest=setup();await guest.advance(START);
 const member=setup({userId:'fixture',storage:guest.storage});await member.advance(START);
 assert.equal(member.shows(),0);assert.equal(member.claims(),1);
 const expired=setup({now:END});await expired.advance(END+5000);assert.equal(expired.shows(),0);
});
const chrome=['/usr/bin/google-chrome','/opt/google/chrome/chrome'].find(p=>existsSync(p));
test('mobile dialog fits, closes on incoming call, and Explore works',{skip:!chrome},()=>{
 const dir=mkdtempSync(join(tmpdir(),'ny27-'));
 try{
  const file=join(dir,'card.html');
  writeFileSync(file,`<!doctype html><meta charset="utf-8">
   <style>${read('new-year-greeting.css')}</style><body><output id="result">waiting</output>
   <script type="module">${code}
   const assert=(v,msg)=>{if(!v)throw Error(msg)};
   const result=document.querySelector('#result');
   try{
    let opened=0;
    const first=showGreeting(()=>opened++);
    assert(first.open&&first.querySelector('canvas').width>0,'render');
    assert(first.scrollWidth<=first.clientWidth+1,'horizontal overflow');
    assert(first.getBoundingClientRect().width<=innerWidth,'viewport');
    assert(first.querySelector('.ny27-go').getBoundingClientRect().bottom<=innerHeight,'cta');
    const call=document.createElement('aside');call.className='incoming-video-alert';document.body.append(call);
    await Promise.resolve();assert(!first.open,'call takes precedence');call.remove();
    const second=showGreeting(()=>opened++);second.querySelector('.ny27-x').click();
    assert(!second.open&&opened===0,'dismiss');
    const third=showGreeting(()=>opened++);third.querySelector('.ny27-go').click();
    assert(!third.open&&opened===1,'explore');
    result.textContent='mobile-passed';
   }catch(e){result.textContent='error '+e.message}
   </script>`);
  const html=execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking','--window-size=390,844',
    '--user-data-dir='+join(dir,'chrome'),'--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:25000,stdio:['ignore','pipe','pipe']});
  assert.equal(html.match(/<output id="result">([^<]*)/i)?.[1],'mobile-passed');
 }finally{rmSync(dir,{recursive:true,force:true})}
});
