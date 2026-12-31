// Only the persistent website client opts in. Never renew inside the SDK's fetch
// handler or auth callback, where the session lock may still be held.
const installed=new WeakSet();
const expired=error=>(error?.status===403||error?.status===401)&&
 error.code==='bad_jwt'&&/expired|expiration/i.test(error.message||'');
const failed=error=>({data:{user:null},error});

export function installSessionRecovery(auth){
 if(installed.has(auth))return;
 installed.add(auth);
 const verify=auth.getUser.bind(auth);
 let pending,blocked,generation=0;
 auth.onAuthStateChange((event,session)=>{
  if(event==='SIGNED_OUT'||(pending&&session?.user?.id!==pending.owner)){
   generation++;
   pending=null;
  }
  if(event==='SIGNED_OUT'||session?.access_token!==blocked?.key)blocked=null;
 });
 async function recover(original,session,epoch){
  const owner=session.user?.id;
  if(!owner)return original;
  const current=await auth.getSession();
  let next=current.data?.session;
  if(epoch!==generation||current.error||!next?.access_token||next.user?.id!==owner)return original;
  // A different tab or the SDK's timer may have refreshed while we waited.
  if(next.access_token===session.access_token){
   const renewed=await auth.refreshSession();
   if(renewed.error)return failed(renewed.error);
   next=renewed.data?.session;
   if(!next?.access_token||next.user?.id!==owner)return original;
  }
  const latest=await auth.getSession();
  if(epoch!==generation||latest.error||latest.data?.session?.access_token!==next.access_token)return original;
  const retry=await verify();
  if(retry.error){
   if(expired(retry.error))block(next.access_token,retry);
   return retry;
  }
  return retry.data?.user?.id===owner?retry:original;
 }
 function block(key,result){
  blocked={key,result,until:Date.now()+30000};
 }
 async function read(session,epoch){
  const result=await verify();
  if(epoch!==generation||!expired(result.error))return result;
  block(session.access_token,result);
  const run=()=>recover(result,session,epoch);
  try{
   const locks=globalThis.navigator?.locks;
   return locks?.request?await locks.request('sathivo.session-recovery.v1',run):await run();
  }catch{return result}
 }
 auth.getUser=async function(jwt){
  if(jwt)return verify(jwt);
  const {data,error}=await auth.getSession();
  if(error)return failed(error);
  const key=data?.session?.access_token;
  if(!key)return verify();
  if(pending?.key===key)return pending.work;
  if(blocked?.key===key&&Date.now()<blocked.until)return blocked.result;
  const epoch=generation;
  const work=read(data.session,epoch)
   .then(result=>epoch===generation?result:failed({name:'AuthSessionMissingError',message:'Session changed'}))
   .finally(()=>{if(pending?.work===work)pending=null});
  pending={key,work,owner:data.session.user?.id};
  return work;
 };
}
