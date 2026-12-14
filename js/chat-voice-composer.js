import {createVoiceRecorder, voiceComposerMode} from './chat-voice-recorder.js?v=20261214-voice-1';

// Keep capture separate from text/photo submit, and require an explicit send.
export function mountVoiceComposer({form, input, attach, send, hasPhoto, canSend, sendVoice, enabled=false}) {
  const noop = {sync(){},cancel(){},dispose(){},get active(){return false;}};
  if (!enabled || !form || !input || !attach || !send) return noop;
  const doc=form.ownerDocument;
  const make=(tag,cls,label)=>{const n=doc.createElement(tag);n.className=cls;if(label)n.textContent=label;return n;};
  const button=(cls,label)=>{const n=make('button',cls,label);n.type='button';return n;};
  const mic=button('button button-primary voice-mic','');
  mic.setAttribute('aria-label','Record voice message');mic.title='Record voice message';
  const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg');
  for(const [key,value] of Object.entries({viewBox:'0 0 24 24',width:'22',height:'22',fill:'none',stroke:'currentColor','stroke-width':'1.9','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(key,value);
  const path=doc.createElementNS(svg.namespaceURI,'path');path.setAttribute('d','M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3ZM5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8');svg.append(path);mic.append(svg);
  const panel=make('div','voice-draft');panel.hidden=true;
  const status=make('span','voice-draft-status');status.setAttribute('role','status');
  const countdown=make('time','voice-countdown','1:00');
  const cancel=button('voice-action','Cancel'),stop=button('voice-action','Stop'),submit=button('button button-primary voice-submit','Send');
  const audio=make('audio','voice-preview');audio.controls=true;audio.preload='metadata';audio.hidden=true;audio.setAttribute('aria-label','Preview voice message');
  const controls=make('div','voice-draft-controls');controls.append(cancel,stop,submit);
  const line=make('div','voice-draft-line');line.append(status,countdown);panel.append(line,audio,controls);
  const hint=make('p','field-hint voice-hint');hint.setAttribute('role','status');hint.hidden=true;
  let draft=null,url=null,busy=false,disposed=false;
  function clearPreview(){audio.pause();audio.removeAttribute('src');audio.load();if(url)URL.revokeObjectURL(url);url=null;draft=null;}
  function message(text){hint.textContent=text;hint.hidden=!text;}
  function sync(){
    if(disposed)return;
    const active=recorder.state!=='idle';
    const access=canSend();
    if(!access && active && !busy){recorder.cancel();return;}
    const mode=voiceComposerMode(input.value,hasPhoto(),recorder.state);
    mic.hidden=mode!=='mic'||!access||!recorder.supported;
    send.hidden=active||(!mic.hidden);
    panel.hidden=!active;
    input.disabled=active;attach.disabled=active;
    cancel.disabled=busy;
    stop.hidden=recorder.state!=='recording';
    submit.hidden=recorder.state!=='preview'||!draft;submit.disabled=busy||!access;
    audio.hidden=recorder.state!=='preview'||!draft;
  }
  const recorder=createVoiceRecorder({
    onChange:({state,seconds})=>{
      if(disposed)return;
      if(state==='idle')clearPreview();
      status.textContent=state==='requesting'?'Waiting for microphone…':state==='recording'?'Recording':state==='stopping'?'Preparing voice message…':state==='preview'?'Voice message ready':'';
      countdown.textContent=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
      countdown.hidden=state!=='recording';
      sync();
    },
    onError:message,
    onPreview:value=>{
      if(disposed||!canSend()){recorder.cancel();return;}
      draft=value;url=URL.createObjectURL(value.blob);audio.src=url;sync();
    }
  });
  if(!recorder.supported)return noop;
  send.after(mic);form.prepend(panel);form.append(hint);
  mic.onclick=()=>{if(!canSend()||send.disabled||input.value.trim()||hasPhoto())return;message('');void recorder.start();};
  cancel.onclick=()=>{if(!busy){message('');recorder.cancel();}};
  stop.onclick=()=>recorder.stop();
  submit.onclick=async()=>{
    if(busy||!draft||!canSend())return;
    busy=true;message('');sync();status.textContent='Sending voice message…';
    try{await sendVoice(draft);recorder.cancel();}
    catch{message('Could not send voice message. Please try again.');status.textContent='Voice message ready';}
    finally{busy=false;sync();}
  };
  const onVisibility=()=>{if(doc.hidden&&!busy&&['requesting','recording','stopping'].includes(recorder.state))recorder.cancel();};
  doc.addEventListener('visibilitychange',onVisibility);input.addEventListener('input',sync);
  sync();
  return {sync,cancel(){if(!busy)recorder.cancel();},dispose(){disposed=true;recorder.dispose();clearPreview();doc.removeEventListener('visibilitychange',onVisibility);input.removeEventListener('input',sync);},get active(){return recorder.state!=='idle';}};
}
