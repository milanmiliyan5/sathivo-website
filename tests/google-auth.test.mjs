import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {googleRedirect,inspectGoogleReturn,createGooglePkceClient,beginGoogle,finishGoogle} from '../js/google-auth.js';
const memory=()=>{const map=new Map();return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)}};
const code='b19c319a-a11e-45fd-97d0-7b7df1829135';
const key='sathivo.google.attempt.v1',verifier='sathivo.google.pkce.v1-code-verifier';
test('only initiated same-tab PKCE callbacks with a fresh marker are accepted',()=>{
 const s=memory(),now=1000000;
 assert.equal(inspectGoogleReturn(googleRedirect+'?google-test=1',s,now).test,true);
 assert.equal(inspectGoogleReturn(googleRedirect+'?code='+code,s,now).code,null);
 s.setItem(key,String(now-1000));
 assert.equal(inspectGoogleReturn(googleRedirect+'?code='+code,s,now).code,code);
 for(const suffix of ['?code='+code+'#access_token=bad','?code='+code+'&code='+code,'?code='+code+'&error=denied','?access_token=bad','#code='+code])assert.equal(inspectGoogleReturn(googleRedirect+suffix,s,now).code,null);
 assert.equal(inspectGoogleReturn('https://example.com/account.html?code='+code,s,now).code,null);
 assert.equal(inspectGoogleReturn(googleRedirect+'?code='+code,s,now+600000).code,null);
});
test('OAuth verifier alone survives reload; main and recovery client defaults are untouched',()=>{
 const s=memory();let opts;const sdk={createClient:(u,k,o)=>{opts=o.auth;return {}}};
 createGooglePkceClient(sdk,{supabaseUrl:'https://example.com',publishableKey:'public'},s);
 assert.equal(opts.flowType,'pkce');assert.equal(opts.detectSessionInUrl,false);
 opts.storage.setItem(verifier,'pkce');opts.storage.setItem('sathivo.google.pkce.v1','session-secret');
 assert.equal(s.getItem(verifier),'pkce');assert.equal(s.getItem('sathivo.google.pkce.v1'),null);
});
test('Google start requests basic identity only and validates the returned authorize URL',async()=>{
 const s=memory(),backend='https://example.com';let args;
 const mainAuth={getSession:async()=>({data:{session:null}})};
 const client={auth:{signInWithOAuth:async a=>{args=a;s.setItem(verifier,'verifier');return {data:{url:backend+'/auth/v1/authorize?code_challenge=abc&code_challenge_method=s256'}}}}};
 await beginGoogle({client,mainAuth,storage:s,backendUrl:backend});
 assert.equal(args.provider,'google');assert.equal(args.options.scopes,'openid email profile');assert.equal(args.options.redirectTo,googleRedirect);
 client.auth.signInWithOAuth=async()=>({data:{url:'https://attacker.example/'}});
 await assert.rejects(beginGoogle({client,mainAuth,storage:s,backendUrl:backend}));assert.equal(s.getItem(key),null);
});
test('verified Google callback uses server identity and existing profile; missing profile requires setup',async()=>{
 for(const profile of [null,{adult_confirmed:true,boundaries_accepted:true,setup_stage:'complete'}]){
 const s=memory();s.setItem(key,'100');s.setItem(verifier,'verifier');
 const user={id:'uid',email:'test@example.com',email_confirmed_at:'yes',identities:[{provider:'google'}]};
 let adoption=0;
 const mainAuth={getSession:async()=>({data:{session:null}}),setSession:async()=>{adoption++;return {data:{user}}}};
 const client={auth:{exchangeCodeForSession:async()=>({data:{session:{user,access_token:'fixture',refresh_token:'fixture'}}}),getUser:async()=>({data:{user}})},from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:profile})})})})};
 assert.equal((await finishGoogle({client,mainAuth,storage:s,code})).needsSetup,!profile);
 assert.equal(adoption,1);assert.equal(s.getItem(key),null);assert.equal(s.getItem(verifier),null);
 }
});
test('unverified or non-Google identity never enters main session',async()=>{
 const s=memory();let adoption=0;
 const user={id:'uid',email:'test@example.com',identities:[{provider:'email'}]};
 const mainAuth={getSession:async()=>({data:{session:null}}),setSession:async()=>{adoption++}};
 const client={auth:{exchangeCodeForSession:async()=>({data:{session:{user,access_token:'fixture',refresh_token:'fixture'}}}),getUser:async()=>({data:{user}})}};
 await assert.rejects(finishGoogle({client,mainAuth,storage:s,code}));assert.equal(adoption,0);
});
test('Google first profile requires explicit safety declarations; public login preserves referral signup',async()=>{
 const profile=await readFile(new URL('../js/profile-page.js',import.meta.url),'utf8');
 const account=await readFile(new URL('../js/account-page.js',import.meta.url),'utf8');
 const html=await readFile(new URL('../account.html',import.meta.url),'utf8');
 assert.match(profile,/adult_confirmed\.checked=!googleFirst&&/);
 assert.match(profile,/boundaries_accepted\.checked=!googleFirst&&/);
 assert.match(account,/const googleEnabled=authConfig\.accountsEnabled&&location\.origin===new URL\(googleRedirect\)\.origin;/);
 assert.match(account,/sathivo_referral_google_start/);
 assert.match(account,/sathivo_referral_google_capture/);
 assert.match(account,/result\.needsSetup/);
 assert.equal((html.match(/data-google-entry hidden/g)||[]).length,2);
 assert.equal((html.match(/data-google-referral hidden/g)||[]).length,2);
 assert.doesNotMatch(html,/Testing preview|For invited testers/);
 assert.match(account,/control\.hidden=!googleEnabled/);
 assert.match(account,/if\(!googleEnabled\|\|!appClient\|\|busy\)return/);
});

test('vendored SDK preserves PKCE verifier across navigation without a URL session',async t=>{
 const {default:vm}=await import('node:vm');
 const {webcrypto}=await import('node:crypto');
 const source=await readFile(new URL('../assets/vendor/supabase-2.116.0.js',import.meta.url),'utf8');
 const calls=[];
 const fakeFetch=async(input,init)=>{
  calls.push({url:String(input),body:JSON.parse(init?.body??'{}')});
  return new Response(JSON.stringify({code:'invalid_grant',msg:'fixture'}),{status:400,headers:{'Content-Type':'application/json'}});
 };
 t.mock.method(globalThis,'fetch',fakeFetch);
 const context=vm.createContext({URL,URLSearchParams,console,setTimeout,clearTimeout,setInterval,clearInterval,fetch:fakeFetch,Headers,Request,Response,AbortController,TextEncoder,TextDecoder,WebSocket:globalThis.WebSocket,crypto:webcrypto,btoa,atob});
 vm.runInContext(source,context);
 const s=memory(),backend='https://auth.example.com',config={supabaseUrl:backend,publishableKey:'fixture-key'};
 const first=createGooglePkceClient(context.supabase,config,s);
 const url=await beginGoogle({client:first,mainAuth:{getSession:async()=>({data:{session:null}})},storage:s,backendUrl:backend});
 assert.equal(new URL(url).searchParams.get('redirect_to'),googleRedirect);
 assert.equal(new URL(url).searchParams.get('code_challenge_method'),'s256');
 const expected=JSON.parse(s.getItem(verifier));
 const second=createGooglePkceClient(context.supabase,config,s);
 await second.auth.exchangeCodeForSession(code);
 assert.equal(calls.length,1);
 assert.equal(new URL(calls[0].url).searchParams.get('grant_type'),'pkce');
 assert.equal(calls[0].body.code_verifier,expected);
 assert.equal(s.getItem(verifier),null);
});

test('Google account verification retries one server 500 without replaying code exchange',async t=>{
 const url='https://auth.example.invalid';
 let calls=0;
 t.mock.method(globalThis,'fetch',async()=>new Response('{}',{status:++calls===1?500:200}));
 const sdk={createClient:(_url,_key,options)=>options.global.fetch};
 const request=createGooglePkceClient(sdk,{supabaseUrl:url,publishableKey:'fixture'},memory());
 assert.equal((await request(url+'/auth/v1/user',{method:'GET'})).status,200);
 assert.equal(calls,2);
 calls=0;
 assert.equal((await request(url+'/auth/v1/token?grant_type=pkce',{method:'POST'})).status,500);
 assert.equal(calls,1);
});
