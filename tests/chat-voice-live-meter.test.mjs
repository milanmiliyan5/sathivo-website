import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {voiceLevel,createLiveVoiceMeter} from '../js/chat-voice-live-meter.js';
import {createVoiceRecorder} from '../js/chat-voice-recorder.js';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('live meter measures real amplitude, not random movement',()=>{
 assert.equal(voiceLevel(new Uint8Array(512).fill(128)),0);
 assert.ok(voiceLevel(new Uint8Array(512).fill(140))>0);
 assert.equal(voiceLevel(new Uint8Array(512).fill(255)),1);
});
test('meter uses the supplied microphone stream and releases resources',()=>{
 let sourceStream,disconnected=0,closed=0,frame,levels=[],canceled=0;
 class FakeContext{
  resume(){return Promise.resolve();}
  close(){closed++;return Promise.resolve();}
  createMediaStreamSource(stream){sourceStream=stream;return {connect(){},disconnect(){disconnected++;}};}
  createAnalyser(){return {fftSize:512,getByteTimeDomainData(v){v.fill(170);},disconnect(){disconnected++;}};}
 }
 const meter=createLiveVoiceMeter({AudioContext:FakeContext,raf:fn=>{frame=fn;return 1;},caf:()=>canceled++,onLevel:l=>levels.push(l)});
 const stream={};meter.prepare();meter.attach(stream);frame(0);
 assert.equal(sourceStream,stream);assert.equal(levels.length,1);assert.ok(levels[0]>0);
 const stale=frame;meter.stop();stale(100);
 assert.equal(levels.length,1);assert.equal(closed,1);assert.equal(disconnected,2);assert.equal(canceled,1);
});
test('recorder shares and clears the same capture stream without duplicate microphone requests',async()=>{
 let requests=0,stops=0,observed=[],preview;
 const stream={getTracks:()=>[{stop:()=>stops++}]};
 class FakeRecorder{
  static isTypeSupported(t){return t==='audio/webm;codecs=opus';}
  constructor(s,o){assert.equal(s,stream);this.mimeType=o.mimeType;this.state='inactive';}
  start(){this.state='recording';}
  stop(){this.state='inactive';this.ondataavailable({data:new Blob(['audio'])});this.onstop();}
 }
 const recorder=createVoiceRecorder({Recorder:FakeRecorder,mediaDevices:{getUserMedia:async()=>{requests++;return stream;}},onStream:s=>observed.push(s),onPreview:p=>preview=p});
 await recorder.start();recorder.stop();
 assert.equal(requests,1);assert.equal(stops,1);assert.deepEqual(observed,[stream,null]);assert.ok(preview);
 recorder.dispose();
});
test('recording row has only adjacent discard and send controls; explicit intent is required',()=>{
 const js=read('js/chat-voice-composer.js'),css=read('chat-voice.css');
 assert.match(js,/panel\.append\(line,cancel,submit,status\)/);
 assert.match(js,/onStream:stream=>meter\.attach\(stream\)/);
 assert.match(js,/sendIntent=true;recorder\.stop\(\)/);
 assert.match(js,/if\(sendIntent\)void deliver\(\)/);
 assert.match(js,/cancel\.onclick=.*recorder\.cancel\(\)/);
 assert.doesNotMatch(js,/button\([^\n]*,'(?:Cancel|Stop|Send)'\)/);
 assert.match(css,/voice-recording-active \.chat-compose-row\{display:none!important\}/);
 assert.match(css,/\.voice-live-bar\{/);
});
