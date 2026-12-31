import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {getSathivoClient} from '../js/supabase-client.js';

const rejected={data:{user:null},error:{status:403,code:'bad_jwt',message:'Invalid JWT: token is expired'}};
const verified={data:{user:{id:'a'}},error:null};
const initial={user:{id:'a'},access_token:'first'};
const renewed={user:{id:'a'},access_token:'second'};
function fixture(){
 let session=initial, reads=0, refreshes=0;
 const auth={
  async getSession(){return {data:{session}}},
  async getUser(){reads++;return session===renewed?verified:rejected},
  async refreshSession(){refreshes++;session=renewed;return {data:{session}}},
  onAuthStateChange(){}
 };
 return {auth,counts:()=>[reads,refreshes],change:value=>{session=value}};
}
test('only one renewal and one verified retry for concurrent expired account reads',async t=>{
 const f=fixture();
 globalThis.supabase={createClient:()=>({auth:f.auth})};
 t.after(()=>{delete globalThis.supabase;delete globalThis.__sathivoSupabaseClient});
 const {auth}=await getSathivoClient();
 const results=await Promise.all(Array.from({length:12},()=>auth.getUser()));
 assert.ok(results.every(r=>r.data.user?.id==='a'));
 assert.deepEqual(f.counts(),[2,1]);
});

test('real bundled SDK recovers when the server rejects a locally unexpired token',async()=>{
 const sdk=vm.createContext({URL,URLSearchParams,console,setTimeout,clearTimeout,setInterval,clearInterval,Headers,Request,Response,AbortController,TextEncoder,TextDecoder,WebSocket:globalThis.WebSocket,crypto:globalThis.crypto,fetch:async()=>{throw Error('offline fixture only')}});
 vm.runInContext(readFileSync(new URL('../assets/vendor/supabase-2.116.0.js',import.meta.url),'utf8'),sdk);
 const state={...initial,refresh_token:'fixture',expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,token_type:'bearer'};
 let stored=JSON.stringify(state);
 const storage={getItem:k=>k==='fixture'?stored:null,setItem:(k,v)=>{if(k==='fixture')stored=v},removeItem:()=>{stored=null}};
 const calls=[];
 const fake=async url=>{
  const path=new URL(url).pathname.split('/').pop();calls.push(path);
  const status=calls.length===1?403:200;
  const body=status===403?{code:'bad_jwt',msg:'Invalid JWT: token is expired'}:path==='token'?{...state,...renewed}:state.user;
  return new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','X-Supabase-Api-Version':'2024-01-01'}});
 };
 const {auth}=sdk.supabase.createClient('https://auth.example.invalid','fixture',{global:{fetch:fake},auth:{storage,storageKey:'fixture',persistSession:true,autoRefreshToken:false,detectSessionInUrl:false}});
 const {installSessionRecovery}=await import('../js/session-recovery.js');
 installSessionRecovery(auth);
 const result=await auth.getUser();
 assert.deepEqual(calls,['user','token','user']);
 assert.equal(result.data.user?.id,'a');
});

test('explicit token, unrelated rejection, logout or account switch must not trigger renewal',async()=>{
 const {installSessionRecovery}=await import('../js/session-recovery.js');
 for(const mode of ['explicit','forbidden','offline','logout','switch']){
  const f=fixture();
  f.auth.getUser=async()=>{
   if(mode==='switch')f.change({user:{id:'b'},access_token:'other'});
   if(mode==='logout')f.change(null);
   if(mode==='forbidden')return {data:{user:null},error:{code:'forbidden',status:403}};
   if(mode==='offline')return {data:{user:null},error:{status:0}};
   return rejected;
  };
  installSessionRecovery(f.auth);
  const result=await f.auth.getUser(mode==='explicit'?'explicit':undefined);
  assert.equal(result.data.user,null,mode);assert.equal(f.counts()[1],0,mode);
 }
});
test('persistent failure stays bounded and a new login can verify immediately',async()=>{
 const {installSessionRecovery}=await import('../js/session-recovery.js');
 const f=fixture();let reads=0;
 f.auth.getUser=async()=>{reads++;return rejected};
 installSessionRecovery(f.auth);
 for(let i=0;i<8;i++)assert.equal((await f.auth.getUser()).data.user,null);
 assert.equal(reads,2);assert.equal(f.counts()[1],1);
 f.change({user:{id:'b'},access_token:'other'});
 await f.auth.getUser();assert.ok(reads>2);
});

test('logout during verification discards a late success without refreshing',async()=>{
 const {installSessionRecovery}=await import('../js/session-recovery.js');
 const f=fixture();let notify,finish;
 f.auth.onAuthStateChange=fn=>{notify=fn};
 f.auth.getUser=()=>new Promise(resolve=>{finish=resolve});
 installSessionRecovery(f.auth);
 const attempt=f.auth.getUser();
 await new Promise(r=>setImmediate(r));
 notify('SIGNED_OUT',null);
 finish(verified);
 const result=await attempt;
 assert.equal(result.data.user,null);
 assert.equal(result.error.name,'AuthSessionMissingError');
 assert.equal(f.counts()[1],0);
});

test('when a sibling tab already rotated the session, verify it without a second renewal',async()=>{
 const {installSessionRecovery}=await import('../js/session-recovery.js');
 const f=fixture();let reads=0;
 f.auth.getUser=async()=>{
  if(++reads===1){f.change(renewed);return rejected}
  return verified;
 };
 installSessionRecovery(f.auth);
 assert.equal((await f.auth.getUser()).data.user.id,'a');
 assert.equal(reads,2);
 assert.equal(f.counts()[1],0);
});
