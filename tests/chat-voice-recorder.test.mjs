import test from 'node:test';
import assert from 'node:assert/strict';
import {createVoiceRecorder, preferredVoiceMime, remainingVoiceSeconds, voiceComposerMode, VOICE_MAX_BYTES} from '../js/chat-voice-recorder.js';
test('empty composer uses mic; text and photos retain send',()=>{
  assert.equal(voiceComposerMode('',false),'mic');
  assert.equal(voiceComposerMode('  ',false),'mic');
  assert.equal(voiceComposerMode('Hello',false),'send');
  assert.equal(voiceComposerMode('',true),'send');
  assert.equal(voiceComposerMode('',false,'recording'),'recording');
});
test('countdown starts at 60 and reaches zero without going negative',()=>{
  assert.equal(remainingVoiceSeconds(100,100),60);
  assert.equal(remainingVoiceSeconds(100,1100),59);
  assert.equal(remainingVoiceSeconds(100,60099),1);
  assert.equal(remainingVoiceSeconds(100,60100),0);
  assert.equal(remainingVoiceSeconds(100,999999),0);
});
test('MIME selection is capability-based',()=>{
  assert.equal(preferredVoiceMime({isTypeSupported:t=>t==='audio/mp4'}),'audio/mp4');
  assert.equal(preferredVoiceMime({isTypeSupported:()=>false}),'');
});
class FakeRecorder {
  static isTypeSupported(t){return t==='audio/webm;codecs=opus';}
  constructor(stream,opts){this.mimeType=opts.mimeType;this.state='inactive';}
  start(){this.state='recording';}
  stop(){this.state='inactive';this.ondataavailable?.({data:new Blob(['audio'])});this.onstop?.();}
}
test('permission requested only by start; stop creates local preview and releases mic',async()=>{
  let requests=0,stops=0,preview,clock=0;
  const voice=createVoiceRecorder({Recorder:FakeRecorder,mediaDevices:{getUserMedia:async()=>{requests++;return {getTracks:()=>[{stop:()=>stops++}]};}},now:()=>clock,onPreview:p=>{preview=p;}});
  assert.equal(requests,0);await voice.start();assert.equal(requests,1);
  clock=24000;voice.stop();
  assert.equal(voice.state,'preview');assert.equal(preview.durationMs,24000);
  assert.equal(preview.mime,'audio/webm');assert.ok(preview.blob.size>0);assert.ok(stops>=1);
  voice.dispose();
});
test('cancel during permission prompt releases late microphone access',async()=>{
  let resolve,stops=0,previews=0;
  const voice=createVoiceRecorder({Recorder:FakeRecorder,mediaDevices:{getUserMedia:()=>new Promise(r=>{resolve=r;})},onPreview:()=>previews++});
  const pending=voice.start();voice.cancel();resolve({getTracks:()=>[{stop:()=>stops++}]});await pending;
  assert.equal(voice.state,'idle');assert.equal(stops,1);assert.equal(previews,0);
});
test('denied permission returns to idle without preview',async()=>{
  let errors=0;
  const voice=createVoiceRecorder({Recorder:FakeRecorder,mediaDevices:{getUserMedia:async()=>{throw Error('denied');}},onError:()=>errors++});
  await voice.start();assert.equal(voice.state,'idle');assert.equal(errors,1);
});
test('oversize audio is discarded',async()=>{
  class HugeRecorder extends FakeRecorder {stop(){this.state='inactive';this.ondataavailable?.({data:new Blob([new Uint8Array(VOICE_MAX_BYTES+1)])});this.onstop?.();}}
  let errors=0,previews=0;
  const voice=createVoiceRecorder({Recorder:HugeRecorder,mediaDevices:{getUserMedia:async()=>({getTracks:()=>[]})},onError:()=>errors++,onPreview:()=>previews++});
  await voice.start();voice.stop();assert.equal(voice.state,'idle');assert.equal(errors,1);assert.equal(previews,0);
});
