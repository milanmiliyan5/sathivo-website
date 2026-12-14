// Local-only audio meter. No new microphone request, speaker output or network.
export function voiceLevel(samples){
 if(!samples?.length)return 0;
 let energy=0;
 for(const sample of samples){const value=(sample-128)/128;energy+=value*value;}
 return Math.min(1,Math.max(0,(Math.sqrt(energy/samples.length)-.015)*5));
}
export function createLiveVoiceMeter({onLevel=()=>{},AudioContext=globalThis.AudioContext||globalThis.webkitAudioContext,raf=globalThis.requestAnimationFrame?.bind(globalThis),caf=globalThis.cancelAnimationFrame?.bind(globalThis)}={}){
 let context=null,source=null,analyser=null,frame=null,generation=0;
 function prepare(){
  if(context||!AudioContext||!raf||!caf)return;
  try{context=new AudioContext();void context.resume().catch(()=>{});}catch{context=null;}
 }
 function stop(){
  generation++;
  if(frame!==null)caf?.(frame);frame=null;
  try{source?.disconnect();}catch{}try{analyser?.disconnect();}catch{}
  source=null;analyser=null;
  const old=context;context=null;
  if(old)try{void old.close().catch(()=>{});}catch{}
 }
 function attach(stream){
  if(!stream){stop();return;}
  prepare();if(!context)return;
  try{
   source=context.createMediaStreamSource(stream);analyser=context.createAnalyser();
   analyser.fftSize=512;source.connect(analyser);
   const samples=new Uint8Array(analyser.fftSize),token=++generation;
   let last=-Infinity;
   const tick=(time)=>{
    if(token!==generation||!analyser)return;
    if(time-last>=50){last=time;analyser.getByteTimeDomainData(samples);onLevel(voiceLevel(samples));}
    if(token===generation)frame=raf(tick);
   };
   frame=raf(tick);
  }catch{stop();}
 }
 return {prepare,attach,stop};
}
