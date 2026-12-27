// One bounded background retry. Ambiguous network errors and permanent rejections are never retried.
export function retryDelay(status, retryAfter, now=Date.now(), jitter=Math.random()){
 if(status!==503&&status!==429)return null;
 let wait=status===429?60000:10000;
 if(retryAfter!=null&&String(retryAfter).trim()!==''){
  const raw=String(retryAfter).trim();
  const ms=/^\d+$/.test(raw)?Number(raw)*1000:Date.parse(raw)-now;
  if(!Number.isFinite(ms))return null;
  wait=Math.max(wait,ms);
 }
 wait+=Math.floor(Math.max(0,Math.min(1,jitter))*1000);
 return wait<=65000?wait:null;
}
export const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export async function retryOnce(job, eligible, sleep=delay){
 await sleep(job.wait);
 try{
  if(!await eligible())return 'skipped';
  return await job.run();
 }catch{return 'unknown';}
}
