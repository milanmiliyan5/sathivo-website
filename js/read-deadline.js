// Explicitly opt in only for read-only queries/RPCs. Never wrap writes here.
// One attempt; bound both SDK retries and response parsing, and abort when supported.
export const READ_DEADLINE_MS=10000;
export function readWithDeadline(build,ms=READ_DEADLINE_MS){
 const controller=new AbortController();
 let timer;
 const work=Promise.resolve().then(()=>{
  const query=build();
  return typeof query?.abortSignal==='function'?query.abortSignal(controller.signal):query;
 });
 const deadline=new Promise(resolve=>{
  timer=setTimeout(()=>{
   const error=new Error('Connection is taking too long. Please try again.');
   error.name='ReadTimeoutError';
   // Resolve before aborting so callers get a useful timeout rather than an SDK abort error.
   resolve({data:null,error,status:0});
   controller.abort();
  },ms);
 });
 return Promise.race([work,deadline]).finally(()=>clearTimeout(timer));
}
// A transport failure is not evidence that a user signed out. Preserve existing
// login navigation only for missing or explicitly rejected sessions.
export function isAuthTemporarilyUnavailable(result){
 const error=result?.error;
 return !!error&&error.name!=='AuthSessionMissingError'&&error.status!==401;
}
