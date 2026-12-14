import test from 'node:test';
import assert from 'node:assert/strict';
import {validateVoiceWav,VOICE_SAMPLE_RATE,VOICE_WAV_MAX_BYTES} from '../supabase/functions/_shared/voice-wav-validation.mjs';
function wav(samples){
 const bytes=new Uint8Array(44+samples*2),v=new DataView(bytes.buffer);
 const tag=(offset,s)=>[...s].forEach((c,i)=>bytes[offset+i]=c.charCodeAt(0));
 tag(0,'RIFF');tag(8,'WAVE');tag(12,'fmt ');tag(36,'data');
 v.setUint32(4,bytes.length-8,true);v.setUint32(16,16,true);v.setUint16(20,1,true);
 v.setUint16(22,1,true);v.setUint32(24,VOICE_SAMPLE_RATE,true);v.setUint32(28,VOICE_SAMPLE_RATE*2,true);
 v.setUint16(32,2,true);v.setUint16(34,16,true);v.setUint32(40,samples*2,true);return bytes;
}
test('60 seconds maximum is computed from actual PCM bytes',()=>{
 const audio=wav(VOICE_SAMPLE_RATE*60);assert.equal(audio.length,VOICE_WAV_MAX_BYTES);
 assert.equal(validateVoiceWav(audio).durationMs,60000);
 assert.equal(validateVoiceWav(wav(VOICE_SAMPLE_RATE*60+1)),null);
});
test('invalid file headers, forged lengths and stereo rejected',()=>{
 assert.equal(validateVoiceWav(new Uint8Array(100)),null);
 const wrong=wav(16000);new DataView(wrong.buffer).setUint32(40,2,true);assert.equal(validateVoiceWav(wrong),null);
 const stereo=wav(16000);new DataView(stereo.buffer).setUint16(22,2,true);assert.equal(validateVoiceWav(stereo),null);
 assert.equal(validateVoiceWav(wav(0)),null);
});
