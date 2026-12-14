import {createVoiceRecorder,voiceComposerMode} from './chat-voice-recorder.js?v=20261214-voice-4';
import {createLiveVoiceMeter} from './chat-voice-live-meter.js?v=20261214-voice-4';

// Capture is local until the user explicitly presses the send icon.
export function mountVoiceComposer({form,input,attach,send,hasPhoto,canSend,sendVoice,enabled=false}){
 const noop={sync(){},cancel(){},dispose(){},get active(){return false;}};
 if(!enabled||!form||!input||!attach||!send){if(send)send.hidden=false;return noop;}
 const doc=form.ownerDocument,row=send.closest('.chat-compose-row');
 if(!row){send.hidden=false;return noop;}
 const make=(tag,cls,label)=>{const n=doc.createElement(tag);n.className=cls;if(label)n.textContent=label;return n;};
 const button=(cls,label)=>{const n=make('button',cls);n.type='button';n.setAttribute('aria-label',label);n.title=label;return n;};
 function addIcon(target,paths){
  const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg');
  for(const [key,value] of Object.entries({viewBox:'0 0 24 24',width:'22',height:'22',fill:'none',stroke:'currentColor','stroke-width':'1.9','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(key,value);
  for(const d of paths){const p=doc.createElementNS(svg.namespaceURI,'path');p.setAttribute('d',d);svg.append(p);}
  target.append(svg);
 }
 const mic=button('voice-mic','Record voice message');
 addIcon(mic,['M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3ZM5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8']);
 const panel=make('div','voice-draft');panel.hidden=true;
 const status=make('span','chat-sr-only voice-draft-status');status.setAttribute('role','status');
 const line=make('div','voice-draft-line');
 const dot=make('span','voice-record-dot');dot.setAttribute('aria-hidden','true');
 const countdown=make('time','voice-countdown','1:00');countdown.setAttribute('aria-label','Recording time remaining');
 const waveform=make('div','voice-live-wave');waveform.setAttribute('aria-hidden','true');
 const bars=Array.from({length:26},()=>{const bar=make('span','voice-live-bar');waveform.append(bar);return bar;});
 const levels=Array(bars.length).fill(0);
 const meter=createLiveVoiceMeter({onLevel:level=>{
  levels.shift();levels.push(level);
  bars.forEach((bar,i)=>bar.style.setProperty('--voice-live-height',Math.round(4+24*levels[i])+'px'));
 }});
 const cancel=button('voice-action voice-discard','Discard recording');
 addIcon(cancel,['M3 6h18M8 6V4h8v2M5 6l1 14h12l1-14M10 10v6M14 10v6']);
 const submit=button('voice-submit','Send voice message');
 addIcon(submit,['m22 2-7 20-4-9-9-4 20-7Z','M22 2 11 13']);
 line.append(dot,countdown,waveform);panel.append(line,cancel,submit,status);
 const hint=make('p','field-hint voice-hint');hint.setAttribute('role','status');hint.hidden=true;
 let draft=null,busy=false,disposed=false,sendIntent=false;
 function clearDraft(){draft=null;sendIntent=false;meter.stop();levels.fill(0);bars.forEach(bar=>bar.style.removeProperty('--voice-live-height'));}
 function message(text){hint.textContent=text;hint.hidden=!text;}
 function sync(){
  if(disposed)return;
  const active=recorder.state!=='idle',access=canSend();
  if(!access&&active&&!busy){recorder.cancel();return;}
  const mode=voiceComposerMode(input.value,hasPhoto(),recorder.state);
  mic.hidden=mode!=='mic'||!access||!recorder.supported;
  send.hidden=active||!mic.hidden;
  form.classList.toggle('voice-recording-active',active);
  panel.hidden=!active;input.disabled=active;attach.disabled=active;
  cancel.disabled=busy;
  submit.disabled=busy||!access||!['recording','preview'].includes(recorder.state)||(recorder.state==='preview'&&!draft);
  dot.classList.toggle('is-recording',recorder.state==='recording');
  panel.setAttribute('aria-busy',busy||recorder.state==='stopping'?'true':'false');
 }
 async function deliver(){
  if(disposed||busy||!draft||!canSend())return;
  busy=true;sendIntent=false;message('');status.textContent='Sending voice message…';sync();
  try{await sendVoice(draft);if(!disposed)recorder.cancel();}
  catch{if(!disposed){message('Could not send voice message. Tap send to retry.');status.textContent='Voice message ready';}}
  finally{busy=false;sync();}
 }
 const recorder=createVoiceRecorder({
  onStream:stream=>meter.attach(stream),
  onChange:({state,seconds})=>{
   if(disposed)return;
   if(state==='idle')clearDraft();
   const label=state==='requesting'?'Waiting for microphone…':state==='recording'?'Recording':state==='stopping'?'Preparing voice message…':state==='preview'?'Voice message ready':'';
   if(status.textContent!==label)status.textContent=label;
   if(state==='recording'||state==='requesting')countdown.textContent=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
   if(state==='preview')countdown.textContent='0:00';
   sync();
  },
  onError:message,
  onPreview:value=>{
   if(disposed||!canSend()){recorder.cancel();return;}
   draft=value;sync();
   // Automatic 60-second stop does not send; only an explicit click sets sendIntent.
   if(sendIntent)void deliver();
  }
 });
 if(!recorder.supported){send.hidden=false;return noop;}
 send.after(mic);row.before(panel);form.append(hint);
 mic.onclick=()=>{if(!canSend()||send.disabled||input.value.trim()||hasPhoto())return;message('');meter.prepare();void recorder.start();};
 cancel.onclick=()=>{if(!busy){message('');recorder.cancel();}};
 submit.onclick=async()=>{
  if(busy||!canSend())return;
  if(recorder.state==='recording'){sendIntent=true;recorder.stop();return;}
  if(recorder.state==='preview'&&draft)await deliver();
 };
 const onVisibility=()=>{if(doc.hidden&&!busy&&['requesting','recording','stopping'].includes(recorder.state))recorder.cancel();};
 doc.addEventListener('visibilitychange',onVisibility);input.addEventListener('input',sync);sync();
 return {sync,cancel(){if(!busy)recorder.cancel();},dispose(){disposed=true;recorder.dispose();clearDraft();form.classList.remove('voice-recording-active');doc.removeEventListener('visibilitychange',onVisibility);input.removeEventListener('input',sync);},get active(){return recorder.state!=='idle';}};
}
