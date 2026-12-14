// Decode the browser recording locally and canonicalize to 16 kHz mono PCM.
// Server independently validates every byte; no user-provided duration is trusted.
export const SAMPLE_RATE=16000;
export const MAX_SAMPLES=SAMPLE_RATE*60;
export function encodeVoiceWav(samples){
 if(!samples.length||samples.length>MAX_SAMPLES)throw Error('Invalid voice duration');
 const out=new ArrayBuffer(44+samples.length*2),v=new DataView(out);
 const tag=(offset,s)=>[...s].forEach((c,i)=>v.setUint8(offset+i,c.charCodeAt(0)));
 tag(0,'RIFF');v.setUint32(4,out.byteLength-8,true);tag(8,'WAVE');tag(12,'fmt ');
 v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);
 v.setUint32(24,SAMPLE_RATE,true);v.setUint32(28,SAMPLE_RATE*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);
 tag(36,'data');v.setUint32(40,samples.length*2,true);
 for(let i=0;i<samples.length;i++){const value=Number.isFinite(samples[i])?Math.max(-1,Math.min(1,samples[i])):0;v.setInt16(44+i*2,Math.round(value*(value<0?32768:32767)),true);}
 return new Blob([out],{type:'audio/wav'});
}
export async function canonicalVoiceWav(blob){
 const AudioContext=globalThis.AudioContext||globalThis.webkitAudioContext;
 const OfflineContext=globalThis.OfflineAudioContext||globalThis.webkitOfflineAudioContext;
 if(!AudioContext||!OfflineContext)throw Error('Voice processing is unavailable in this browser');
 if(!blob?.size||blob.size>2*1024*1024)throw Error('Invalid recording');
 const decoder=new AudioContext();
 try{
  const decoded=await decoder.decodeAudioData(await blob.arrayBuffer());
  const length=Math.min(MAX_SAMPLES,Math.floor(decoded.length*SAMPLE_RATE/decoded.sampleRate));
  if(length<1)throw Error('Empty recording');
  const offline=new OfflineContext(1,length,SAMPLE_RATE);
  const source=offline.createBufferSource();source.buffer=decoded;source.connect(offline.destination);source.start();
  const rendered=await offline.startRendering();
  return encodeVoiceWav(rendered.getChannelData(0));
 }finally{await decoder.close().catch(()=>{});}
}
