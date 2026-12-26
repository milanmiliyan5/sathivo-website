import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {signListingPhoto} from '../js/listing-photo-signing.js';

function mock({batch, single}={}){
 const calls=[];
 const client={storage:{from(bucket){
  assert.equal(bucket,'listing-photos');
  return {
   createSignedUrls(paths,ttl){calls.push({paths,ttl});return batch?batch(paths):Promise.resolve({data:[...paths].reverse().map(path=>({path,signedUrl:'https://example.invalid/'+path,error:null})),error:null});},
   createSignedUrl(path,ttl){calls.push({path,ttl});return single?single(path):Promise.resolve({data:{signedUrl:'https://example.invalid/'+path},error:null});}
  };
 }}};
 return {client,calls};
}
test('six visible uploaded photos require one short-lived signing request instead of six',async()=>{
 const {client,calls}=mock(),paths=Array.from({length:6},(_,i)=>'test-'+i+'/avatar.webp');
 const results=await Promise.all(paths.map(path=>signListingPhoto(client,path)));
 assert.deepEqual(calls,[{paths,ttl:60}]);
 assert.deepEqual(results.map(r=>r.data.signedUrl),paths.map(path=>'https://example.invalid/'+path));
});
test('same path in flight coalesces but later reads and clients do not cache URLs',async()=>{
 const a=mock(),b=mock(),path='test/avatar.webp';
 const first=signListingPhoto(a.client,path),duplicate=signListingPhoto(a.client,path);
 assert.equal(first,duplicate);
 await Promise.all([first,signListingPhoto(b.client,path)]);
 await signListingPhoto(a.client,path);
 assert.deepEqual(a.calls,[{path,ttl:60},{path,ttl:60}]);
 assert.deepEqual(b.calls,[{path,ttl:60}]);
});
test('batch denial and missing or unordered entries never expose a different photo',async()=>{
 const {client,calls}=mock({batch:async()=>({data:[{path:'allowed',signedUrl:'https://example.invalid/allowed'},{path:'denied',signedUrl:null,error:'not authorized'}]})});
 const [a,b,c]=await Promise.all(['denied','allowed','missing'].map(path=>signListingPhoto(client,path)));
 assert.equal(a.data,null);assert.ok(a.error);assert.equal(b.data.signedUrl,'https://example.invalid/allowed');assert.equal(c.data,null);assert.ok(c.error);assert.equal(calls.length,1);
});
test('batch failure falls back to original private signing API and rate limits do not fan out',async()=>{
 const a=mock({batch:async()=>({error:Error('batch offline')})});
 const items=await Promise.all(['a','b'].map(path=>signListingPhoto(a.client,path)));
 assert.ok(items.every(x=>x.data?.signedUrl));assert.equal(a.calls.length,3);
 const b=mock({batch:async()=>({error:{statusCode:'429'}})});
 const denied=await Promise.all(['a','b'].map(path=>signListingPhoto(b.client,path)));
 assert.ok(denied.every(x=>x.error&&!x.data));assert.equal(b.calls.length,1);
});
test('large visibility groups are bounded to 20 paths per signing request',async()=>{
 const {client,calls}=mock();
 const results=await Promise.all(Array.from({length:41},(_,i)=>signListingPhoto(client,'p'+i)));
 assert.equal(results.filter(r=>r.data?.signedUrl).length,41);
 assert.deepEqual(calls.map(x=>x.paths?.length??1),[20,20,1]);
});
test('a thrown SDK setup error settles requests so a later attempt can recover',async()=>{
 const good=mock();let calls=0;
 const client={storage:{from:()=>{if(!calls++)throw Error('offline');return good.client.storage.from('listing-photos');}}};
 assert.ok((await signListingPhoto(client,'a')).error);
 assert.ok((await signListingPhoto(client,'a')).data.signedUrl);
});
test('Explore and rankings retain visibility gating and only profile detail prioritizes its image',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const explore=read('js/companions-page.js'),rankings=read('js/top-companions-page.js');
 assert.match(explore,/loadSignedListingPhoto\(n,img,\(\)=>signListingPhoto\(publicClient,row\.photo_path\)/);
 assert.match(rankings,/loadSignedListingPhoto\(avatar,img,\(\)=>signListingPhoto\(client,row\.photo_path\)/);
 assert.match(explore,/if\(priority\)img\.fetchPriority='high'/);
 assert.match(explore,/frame\.append\(portrait\(row,\{priority:true\}\)\)/);
 assert.match(read('js/signed-listing-photo.js'),/whenVisible\(host,\(\)=>void load\(0\)\)/);
 assert.doesNotMatch(read('js/listing-photo-signing.js'),/localStorage|sessionStorage|getPublicUrl|\.upload\(/);
});
