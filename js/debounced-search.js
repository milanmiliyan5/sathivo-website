// One trailing search for a burst of edits; explicit actions can cancel it.
// The revision guard also ignores a callback already queued when cancelled.
export function createDebouncedSearch(run,delay=350,{schedule=setTimeout,clear=clearTimeout}={}){
 let timer=null,revision=0;
 function cancel(){
  const pending=timer!==null;
  revision++;
  if(pending){clear(timer);timer=null;}
  return pending;
 }
 return {
  schedule(value){
   cancel();
   const token=revision;
   timer=schedule(()=>{
    if(token!==revision)return;
    timer=null;
    run(value);
   },delay);
  },
  cancel
 };
}
