import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';

const source=readFileSync(new URL('../supabase/functions/track-site-visit/index.ts',import.meta.url),'utf8');
const factory=stripTypeScriptTypes(source.slice(source.indexOf('function createAdminClient'),source.indexOf('function indiaDate')));
const origin='https://backend.example.invalid';
const rpc=origin+'/rest/v1/rpc/consume_edge_rate_limit_server';
const skew={code:'PGRST303',message:'JWT issued at future'};
function client(respond,key='sb_secret_fixture'){
  const attempts=[],waits=[];
  const ctx={URL,Headers,Request,createClient:(_url,_key,options)=>options.global.fetch,
    setTimeout:(resolve,ms)=>{waits.push(ms);resolve()},
    fetch:async(url,init)=>{attempts.push({url,init});return respond(attempts.length)}};
  const send=vm.runInNewContext(factory+'\ncreateAdminClient',ctx)(origin,key);
  return {send,attempts,waits};
}
test('visitor RPC retries only the rejected call after the clock catches up',async()=>{
  const {send,attempts,waits}=client(n=>n===1?Response.json(skew,{status:401}):Response.json(true));
  const response=await send(rpc,{method:'POST',headers:{apikey:'sb_secret_fixture',Authorization:'Bearer sb_secret_fixture'},body:'{}'});
  assert.equal(await response.json(),true);
  assert.deepEqual(waits,[1100]);
  assert.equal(attempts.length,2);
  for(const {url,init} of attempts){
    assert.equal(url,rpc);
    assert.equal(init.headers.has('Authorization'),false);
    assert.equal(init.headers.get('apikey'),'sb_secret_fixture');
    assert.equal(init.body,'{}');
  }
});
test('persistent skew stops after one retry and keeps the legacy authorization header',async()=>{
  const {send,attempts}=client(()=>Response.json(skew,{status:401}),'fixture');
  const response=await send(rpc,{headers:{Authorization:'Bearer fixture'}});
  assert.deepEqual(await response.json(),skew);
  assert.equal(attempts.length,2);
  assert.equal(attempts[1].init.headers.get('Authorization'),'Bearer fixture');
});
test('do not replay ambiguous writes, unrelated rejections or aborted requests',async()=>{
  for(const [status,reason,path,signal] of [
    [500,skew],[401,{...skew,message:'JWT expired'}],[401,{...skew,code:'other'}],
    [403,skew],[401,skew,origin+'/auth/v1/user'],[401,skew,'https://other.invalid/rest/v1/'],
    [401,skew,rpc,AbortSignal.abort()]
  ]){
    const {send,attempts}=client(()=>Response.json(reason,{status}));
    const response=await send(path??rpc,{method:'POST',body:'{}',signal});
    assert.equal(attempts.length,1);
    assert.deepEqual(await response.json(),reason);
  }
  const {send,attempts}=client(()=>{throw new TypeError('connection lost')});
  await assert.rejects(send(rpc,{method:'POST',body:'{}'}),/connection lost/);
  assert.equal(attempts.length,1);
});
