// Private booking pilot. No recording, uploads, public signaling, or direct peer IP connections.
export const CALL_SECONDS=300;
export const WARNING_SECONDS=30;
export function remainingSeconds(deadline,now=Date.now()){
 return Math.max(0,Math.min(CALL_SECONDS,Math.ceil((deadline-now)/1000)));
}
export function relayConfiguration(data){
 const iceServers=data?.iceServers;
 if(!Array.isArray(iceServers)||!iceServers.length||iceServers.some(s=>!s.username||!s.credential||!Array.isArray(s.urls)||!s.urls.length||s.urls.some(u=>!/^turns?:[^\s]+$/i.test(u))))throw Error('Private relay is unavailable.');
 return {iceServers,iceTransportPolicy:'relay'};
}
// Use only relayed ICE candidates. A slow/unreachable alternate TURN transport
// must not discard a valid allocation on another advertised transport.
export async function gatherRelayDescription(peer,description,{timeoutMs=18000,settleMs=2000}={}){
 const read=()=>{
  const sdp=peer.localDescription?.sdp;
  const candidates=(sdp||'').split(/\r?\n/).filter(line=>line.startsWith('a=candidate:'));
  if(candidates.some(line=>!/ typ relay(?: |$)/.test(line)))throw Error('Private relay is unavailable.');
  return candidates.length?sdp:null;
 };
 await peer.setLocalDescription(description);
 if(peer.iceGatheringState==='complete'){
  const ready=read();if(!ready)throw Error('Could not reach private relay. Try another network.');return ready;
 }
 return new Promise((resolve,reject)=>{
  let finished=false,deadline=null,settle=null;
  const finish=(error,sdp)=>{
   if(finished)return;finished=true;clearTimeout(deadline);clearTimeout(settle);
   for(const event of ['icecandidate','icegatheringstatechange','signalingstatechange'])peer.removeEventListener(event,check);
   if(error)reject(error);else resolve(sdp);
  };
  const complete=()=>{
   try{const ready=read();if(ready)finish(null,ready);else finish(Error('Could not reach private relay. Try another network.'));}
   catch(error){finish(error);}
  };
  const check=()=>{
   if(finished)return;
   try{
    if(peer.signalingState==='closed'){finish(Error('Call cancelled.'));return;}
    const ready=read();
    if(peer.iceGatheringState==='complete'){complete();return;}
    if(ready&&settle===null)settle=setTimeout(complete,settleMs);
   }catch(error){finish(error);}
  };
  for(const event of ['icecandidate','icegatheringstatechange','signalingstatechange'])peer.addEventListener(event,check);
  deadline=setTimeout(complete,timeoutMs);check();
 });
}
// Keep the button artwork intact while updating the accessible action and toggle state.
export function setMediaButtonState(button,kind,off){
 const label=kind==='audio'?(off?'Unmute microphone':'Mute microphone'):(off?'Turn camera on':'Turn camera off');
 button.setAttribute('aria-pressed',String(off));button.setAttribute('aria-label',label);button.setAttribute('title',label);
}
// Camera intent is shared only over the existing private WebRTC relay. No database writes.
export const CAMERA_STATE_CHANNEL='sathivo-camera-v1';
export function bindCameraStateChannel(channel,{getCameraOff,onCameraOff}){
 let disposed=false;
 const send=()=>{
  if(disposed||channel.readyState!=='open')return;
  try{channel.send(getCameraOff()?'camera:off':'camera:on');}catch{/* A closing control channel must not end the media call. */}
 };
 const receive=event=>{
  if(disposed)return;
  if(event.data==='camera:off')onCameraOff(true);
  else if(event.data==='camera:on')onCameraOff(false);
 };
 channel.addEventListener('open',send);channel.addEventListener('message',receive);
 send();
 return {send,dispose(){
  disposed=true;channel.removeEventListener('open',send);channel.removeEventListener('message',receive);
  try{channel.close();}catch{}
 }};
}
export function mountVideoCall({client,bookingId,canUse,partnerName,report}){
 const $=id=>document.getElementById(id), controls=$('chat-video-controls'),off=$('chat-peer-video-off'),
  callButton=$('chat-video-start'),receive=$('chat-video-receive'),dialog=$('chat-video-dialog'),local=$('chat-video-local'),
  remote=$('chat-video-remote'),selfPreview=$('chat-video-self'),localCameraOff=$('chat-video-local-off'),remoteCameraOff=$('chat-video-remote-off'),notice=$('chat-video-notice'),accept=$('chat-video-accept'),decline=$('chat-video-decline'),
  end=$('chat-video-end'),clock=$('chat-video-clock'),mic=$('chat-video-mic'),cam=$('chat-video-camera'),reportButton=$('chat-video-report');
 const tab=crypto.randomUUID();
 let disposed=false,available=false,state=null,channel=null,subscribed=false,queue=Promise.resolve(),pendingRefresh=false,
  busy=false,epoch=0,pc=null,stream=null,cameraSync=null,ownedId=null,shownId=null,answerSet=false,connectedSent=false,
  localDeadline=0,setupDeadline=0,serverOffset=0,wasConnected=false,lastSync=0,lastCheck=0,checking=false,wasUsable=false,suppressedId=null;
 const display=(text)=>{notice.textContent=text};
 const show=()=>{if(!dialog.open){dialog.showModal();} $('chat-video-person').textContent=partnerName()||'Sathivo member';};
 function stopLocal(){
  epoch++;cameraSync?.dispose();cameraSync=null;
  if(pc){pc.onconnectionstatechange=null;pc.ontrack=null;pc.ondatachannel=null;pc.close();pc=null;}
  stream?.getTracks().forEach(t=>t.stop());stream=null;local.srcObject=null;local.hidden=true;selfPreview.hidden=true;localCameraOff.hidden=true;remoteCameraOff.hidden=true;remote.srcObject=null;
  ownedId=null;shownId=null;answerSet=false;connectedSent=false;localDeadline=0;setupDeadline=0;wasConnected=false;
  setMediaButtonState(mic,'audio',false);setMediaButtonState(cam,'video',false);clock.textContent='';clock.classList.toggle('is-warning',false);
  if(dialog.open)dialog.close();
 }
 function closeCall(message=''){
  stopLocal();
  if(message){const n=$('chat-video-feedback');n.textContent=message;n.hidden=false;setTimeout(()=>{if(n.textContent===message)n.hidden=true;},12000);}
 }
 function render(){
  const visible=canUse()&&available&&!disposed;
  controls.hidden=!visible;off.hidden=!(visible&&state?.peer_receive===false);
  const c=state?.call;
  callButton.disabled=!visible||busy||state?.peer_receive!==true||Boolean(c);
  callButton.title=state?.peer_receive===false?'Video calls off':'Start video call';
  receive.disabled=!visible||busy;
  receive.setAttribute('aria-checked',String(state?.receive===true));receive.querySelector('[data-receive-label]').textContent=state?.receive?'ON':'OFF';
  if(!visible){if(dialog.open||pc)closeCall('Video call unavailable.');return;}
  if(!c){
   suppressedId=null;
   if(ownedId||shownId)closeCall(wasConnected?'Video call ended.':'Call ended or not answered.');
   return;
  }
  if(c.id===suppressedId)return;
  if(c.incoming&&c.status==='ringing'&&state.receive&&!c.owned&&!busy){
   shownId=c.id;show();display('Incoming call');accept.hidden=false;decline.hidden=false;end.hidden=true;
   mic.hidden=true;cam.hidden=true;reportButton.hidden=true;return;
  }
  if(!c.owned){if(shownId&&!busy)closeCall('Call has been answered or ended.');return;}
  ownedId=c.id;shownId=c.id;show();accept.hidden=true;decline.hidden=true;end.hidden=false;
  mic.hidden=!stream;cam.hidden=!stream;reportButton.hidden=false;
  if(c.status==='ringing')display('Calling…');
  else if(c.status==='connecting')display('Connecting…');
  else display(localDeadline&&remainingSeconds(localDeadline)<=WARNING_SECONDS?'Ending soon':'');
  if(c.status==='active'&&c.expires_at){
   const deadline=Date.parse(c.expires_at)-serverOffset;
   localDeadline=localDeadline?Math.min(localDeadline,deadline):deadline;
  }
  if(c.answer&&pc&&!answerSet){
   answerSet=true;const peer=pc;
   void peer.setRemoteDescription({type:'answer',sdp:c.answer}).catch(()=>{if(pc===peer)void finish('failed','Could not connect.');});
  }
 }
 function request(action='state',args={}){
  const run=async()=>{
   if(disposed)return null;
   const started=Date.now();
   const {data,error}=await client.rpc('booking_video_action',{p_booking:bookingId,p_tab:tab,p_action:action,...args});
   if(disposed)return null;
   if(error)throw error;
   state=data;available=data?.available===true;lastSync=Date.now();
   const server=Date.parse(data?.server_time||'');if(Number.isFinite(server))serverOffset=server-(started+lastSync)/2;
   render();return data;
  };
  const promise=queue.then(run,run);queue=promise.catch(()=>{});return promise;
 }
 async function refresh(){
  if(disposed||pendingRefresh)return;
  pendingRefresh=true;
  try{await request();}
  catch{available=false;render();}
  finally{pendingRefresh=false;}
 }
 function subscribe(){
  if(channel)return;
  channel=client.channel('booking-video:'+bookingId)
   .on('postgres_changes',{event:'*',schema:'public',table:'booking_video_updates',filter:'booking_id=eq.'+bookingId},()=>void refresh())
   .subscribe(s=>{subscribed=s==='SUBSCRIBED';if(subscribed)void refresh();});
 }
 async function check(){
  if(disposed||!canUse()){available=false;render();return;}
  if(checking||Date.now()-lastCheck<15000)return;
  checking=true;lastCheck=Date.now();
  try{
   const {data,error}=await client.rpc('booking_video_available',{p_booking:bookingId});
   if(disposed)return;
   if(!error&&data===true){subscribe();await refresh();}else{available=false;render();}
  }catch{available=false;render();}finally{checking=false;}
 }
 async function relay(){
  const {data,error}=await client.functions.invoke('booking-video-relay',{body:{},headers:{'x-booking-id':bookingId}});
  if(error)throw Error('Video call service is not available.');
  return relayConfiguration(data);
 }
 async function prepare(token,incoming){
  if(!navigator.mediaDevices?.getUserMedia||!window.RTCPeerConnection)throw Error('Video calls are not supported in this browser.');
  display('Allow camera and microphone…');
  const media=await navigator.mediaDevices.getUserMedia({audio:true,video:{width:{ideal:480},height:{ideal:360},frameRate:{ideal:20,max:24}}});
  if(token!==epoch||disposed||!canUse()){media.getTracks().forEach(t=>t.stop());throw Error('Call cancelled.');}
  stream=media;local.srcObject=stream;local.hidden=false;selfPreview.hidden=false;localCameraOff.hidden=true;remoteCameraOff.hidden=true;display('Connecting…');
  const config=await relay();if(token!==epoch||disposed||!canUse())throw Error('Call cancelled.');
  const peer=new RTCPeerConnection(config);pc=peer;
  media.getTracks().forEach(track=>peer.addTrack(track,media));
  const attachCameraChannel=channel=>{
   if(pc!==peer||cameraSync||channel.label!==CAMERA_STATE_CHANNEL){channel.close();return;}
   cameraSync=bindCameraStateChannel(channel,{
    getCameraOff:()=>stream?.getVideoTracks().some(track=>!track.enabled)===true,
    onCameraOff:off=>{if(pc===peer)remoteCameraOff.hidden=!off;}
   });
  };
  peer.ondatachannel=event=>{if(incoming)attachCameraChannel(event.channel);else event.channel.close();};
  if(!incoming&&typeof peer.createDataChannel==='function'){
   try{attachCameraChannel(peer.createDataChannel(CAMERA_STATE_CHANNEL,{ordered:true}));}catch{/* Older browsers can continue the media call without camera-status sync. */}
  }
  peer.ontrack=e=>{if(pc===peer){remote.srcObject=e.streams[0]||new MediaStream([e.track]);void remote.play().catch(()=>{});}};
  peer.onconnectionstatechange=()=>{
   if(pc!==peer)return;
   if(peer.connectionState==='connected'&&!connectedSent){
    wasConnected=true;localDeadline=Date.now()+CALL_SECONDS*1000;
    if(ownedId){connectedSent=true;void request('connected',{p_call:ownedId}).catch(()=>finish('failed','Could not verify connection.'));}
   }else if(peer.connectionState==='failed'||peer.connectionState==='closed')void finish('failed','Connection lost.');
  };
  return peer;
 }
 async function start(incoming=false){
  if(busy||!available||!canUse()||(!incoming&&(state?.peer_receive!==true||state?.call)))return;
  const incomingCall=incoming?state?.call:null;if(incoming&&(!incomingCall?.offer||!state?.receive))return;
  busy=true;render();const token=++epoch;
  show();accept.hidden=true;decline.hidden=true;end.hidden=false;
  mic.hidden=true;cam.hidden=true;reportButton.hidden=true;display('Preparing…');setupDeadline=Date.now()+30000;
  try{
   const peer=await prepare(token,incoming);
   if(incoming)await peer.setRemoteDescription({type:'offer',sdp:incomingCall.offer});
   display('Connecting…');
   const sdp=await gatherRelayDescription(peer,incoming?await peer.createAnswer():await peer.createOffer());
   if(token!==epoch||disposed||!canUse())throw Error('Call cancelled.');
   const result=await request(incoming?'answer':'start',incoming?{p_call:incomingCall.id,p_sdp:sdp}:{p_sdp:sdp});
   if(!result?.call?.owned)throw Error('Call is no longer available.');
   if(token!==epoch){void request('end',{p_call:result.call.id}).catch(()=>{});stopLocal();return;}
   if(peer.connectionState==='connected'&&!connectedSent){connectedSent=true;void request('connected',{p_call:result.call.id}).catch(()=>finish('failed','Could not verify connection.'));}
   setupDeadline=0;
   // A push failure must never interrupt an otherwise working video call.
   if(!incoming&&result.call.status==='ringing')void client.functions.invoke('send-booking-push',{body:{event:'video_call',booking_id:bookingId,call_id:result.call.id}}).catch(()=>{});
  }catch(error){
   if(token===epoch){if(incoming&&incomingCall?.id)void request('decline',{p_call:incomingCall.id}).catch(()=>{});
    closeCall(['NotAllowedError','SecurityError'].includes(error?.name)?'Allow camera and microphone in your browser settings.':error?.name==='NotReadableError'?'Camera or microphone is busy. Close other apps and try again.':error?.name==='NotFoundError'?'Camera or microphone not found.':error.message||'Could not start video call.');}
  }finally{busy=false;render();}
 }
 async function finish(action='end',message='Video call ended.'){
  const id=ownedId;if(!id&&!pc&&!dialog.open)return;
  suppressedId=id||shownId;
  closeCall(message);
  if(id)try{await request(action,{p_call:id});}catch{void refresh();}
 }
 callButton.onclick=()=>void start();
 receive.onclick=async()=>{if(busy||!available)return;busy=true;render();try{await request('receive',{p_receive:!state.receive});}catch{void refresh();}finally{busy=false;render();}};
 accept.onclick=()=>void start(true);
 decline.onclick=async()=>{const id=state?.call?.id;if(!id)return;busy=true;render();try{await request('decline',{p_call:id});}catch{void refresh();}finally{busy=false;closeCall();render();}};
 end.onclick=()=>void finish();
 dialog.addEventListener('cancel',e=>{e.preventDefault();if(!decline.hidden)decline.click();else void finish();});
 for(const [button,kind] of [[mic,'audio'],[cam,'video']])button.onclick=()=>{const tracks=kind==='audio'?stream?.getAudioTracks():stream?.getVideoTracks();if(!tracks?.length)return;const next=!tracks[0].enabled;tracks.forEach(t=>t.enabled=next);setMediaButtonState(button,kind,!next);if(kind==='video'){localCameraOff.hidden=next;cameraSync?.send();}};
 reportButton.onclick=()=>{void finish();void report();};
 const onOffline=()=>{available=false;render();};const onOnline=()=>void check();
 window.addEventListener('offline',onOffline);window.addEventListener('online',onOnline);
 document.addEventListener('visibilitychange',onOnline);
 const timer=setInterval(()=>{
  if(disposed)return;
  if(setupDeadline&&Date.now()>=setupDeadline){void finish('failed','Call setup timed out.');return;}
  if(localDeadline){
   const secs=remainingSeconds(localDeadline);clock.textContent=Math.floor(secs/60)+':'+String(secs%60).padStart(2,'0');
   clock.classList.toggle('is-warning',secs<=WARNING_SECONDS);
   if(secs<=WARNING_SECONDS&&secs>0)display('Ending soon');
   if(!secs){void finish('end','5-minute call limit reached.');return;}
  }
  if(state?.call&&Date.parse(state.call.expires_at)-serverOffset<=Date.now()){if(dialog.open&&state.call.status!=='active'){suppressedId=state.call.id;closeCall('Call not connected.');}void refresh();}
  if(available&&Date.now()-lastSync>(state?.call?4000:subscribed?30000:5000))void refresh();
  else if(!available&&channel&&canUse())void check();
 },1000);
 wasUsable=canUse();void check();
 return {sync(){const usable=canUse();if(!usable){available=false;if(ownedId)void finish();else render();}else if(!wasUsable){lastCheck=0;void check();}wasUsable=usable;},dispose(){const id=ownedId;disposed=true;stopLocal();clearInterval(timer);if(channel)void client.removeChannel(channel);window.removeEventListener('offline',onOffline);window.removeEventListener('online',onOnline);document.removeEventListener('visibilitychange',onOnline);if(id)void client.rpc('booking_video_action',{p_booking:bookingId,p_tab:tab,p_action:'end',p_call:id});}};
}
