// Canonical PCM WAV validation for a future authenticated upload endpoint.
// Validate actual audio bytes, never a duration or MIME supplied by the browser.
export const VOICE_SAMPLE_RATE=16000;
export const VOICE_MAX_SECONDS=60;
export const VOICE_WAV_MAX_BYTES=44+VOICE_SAMPLE_RATE*2*VOICE_MAX_SECONDS;
export function validateVoiceWav(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.byteLength<46||bytes.byteLength>VOICE_WAV_MAX_BYTES)return null;
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const tag=(offset,value)=>[...value].every((ch,i)=>bytes[offset+i]===ch.charCodeAt(0));
  if(!tag(0,'RIFF')||!tag(8,'WAVE')||!tag(12,'fmt ')||!tag(36,'data'))return null;
  if(v.getUint32(4,true)!==bytes.byteLength-8||v.getUint32(16,true)!==16||v.getUint16(20,true)!==1)return null;
  if(v.getUint16(22,true)!==1||v.getUint32(24,true)!==VOICE_SAMPLE_RATE||v.getUint32(28,true)!==VOICE_SAMPLE_RATE*2||v.getUint16(32,true)!==2||v.getUint16(34,true)!==16)return null;
  const length=v.getUint32(40,true);
  if(length!==bytes.byteLength-44||length%2||!length)return null;
  const samples=length/2;
  if(samples>VOICE_SAMPLE_RATE*VOICE_MAX_SECONDS)return null;
  return {durationMs:Math.ceil(samples*1000/VOICE_SAMPLE_RATE),mime:'audio/wav',samples};
}
