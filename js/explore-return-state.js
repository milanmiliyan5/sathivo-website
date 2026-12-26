// Return-navigation preferences are private to the browser. Keep only encrypted
// envelopes in history/sessionStorage; the AES key is a non-extractable CryptoKey
// in IndexedDB, never exported or serialized alongside the envelope.
const DB_NAME='sathivo-explore-return-key-v1';
const MAX_AGE=2*60*60*1000;
let keyPromise;
function openKeyDatabase(){
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open(DB_NAME,1);
  request.onupgradeneeded=()=>request.result.createObjectStore('keys');
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error);
  request.onblocked=()=>reject(new Error('Explore key database unavailable'));
 });
}
async function loadKey(){
 // Generate before the read-write transaction so it cannot auto-close while
 // waiting on Web Crypto. IndexedDB serializes competing tabs' transactions.
 const candidate=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 const db=await openKeyDatabase();
 try{
  return await new Promise((resolve,reject)=>{
   const tx=db.transaction('keys','readwrite'),store=tx.objectStore('keys');
   const read=store.get('navigation');let key;
   read.onsuccess=()=>{
    key=read.result||candidate;
    if(!read.result)store.put(key,'navigation');
   };
   tx.oncomplete=()=>resolve(key);
   tx.onerror=()=>reject(tx.error);
   tx.onabort=()=>reject(tx.error||new Error('Explore key transaction aborted'));
  });
 }finally{db.close();}
}
function exploreKey(){
 if(!keyPromise)keyPromise=loadKey().catch(error=>{keyPromise=null;throw error;});
 return keyPromise;
}
const validToken=token=>typeof token==='string'&&/^[0-9a-f]{16}$/.test(token);
const aad=(token,savedView,created)=>new TextEncoder().encode(JSON.stringify([2,token,savedView,created]));
// Export these two functions for exercising the actual authenticated encryption
// in regression tests with a temporary non-extractable key.
export async function encryptExploreSnapshot(snapshot,key){
 const {token,savedView}=snapshot;
 if(!validToken(token)||typeof savedView!=='boolean')throw new Error('Invalid Explore return context');
 const created=Date.now(),iv=crypto.getRandomValues(new Uint8Array(12));
 const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(token,savedView,created)},key,new TextEncoder().encode(JSON.stringify(snapshot)));
 return {version:2,token,savedView,created,iv:Array.from(iv),ciphertext:Array.from(new Uint8Array(ciphertext))};
}
export async function decryptExploreSnapshot(envelope,key){
 if(!envelope||envelope.version!==2||!validToken(envelope.token)||typeof envelope.savedView!=='boolean'||
    !Number.isFinite(envelope.created)||Date.now()<envelope.created||Date.now()-envelope.created>=MAX_AGE||
    !Array.isArray(envelope.iv)||envelope.iv.length!==12||!Array.isArray(envelope.ciphertext)||
    envelope.ciphertext.length<16||envelope.ciphertext.length>128000)return null;
 try{
  const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:Uint8Array.from(envelope.iv),
   additionalData:aad(envelope.token,envelope.savedView,envelope.created)},key,Uint8Array.from(envelope.ciphertext));
  const result=JSON.parse(new TextDecoder().decode(bytes));
  return result?.token===envelope.token&&result.savedView===envelope.savedView?result:null;
 }catch{return null;}
}
export async function sealExploreState(snapshot){
 try{return await encryptExploreSnapshot(snapshot,await exploreKey());}catch{return null;}
}
export async function openExploreState(envelope){
 try{return await decryptExploreSnapshot(envelope,await exploreKey());}catch{return null;}
}
