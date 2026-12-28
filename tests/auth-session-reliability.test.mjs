import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createAuthFetch} from '../js/auth-transport.js';
import {isAuthTemporarilyUnavailable} from '../js/read-deadline.js';
import {loadSignedListingPhoto} from '../js/signed-listing-photo.js';

const base='https://auth.example.invalid';
const path=base+'/auth/v1/user';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('one failed verified account GET is retried once with identical request data',async()=>{
 const attempts=[],events=[],waits=[];
 const init={method:'GET',headers:{Authorization:'Bearer fixture-only'}};
 const authFetch=createAuthFetch({supabaseUrl:base,wait:async ms=>waits.push(ms),report:e=>events.push(e),
  fetchImpl:async (url,options)=>{attempts.push({url,options});return new Response('{}',{status:attempts.length===1?500:200})}});
 assert.equal((await authFetch(path,init)).status,200);
 assert.deepEqual(attempts,[{url:path,options:init},{url:path,options:init}]);
 assert.deepEqual(waits,[250]);
 assert.deepEqual(events,[{operation:'account',status:500},{operation:'account',status:200}]);
});

test('never retry a second 500, credential errors, token refresh, mutations or other origins',async()=>{
 for(const [url,method,status,count] of [
  [path,'GET',500,2],[path,'GET',401,1],[path,'GET',429,1],[path,'GET',503,1],
  [path,'PUT',500,1],[base+'/auth/v1/token','POST',500,1],
  [base+'/auth/v1/verify','POST',500,1],[base+'/auth/v1/logout','POST',500,1],
  ['https://other.example.invalid/auth/v1/user','GET',500,1]
 ]){
  let calls=0;
  const authFetch=createAuthFetch({supabaseUrl:base,wait:async()=>{},fetchImpl:async()=>{calls++;return new Response('{}',{status})}});
  assert.equal((await authFetch(url,{method})).status,status);
  assert.equal(calls,count,url+' '+method+' '+status);
 }
});

test('an aborted account read is never replayed and its original response remains readable',async()=>{
 let calls=0;
 const controller=new AbortController();
 const authFetch=createAuthFetch({supabaseUrl:base,wait:async()=>controller.abort(),fetchImpl:async()=>{calls++;return new Response('failure',{status:500})}});
 const result=await authFetch(path,{signal:controller.signal});
 assert.equal(calls,1);assert.equal(await result.text(),'failure');
});

test('notifications distinguishes temporary Auth failure from a genuinely missing session',async()=>{
 const source=read('js/notifications-page.js');
 const init=source.slice(source.indexOf('async function init(){'),source.indexOf("window.addEventListener('pagehide'"));
 for(const [response,redirect] of [
  [{data:{user:null},error:{status:500}},false],
  [{data:{user:null},error:{name:'AuthRetryableFetchError',status:0}},false],
  [{data:{user:null},error:{name:'AuthSessionMissingError'}},true],
  [{data:{user:null},error:null},true]
 ]){
  const nodes={status:{},'notify-skeleton':{hidden:false}},routes=[];
  const ctx=vm.createContext({getSathivoClient:async()=>({auth:{getUser:async()=>response}}),
   isAuthTemporarilyUnavailable,client:null,user:null,$:k=>nodes[k],location:{replace:r=>routes.push(r)}});
  await vm.runInContext(init+'\ninit()',ctx);
  assert.equal(routes.length,redirect?1:0);
  if(!redirect)assert.match(nodes.status.textContent,/Could not verify your account/);
  assert.equal(nodes['notify-skeleton'].hidden,true);
 }
});

test('saved companion filter and referrals do not redirect during transient account failure',async()=>{
 const explore=read('js/companions-page.js');
 const branch=explore.slice(explore.indexOf(' if(savedOnly&&!currentUser){'),explore.indexOf(' if(savedOnly&&!favoritesLoaded){'));
 for(const [error,redirect] of [[{status:500},false],[{name:'AuthSessionMissingError'},true]]){
  const nodes={results:{replaceChildren(){}},status:{},retry:{hidden:true},'page-label':{}},route={href:''};
  const ctx=vm.createContext({savedOnly:true,currentUser:null,client:null,isAuthTemporarilyUnavailable,seq:1,request:1,
   readVerifiedViewer:async()=>({data:{user:null},error,temporarilyUnavailable:isAuthTemporarilyUnavailable({error})}),$:k=>nodes[k],location:route});
  await vm.runInContext('(async()=>{'+branch+'})()',ctx);
  assert.equal(Boolean(route.href),redirect);
  if(!redirect){assert.equal(nodes.retry.hidden,false);assert.match(nodes.status.textContent,/Could not verify/);}
 }
 const referrals=read('js/referrals-page.js');
 const referralInit=referrals.slice(referrals.lastIndexOf('try{client=await getSathivoClient()'));
 for(const [error,redirect] of [[{status:500},false],[{name:'AuthSessionMissingError'},true]]){
  const routes=[],messages=[];
  const ctx=vm.createContext({client:null,isAuthTemporarilyUnavailable,getSathivoClient:async()=>({auth:{getUser:async()=>({data:{user:null},error})}}),
   location:{replace:r=>routes.push(r)},message:m=>messages.push(m)});
  await vm.runInContext('(async()=>{'+referralInit+'})()',ctx);
  assert.equal(routes.length,redirect?1:0);
  assert.equal(messages.length,redirect?0:1);
 }
});

test('photo error retries once; a successful recovery resets the budget for a later browser revalidation',async()=>{
 const prior=globalThis.document;
 globalThis.document={hidden:false,addEventListener(){},body:{}};
 let signs=0,falls=0;const urls=[];
 const img={parentNode:null,onload:null,onerror:null,set src(value){urls.push(value)}};
 const host={isConnected:true,replaceChildren(child){child.parentNode=this}};
 try{
  loadSignedListingPhoto(host,img,async()=>({data:{signedUrl:'https://example.invalid/photo-'+ ++signs},error:null}),()=>{falls++;});
  await tick();
  assert.equal(signs,1);
  img.onerror();await tick();assert.equal(signs,2);
  // A successful second URL can later be revalidated by the browser.
  img.onload();img.onerror();await tick();assert.equal(signs,3);
  // A second consecutive failure stops rather than creating a retry loop.
  img.onerror();await tick();assert.equal(signs,3);assert.equal(falls,1);
  assert.deepEqual(urls,['https://example.invalid/photo-1','https://example.invalid/photo-2','https://example.invalid/photo-3']);
 }finally{globalThis.document=prior;}
});

test('signing refusal never retries or substitutes a public storage URL',async()=>{
 const prior=globalThis.document;
 globalThis.document={hidden:false,addEventListener(){},body:{}};
 let signs=0,falls=0;
 try{
  loadSignedListingPhoto({isConnected:true},{},async()=>{signs++;return {error:{status:403},data:null}},()=>falls++);
  await tick();assert.equal(signs,1);assert.equal(falls,1);
 }finally{globalThis.document=prior;}
});

test('viewer verification is independent of route flags and coalesces in-flight reads',async()=>{
 const source=read('js/companions-page.js');
 const helper=source.slice(source.indexOf('let viewerReadPending=null;'),source.indexOf('function refreshAccountInBackground('));
 let calls=0,resolve;
 const ctx=vm.createContext({client:null,isAuthTemporarilyUnavailable,boundedTask:fn=>Promise.resolve().then(fn),getSathivoClient:async()=>({auth:{getUser:()=>{calls++;return new Promise(r=>{resolve=r})}}})});
 vm.runInContext(helper,ctx);
 const requests=vm.runInContext('[readVerifiedViewer(),readVerifiedViewer()]',ctx);
 assert.equal(requests[0],requests[1]);
 await tick();assert.equal(calls,1);
 resolve({data:{user:null},error:{status:500}});
 assert.equal((await requests[0]).error.status,500);
 const next=vm.runInContext('readVerifiedViewer()',ctx);
 await tick();assert.equal(calls,2);
 resolve({data:{user:{id:'verified-fixture'}},error:null});
 assert.equal((await next).data.user.id,'verified-fixture');
});

test('verified viewer identity is classified without any route and fails closed on all auth errors',async()=>{
 const source=read('js/companions-page.js');
 const helper=source.slice(source.indexOf('let viewerReadPending=null;'),source.indexOf('function refreshAccountInBackground('));
 for(const [error,user,expectedUser,unavailable] of [
  [null,{id:'valid'},'valid',false],
  [null,null,null,false],
  [{name:'AuthSessionMissingError'},{id:'stale'},null,false],
  [{status:401},{id:'stale'},null,false],
  [{status:500},{id:'stale'},null,true],
  [{name:'AuthRetryableFetchError',status:0},null,null,true]
 ]){
  const ctx=vm.createContext({client:null,isAuthTemporarilyUnavailable,boundedTask:fn=>Promise.resolve().then(fn),
   getSathivoClient:async()=>({auth:{getUser:async()=>({data:{user},error})}})});
  vm.runInContext(helper,ctx);
  const state=await vm.runInContext('readVerifiedViewer()',ctx);
  assert.equal(state.data.user?.id||null,expectedUser);
  assert.equal(state.temporarilyUnavailable,unavailable);
 }
});
