import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {getSathivoClient,getSathivoPublicClient} from '../js/supabase-client.js';

const read=path=>readFile(new URL('../'+path,import.meta.url),'utf8');

test('public Supabase client never restores or persists expired account sessions',async()=>{
 const previous=globalThis.supabase;
 const created=[],listeners=[];
 const getUser=async()=>({data:{user:null}});
 try{
  globalThis.supabase={createClient:(url,key,opts)=>{
   created.push({url,key,opts});
   const auth={getUser,onAuthStateChange(){listeners.push(opts.auth.storageKey)}};
   return {url,key,opts,auth};
  }};
  const [anonymous,anonymousAgain,loggedIn,loggedInAgain]=await Promise.all([
   getSathivoPublicClient(),getSathivoPublicClient(),getSathivoClient(),getSathivoClient()
  ]);
  assert.equal(anonymous,anonymousAgain);
  assert.equal(loggedIn,loggedInAgain);
  assert.equal(created.length,2);
  assert.deepEqual(listeners,[loggedIn.opts.auth.storageKey]);
  assert.equal(anonymous.auth.getUser,getUser);
  assert.notEqual(loggedIn.auth.getUser,getUser);
  assert.equal(anonymous.opts.auth.persistSession,false);
  assert.equal(anonymous.opts.auth.autoRefreshToken,false);
  assert.equal(anonymous.opts.auth.detectSessionInUrl,false);
  assert.notEqual(anonymous.opts.auth.storageKey,loggedIn.opts.auth.storageKey);
  assert.equal(loggedIn.opts.auth.persistSession,true);
  assert.equal(anonymous.key,loggedIn.key);
 }finally{
  if(previous===undefined)delete globalThis.supabase;else globalThis.supabase=previous;
 }
});

test('public directory can initialize filters and profiles without a valid login',async()=>{
 const source=await read('js/companions-page.js');
 const directory=await read('companions.html');
 const detail=await read('companion.html');
 assert.match(source,/getSathivoPublicClient/);
 assert.match(source,/opts\('state',statesAndUTs/);
 assert.match(source,/sharedPublicRead\('location-index',\(\)=>boundedRead\(\(\)=>publicClient\.from\('profile_locations'\)/);
 assert.match(source,/publicClient\.rpc\('browse_public_companions_v3'/);
 assert.match(source,/publicClient\.rpc\('browse_public_city_suggestions'/);
 assert.match(source,/signListingPhoto\(publicClient,row\.photo_path\)/);
 assert.match(await read('js/listing-photo-signing.js'),/client\.storage\.from\('listing-photos'\)/);
 assert.match(source,/publicClient\.from\('companion_listings'\)/);
 const verifier=source.slice(source.indexOf('function readVerifiedViewer(){'),source.indexOf('function refreshAccountInBackground('));
 assert.match(verifier,/await boundedTask\(\(\)=>client\.auth\.getUser\(\)\)/);
 assert.doesNotMatch(verifier,/bookingView|savedView|location\.search/);
 assert.match(source,/refreshAccountInBackground\(accountRead\)/);
 const init=source.slice(source.indexOf('async function init(){'),source.indexOf('export async function loadOwnPublicPreview'));
 assert.ok(init.indexOf('const accountRead=readVerifiedViewer();')>=0 && init.indexOf('const accountRead=readVerifiedViewer();')<init.indexOf('if(bookingView){'));
 assert.match(init,/else if\(directory\)await list\(\);\s*else await detail\(\);/);
 assert.ok(init.indexOf('setupDirectory();')>=0 && init.indexOf('setupDirectory();')<init.indexOf('publicClient=await boundedTask(()=>getSathivoPublicClient()'));
 assert.match(source,/\$\('retry'\)\.onclick=\(\)=>\{if\(!directory&&!publicClient\)\{location\.reload\(\);return;\}void init\(\);\}/);
 assert.ok(source.includes("if(!savedView&&!locationsLoaded&&(selected.state"));
 assert.match(directory,/js\/companions-page\.js\?v=\d{8}-[a-z0-9-]+/i);
 assert.match(detail,/js\/companions-page\.js\?v=\d{8}-[a-z0-9-]+/i);
});

