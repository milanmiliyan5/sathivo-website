// Batch only photos which the existing visibility loader has requested.
// Never store a completed signed URL: moderation and publication can change.
const clients=new WeakMap();
const TTL=60;
const BATCH_LIMIT=20;

function stateFor(client){
 let state=clients.get(client);
 if(!state){state={pending:new Map(),queued:[],scheduled:false};clients.set(client,state);}
 return state;
}

async function flush(client,state){
 state.scheduled=false;
 const jobs=state.queued.splice(0);
 const finish=(job,result)=>{
  if(state.pending.get(job.path)===job)state.pending.delete(job.path);
  job.resolve(result);
 };
 let bucket;
 try{bucket=client.storage.from('listing-photos');}
 catch(error){jobs.forEach(job=>finish(job,{data:null,error}));return;}
 const single=async job=>{
  try{finish(job,await bucket.createSignedUrl(job.path,TTL));}
  catch(error){finish(job,{data:null,error});}
 };
 try{for(let offset=0;offset<jobs.length;offset+=BATCH_LIMIT){
  const batch=jobs.slice(offset,offset+BATCH_LIMIT);
  if(batch.length===1){await single(batch[0]);continue;}
  let response;
  try{response=await bucket.createSignedUrls(batch.map(job=>job.path),TTL);}
  catch(error){response={data:null,error};}
  if(response?.error||!Array.isArray(response?.data)){
   // Preserve compatibility with a failed batch endpoint. Avoid amplifying rate limits.
   const error=response?.error||Error('Invalid photo signing response');
   if(String(error.statusCode??error.status)==='429'){
    batch.forEach(job=>finish(job,{data:null,error}));
   }else await Promise.all(batch.map(single));
   continue;
  }
  // Match by path, not response order. An explicit per-object denial never
  // receives a URL and never falls back to a public storage URL.
  const byPath=new Map(response.data.map(item=>[item?.path,item]));
  for(const job of batch){
   const item=byPath.get(job.path);
   finish(job,item?.signedUrl&&!item.error
    ?{data:{signedUrl:item.signedUrl},error:null}
    :{data:null,error:item?.error||Error('Photo unavailable')});
  }
 }}catch(error){for(const job of jobs)if(state.pending.get(job.path)===job)finish(job,{data:null,error});}
}

export function signListingPhoto(client,path){
 const state=stateFor(client);
 const existing=state.pending.get(path);
 if(existing)return existing.promise;
 let resolve;
 const promise=new Promise(done=>{resolve=done;});
 const job={path,promise,resolve};
 state.pending.set(path,job);state.queued.push(job);
 if(!state.scheduled){state.scheduled=true;queueMicrotask(()=>void flush(client,state));}
 return promise;
}
