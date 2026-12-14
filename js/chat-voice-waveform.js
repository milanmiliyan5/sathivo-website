// The stored voice format is canonical 16 kHz, mono, 16-bit PCM WAV.
export const WAVEFORM_BARS=32;
export function voiceTime(seconds){
 const s=Math.max(0,Math.min(60,Math.floor(Number(seconds)||0)));
 return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
}
export function voiceWaveform(buffer,count=WAVEFORM_BARS){
 if(!(buffer instanceof ArrayBuffer)||buffer.byteLength<46||buffer.byteLength>1920044)return null;
 const v=new DataView(buffer);
 const tag=(offset,value)=>[...value].every((ch,i)=>v.getUint8(offset+i)===ch.charCodeAt(0));
 if(!tag(0,'RIFF')||!tag(8,'WAVE')||!tag(12,'fmt ')||!tag(36,'data')||v.getUint32(4,true)!==buffer.byteLength-8||v.getUint32(16,true)!==16||v.getUint16(20,true)!==1||v.getUint16(22,true)!==1||v.getUint32(24,true)!==16000||v.getUint16(34,true)!==16)return null;
 const bytes=v.getUint32(40,true);
 if(bytes!==buffer.byteLength-44||bytes%2||!bytes)return null;
 const samples=bytes/2,bins=Math.max(1,Math.min(64,Math.floor(count)||WAVEFORM_BARS));
 const peaks=Array.from({length:bins},(_,i)=>{
  const start=Math.floor(i*samples/bins),end=Math.min(samples,Math.max(start+1,Math.floor((i+1)*samples/bins)));
  let peak=0;for(let j=start;j<end;j++)peak=Math.max(peak,Math.abs(v.getInt16(44+j*2,true))/32768);
  return peak;
 });
 const scale=Math.max(.08,...peaks);
 return peaks.map(peak=>Math.round(4+19*Math.sqrt(peak/scale)));
}
