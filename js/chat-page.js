import {readWithDeadline,isAuthTemporarilyUnavailable} from './read-deadline.js?v=20261226-1';
import {mountVideoCall} from './chat-video-call.js?v=20261219-video-notify-1';
import {voiceTime,voiceWaveform,WAVEFORM_BARS} from './chat-voice-waveform.js?v=20261214-voice-2';
import {canonicalVoiceWav} from './chat-voice-wav.js?v=20261214-voice-1';
import {mountVoiceComposer} from './chat-voice-composer.js?v=20261215-voice-5';
import {showChatAvatars} from './chat-avatars.js?v=20261123-avatar-square-1';
import {withCurrentBookingNames} from './booking-name-sync.js?v=20261030-1-read-1';
import {getSathivoClient} from './supabase-client.js?v=20261228-session-1';
import {sendMessagePush,sendBookingPush} from './push-events.js?v=20261004-2';
import {confirmCompletion,completionState,completionLabel,submitCompletion} from './booking-recovery.js?v=20261124-companion-completion-1';
import {compressImageFile} from './image-compress.js?v=20261126-safari-photo-1';
import {openSafetyReport,confirmSafetyBlock} from './safety-actions.js?v=20261212-photo-report-1';

import {checkPaymentSafety,paymentSafetyEligible} from './payment-safety-popup.js?v=20261211-payment-safety-2';

const $=id=>document.getElementById(id);
let client,user,booking,otherId,messageChannel,bookingChannel,presenceChannel;
let blockedByMe=false,blockedByOther=false,blockBusy=false,blockReady=false;
let mediaViewer=null,viewerImage=null,viewerBlobUrl=null,viewerIsOnce=false,viewerMessageId=null,viewerReportButton=null,viewerClosing=false,viewerOpening=false;
let selectedPhotoFile=null,selectedPhotoPreviewUrl=null,photoSending=false;
// Release gate: do not enable until private upload, moderation and deletion are deployed and verified.
let VOICE_NOTES_ENABLED=false;
let voiceComposer=null,composerReady=false,videoCall=null;
function canSendVoice(){return !chatDisposed&&blockReady&&booking?.status==='accepted'&&!blockedByMe&&!blockedByOther;}
let mySafetyId='STV-PRIVATE',sessionUnreadBoundary=null,otherOnline=false,lastOtherActive=null;
let typingTimer=null,typingSent=false,markTimer=null;
let presenceReady=false,lastTypingSent=0,chatDisposed=false,messageReady=false,bookingReady=false;
let messageLoad=null,messageDirty=false,messageRefreshTimer=null,chatRecoveryTimer=null,lastRows=[],lastContentSignature=null,receiptInFlight=false;
let bookingLoad=null,bookingDirty=false,messageReadFailed=false;
const messageBlobUrls=new Set();
const heartSeenMessageIds=new Set();
let heartHistoryReady=false;
let desktopInboxLoaded=false,desktopInboxLoading=false;
let selectedDeleteMessage=null,deleteRequestRunning=false;
let completionBusy=false,completionReady=false;

const el=(t,x,c)=>{const n=document.createElement(t);if(x!==undefined)n.textContent=x;if(c)n.className=c;return n};
const fmt=d=>new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short'}).format(new Date(d));
const timeOnly=d=>new Intl.DateTimeFormat('en-IN',{hour:'numeric',minute:'2-digit'}).format(new Date(d));
const dateKey=d=>new Date(d).toLocaleDateString('en-CA');
function dayLabel(d){
 const x=new Date(d),now=new Date(),today=now.toLocaleDateString('en-CA');
 const y=new Date(now);y.setDate(now.getDate()-1);
 const key=x.toLocaleDateString('en-CA');
 if(key===today)return 'Today';
 if(key===y.toLocaleDateString('en-CA'))return 'Yesterday';
 return new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',year:'numeric'}).format(x);
}

async function loadDesktopInbox(){
 const list=$('chat-inbox-list');
 if(!list||!client||!user||!booking||desktopInboxLoaded||desktopInboxLoading||!window.matchMedia('(min-width: 961px)').matches)return;
 desktopInboxLoading=true;
 try{
  const {data,error}=await readWithDeadline(()=>client.rpc('get_chat_list'));
  if(error)throw error;
  const rows=await withCurrentBookingNames(client,data||[]);
  const avatarContacts=[];
  const cards=rows.filter(r=>r.booking_id).map(r=>{
   const a=el('a',undefined,'chat-inbox-item');
   a.href='chat.html?booking='+encodeURIComponent(r.booking_id);
   const current=r.booking_id===booking.id;
   if(current){a.classList.add('is-current');a.setAttribute('aria-current','page')}
   const avatar=el('span',String(r.other_display_name||'S').trim().charAt(0).toUpperCase()||'S','chat-inbox-avatar');
   if(r.other_user_id)avatarContacts.push({userId:r.other_user_id,element:avatar});
   const copy=el('div',undefined,'chat-inbox-copy'),top=el('div',undefined,'chat-inbox-top');
   top.append(el('strong',r.other_display_name||'Sathivo member'));
   if(r.last_message_at){
    const time=el('time',timeOnly(r.last_message_at));
    time.dateTime=r.last_message_at;
    top.append(time);
   }
   const preview=el('p',r.last_message|| (r.last_message_type==='image'?'Photo':'No messages yet'),'chat-inbox-preview');
   const bottom=el('div',undefined,'chat-inbox-lower');
   bottom.append(el('span',[r.category,r.booking_status].filter(Boolean).join(' · '),'chat-inbox-category'));
   const unread=Number(r.unread_count||0);
   if(unread>0&&!current)bottom.append(el('span',unread>99?'99+':String(unread),'chat-inbox-unread'));
   copy.append(top,preview,bottom);
   a.append(avatar,copy);
   return a;
  });
  list.replaceChildren(...(cards.length?cards:[el('p','No other booking chats yet.','chat-inbox-placeholder')]));
  desktopInboxLoaded=true;
  if(avatarContacts.length)void showChatAvatars(client,avatarContacts);
 }catch{
  list.replaceChildren(el('p','Could not load conversation list. Use See all to open chats.','chat-inbox-placeholder'));
 }finally{desktopInboxLoading=false}
}

function nearBottom(){const m=$('messages');return !m||m.scrollHeight-m.scrollTop-m.clientHeight<=120}
function scrollLatest(smooth=false){const m=$('messages');if(m)m.scrollTo({top:m.scrollHeight,behavior:smooth?'smooth':'auto'});}
function updateJump(){const b=$('jump-latest'),m=$('messages');if(b)b.hidden=!m||m.scrollHeight<=m.clientHeight+24||nearBottom();}
function fitComposer(){
 const box=$('message');if(!box)return;
 const floor=window.matchMedia('(max-width: 640px)').matches?44:46;
 box.style.height=floor+'px';
 box.style.height=Math.max(floor,Math.min(126,box.scrollHeight))+'px';
 voiceComposer?.sync();
}
// Play a brief, quiet celebration only for a newly sent standalone heart emoji.
// Existing messages, captions and mixed-text messages never re-trigger the effect.
const isStandaloneHeart=r=>r?.message_type==='text'&&['❤️','❤'].includes(String(r.body||'').trim());
function floatHeartMessage(r){
 if(document.hidden||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 const shell=$('main'),messages=$('messages');if(!shell||!messages)return;
 let layer=shell.querySelector('.chat-heart-overlay');
 if(!layer){layer=el('div',undefined,'chat-heart-overlay');layer.setAttribute('aria-hidden','true');shell.append(layer)}
 const bubble=[...messages.querySelectorAll('.message')].find(n=>n.dataset.messageId===r.id);
 const mine=r.sender_id===user.id;
 const area=messages.getBoundingClientRect(),host=shell.getBoundingClientRect();
 const b=bubble?.getBoundingClientRect();
 const visible=!!b&&b.bottom>area.top&&b.top<area.bottom;
 const x=visible?(mine?b.right-25:b.left+25):(mine?area.right-55:area.left+55);
 const y=visible?Math.min(b.top+22,area.bottom-32):area.bottom-48;
 const px=Math.max(35,Math.min(shell.clientWidth-35,x-host.left));
 const py=Math.max(90,Math.min(shell.clientHeight-35,y-host.top));
 const drifts=[-49,-25,0,26,50],rises=[-123,-151,-114,-143,-122];
 const colors=['#d45b90','#ae4379','#ee86b0','#ce5188','#b65f95'];
 for(let i=0;i<5;i++){
  const heart=el('span','♥','chat-heart-spark');
  heart.style.setProperty('--heart-x',px+'px');
  heart.style.setProperty('--heart-y',py+'px');
  heart.style.setProperty('--heart-drift',drifts[i]+'px');
  heart.style.setProperty('--heart-rise',rises[i]+'px');
  heart.style.setProperty('--heart-color',colors[i]);
  heart.style.setProperty('--heart-size',(16+i%3*3)+'px');
  heart.style.setProperty('--heart-delay',i*80+'ms');
  heart.style.setProperty('--heart-tilt',(i%2?12:-12)+'deg');
  heart.addEventListener('animationend',()=>{heart.remove();if(!layer.childElementCount)layer.remove()},{once:true});
  layer.append(heart);
 }
}

function syncChatKeyboard(){
 if(!document.body.classList.contains('chat-input-focused'))return;
 // Keep the composer inside the VISUAL viewport, not behind Android's keyboard.
 const viewport=window.visualViewport;
 const height=viewport?.height??window.innerHeight;
 const top=viewport?.offsetTop??0;
 if(!Number.isFinite(height)||height<150)return;
 document.documentElement.style.setProperty('--chat-visible-vh',Math.round(height)+'px');
 document.documentElement.style.setProperty('--chat-visible-top',Math.max(0,Math.round(top))+'px');
}
function resetChatKeyboard(){
 document.body.classList.remove('chat-input-focused');
 document.documentElement.style.removeProperty('--chat-visible-vh');
 document.documentElement.style.removeProperty('--chat-visible-top');
}

function applySafetyWatermark(){
 const main=$('main');if(!main||main.querySelector('.chat-watermark-layer'))return;
 const layer=el('div',undefined,'chat-watermark-layer');
 for(let i=0;i<12;i++)layer.append(el('span','Sathivo · '+mySafetyId));
 main.prepend(layer);
}
function ensureViewer(){
 if(mediaViewer)return mediaViewer;
 mediaViewer=el('div',undefined,'secure-media-viewer');mediaViewer.hidden=true;
 mediaViewer.setAttribute('role','dialog');mediaViewer.setAttribute('aria-modal','true');mediaViewer.setAttribute('aria-label','Private photo viewer');
 const top=el('div',undefined,'secure-media-top'),badge=el('span','🔒 Private photo · '+mySafetyId,'secure-media-badge'),close=el('button','Close ✕','secure-media-close');
 close.type='button';close.onclick=()=>closeViewer();
 viewerReportButton=el('button','Report Photo','secure-media-close');viewerReportButton.type='button';viewerReportButton.hidden=true;
 viewerReportButton.onclick=async()=>{if(!viewerIsOnce||!viewerMessageId||viewerReportButton.disabled)return;viewerReportButton.disabled=true;try{const sent=await openSafetyReport({client,reporterId:user.id,reportedUserId:otherId,bookingId:booking.id,messageId:viewerMessageId,messageType:'image'});if(sent){closeViewer();$('status').textContent='Report submitted privately to Sathivo for review.';}}finally{viewerReportButton.disabled=false}};
 top.append(badge,viewerReportButton,close);
 const stage=el('div',undefined,'secure-media-stage');viewerImage=document.createElement('img');viewerImage.className='secure-media-image';viewerImage.alt='Private shared photo';viewerImage.draggable=false;
 const marks=el('div',undefined,'secure-watermark');for(let i=0;i<12;i++)marks.append(el('span','Sathivo · '+mySafetyId));
 stage.append(viewerImage,marks);
 const note=el('p','Private media · '+mySafetyId,'secure-media-note');
 mediaViewer.append(top,stage,note);document.body.append(mediaViewer);
 mediaViewer.addEventListener('click',e=>{if(e.target===mediaViewer)closeViewer()});return mediaViewer;
}
function closeViewer(){
 if(!mediaViewer||mediaViewer.hidden||viewerClosing)return;
 viewerClosing=true;
 mediaViewer.classList.add('closing');
 setTimeout(()=>{mediaViewer.hidden=true;mediaViewer.classList.remove('closing');viewerClosing=false},120);
 if(viewerImage)viewerImage.removeAttribute('src');
 if(viewerBlobUrl){URL.revokeObjectURL(viewerBlobUrl);viewerBlobUrl=null}
 const wasOnce=viewerIsOnce,id=viewerMessageId;viewerIsOnce=false;viewerMessageId=null;if(viewerReportButton)viewerReportButton.hidden=true;
 document.body.classList.remove('media-open');
 if(wasOnce&&id){void client.functions.invoke('view-once-retention',{body:{action:'close',message_id:id}}).catch(()=>{});void loadMessages(false);}
}
async function showNormalPhoto(url){if(viewerClosing||viewerOpening||viewerIsOnce)return;const v=ensureViewer();viewerIsOnce=false;viewerMessageId=null;viewerReportButton.hidden=true;viewerImage.src=url;v.hidden=false;document.body.classList.add('media-open')}
async function openViewOnce(r){
 if(viewerOpening||viewerClosing||viewerIsOnce)return;
 if(r.viewed_at){$('status').textContent='This view-once photo has already been opened.';return}
 $('status').textContent='Opening view-once photo…';viewerOpening=true;
 try{
  const {data,error}=await client.functions.invoke('open-view-once-photo',{body:{message_id:r.id}});
  if(error||!data?.signed_url)throw error||new Error('Photo unavailable');
  const response=await fetch(data.signed_url,{cache:'no-store',credentials:'omit'});if(!response.ok)throw Error('Could not load private photo');
  const blob=await response.blob();viewerBlobUrl=URL.createObjectURL(blob);
  const v=ensureViewer();viewerIsOnce=true;viewerMessageId=r.id;viewerReportButton.hidden=false;viewerImage.src=viewerBlobUrl;v.hidden=false;document.body.classList.add('media-open');$('status').textContent='';
 }catch{$('status').textContent='This view-once photo is already opened or unavailable.';void loadMessages(false)}finally{viewerOpening=false}
}
async function normalImageFrame(r){
 const frame=el('button',undefined,'chat-photo-frame chat-photo-button');frame.type='button';frame.setAttribute('aria-label','Open photo full screen');
 try{
  const {data,error}=await readWithDeadline(()=>client.storage.from('booking-chat-photos').download(r.photo_path));if(error||!data)throw error||Error('Photo unavailable');
  const url=URL.createObjectURL(data);messageBlobUrls.add(url);
  const img=document.createElement('img');img.className='chat-photo';img.alt='Shared booking photo';img.loading='lazy';img.draggable=false;img.src=url;
  frame.append(img);frame.onclick=()=>void showNormalPhoto(url);
 }catch{frame.append(el('span','Photo unavailable.','chat-photo-loading'));frame.disabled=true}
 return frame;
}

function openMessageDeleteOptions(r){
 const dialog=$('message-delete-dialog');
 if(!dialog||!user||!r?.id||deleteRequestRunning)return;
 selectedDeleteMessage={id:r.id,isMine:r.sender_id===user.id,isRedacted:Boolean(r.deleted_for_everyone_at),messageType:r.message_type,canReport:r.sender_id===otherId&&r.sender_id!==user.id&&(['text','image','voice'].includes(r.message_type))&&!r.deleted_for_everyone_at};
 $('message-report-selected').hidden=!selectedDeleteMessage.canReport;
 $('message-report-selected').querySelector('strong').textContent=r.message_type==='image'?'Report Photo':r.message_type==='voice'?'Report Voice Message':'Report Message';
 $('message-delete-title').textContent=selectedDeleteMessage.canReport?'Message options':'Delete message?';
 $('message-delete-everyone').hidden=!selectedDeleteMessage.isMine||selectedDeleteMessage.isRedacted;
 $('message-delete-description').textContent=selectedDeleteMessage.isMine&&!selectedDeleteMessage.isRedacted
  ?'Delete for me hides this message only from you. Delete for everyone removes your message from both chats. Reported media may be retained for safety review. Someone may already have seen or saved it.'
  :'Delete for me hides this message only from your chat. The other person may still see it.';
 dialog.showModal();
}
async function reportSelectedMessage(){
 const selected=selectedDeleteMessage;
 if(!selected?.canReport||deleteRequestRunning||!booking||!user)return;
 $('message-delete-dialog').close();selectedDeleteMessage=null;
 const sent=await openSafetyReport({client,reporterId:user.id,reportedUserId:otherId,bookingId:booking.id,messageId:selected.id,messageType:selected.messageType});
 if(sent)$('status').textContent='Message reported privately to Sathivo for review.';
}
async function deleteSelectedMessage(scope){
 const selected=selectedDeleteMessage,dialog=$('message-delete-dialog');
 if(!selected||deleteRequestRunning||!user||!booking||!['me','everyone'].includes(scope))return;
 if(scope==='everyone'){
  if(!selected.isMine||selected.isRedacted)return;
  if(!window.confirm('Delete this message for everyone? The message will be removed from this chat for both people. This cannot be undone.'))return;
 }
 deleteRequestRunning=true;
 const buttons=['message-delete-me','message-delete-everyone','message-delete-cancel','message-report-selected'].map($);
 for(const button of buttons)if(button)button.disabled=true;
 try{
  const {data,error}=await client.functions.invoke('delete-chat-message',{
   body:{message_id:selected.id,scope},
  });
  if(error||!data?.ok)throw error||new Error(data?.error||'Delete failed');
  dialog.close();selectedDeleteMessage=null;
  if(mediaViewer&&!mediaViewer.hidden)closeViewer();
  await loadMessages(false);
  // Only reload the sidebar following this explicit user action, never poll.
  desktopInboxLoaded=false;
  if(window.matchMedia('(min-width: 961px)').matches)void loadDesktopInbox();
  $('status').textContent=scope==='me'?'Message deleted for you.':'Message deleted for everyone.';
 }catch(error){
  console.warn('Could not delete chat message:',error?.message||'Unexpected error');
  $('status').textContent='Could not delete this message. Please try again.';
 }finally{
  deleteRequestRunning=false;
  for(const button of buttons)if(button)button.disabled=false;
 }
}

function deliveryLabel(r){if(r.seen_at)return 'Seen';if(r.delivered_at)return 'Delivered';return 'Sent'}
// Playback is lazy and uses authenticated storage, never a public audio URL.
const voicePlayerDisposers=new Set();
let activeVoiceAudio=null;
function disposeVoicePlayers(){
 for(const dispose of voicePlayerDisposers)dispose();
 voicePlayerDisposers.clear();activeVoiceAudio=null;
}
function voiceMessageFrame(r){
 const frame=el('div',undefined,'voice-message-frame');
 const play=el('button',undefined,'voice-play');play.type='button';
 play.setAttribute('aria-label','Play voice message');play.title='Play voice message';
 const icon=el('span',undefined,'voice-play-icon');icon.setAttribute('aria-hidden','true');play.append(icon);
 const audio=el('audio',undefined,'voice-playback');audio.preload='none';audio.hidden=true;
 const duration=Math.max(0,Math.min(60,Math.ceil(Number(r.voice_duration_ms||0)/1000)));
 const label=el('span',voiceTime(duration),'voice-message-duration');
 const track=el('div',undefined,'voice-wave-track');
 const wave=el('div',undefined,'voice-waveform');wave.setAttribute('aria-hidden','true');
 const bars=Array.from({length:WAVEFORM_BARS},()=>{const bar=el('span',undefined,'voice-wave-bar');wave.append(bar);return bar;});
 const seek=el('input',undefined,'voice-seek');seek.type='range';seek.min='0';seek.max='1000';seek.step='1';seek.value='0';seek.disabled=true;seek.setAttribute('aria-label','Seek voice message');
 track.append(wave,seek);
 const status=el('span',undefined,'voice-play-status');status.setAttribute('role','status');status.hidden=true;
 let pending=false,disposed=false,loaded=false,url=null,started=false;
 const live=()=>!disposed&&!chatDisposed&&frame.isConnected;
 const showStatus=(text)=>{status.textContent=text;status.hidden=!text;};
 function refresh(){
  const total=Number.isFinite(audio.duration)&&audio.duration>0?audio.duration:duration;
  const progress=total?Math.max(0,Math.min(1,audio.currentTime/total)):0;
  seek.value=String(Math.round(progress*1000));
  seek.setAttribute('aria-valuetext',voiceTime(audio.currentTime)+' of '+voiceTime(total));
  bars.forEach((bar,i)=>bar.classList.toggle('played',(i+.5)/bars.length<=progress));
  label.textContent=started?voiceTime(audio.currentTime):voiceTime(duration);
 }
 function setPlaying(on){
  play.classList.toggle('is-playing',on);
  const name=on?'Pause voice message':'Play voice message';play.setAttribute('aria-label',name);play.title=name;
 }
 async function beginPlayback(){
  if(!live())return;
  if(activeVoiceAudio&&activeVoiceAudio!==audio)activeVoiceAudio.pause();
  activeVoiceAudio=audio;
  try{await audio.play();}catch{if(live())showStatus('Tap play to listen.');}
 }
 audio.addEventListener('play',()=>{started=true;setPlaying(true);showStatus('');refresh();});
 audio.addEventListener('pause',()=>{setPlaying(false);refresh();});
 audio.addEventListener('timeupdate',refresh);
 audio.addEventListener('loadedmetadata',()=>{seek.disabled=false;refresh();});
 audio.addEventListener('ended',()=>{audio.currentTime=0;started=false;setPlaying(false);refresh();if(activeVoiceAudio===audio)activeVoiceAudio=null;});
 audio.addEventListener('error',()=>{if(!live())return;setPlaying(false);seek.disabled=true;loaded=false;showStatus('Audio unavailable. Tap to retry.');});
 seek.addEventListener('input',()=>{if(!loaded||!Number.isFinite(audio.duration))return;audio.currentTime=Number(seek.value)/1000*audio.duration;started=true;refresh();});
 play.onclick=async()=>{
  if(pending||!live())return;
  if(loaded){if(!audio.paused){audio.pause();return;}await beginPlayback();return;}
  pending=true;play.disabled=true;play.classList.add('is-loading');play.setAttribute('aria-busy','true');showStatus('');
  try{
   const {data,error}=await readWithDeadline(()=>client.storage.from('booking-chat-voice').download(r.voice_path),15000);
   if(error||!data)throw Error('Audio unavailable');
   if(!live())return;
   if(url){URL.revokeObjectURL(url);messageBlobUrls.delete(url);}
   url=URL.createObjectURL(data);messageBlobUrls.add(url);
   audio.src=url;loaded=true;
   // Lazy extraction: no additional network request or stored waveform metadata.
   void data.arrayBuffer().then(buffer=>{
    if(!live())return;
    const heights=voiceWaveform(buffer);
    if(heights)bars.forEach((bar,i)=>bar.style.setProperty('--voice-bar-height',heights[i]+'px'));
   }).catch(()=>{});
   await beginPlayback();
  }catch{if(live())showStatus('Audio unavailable. Tap to retry.');}
  finally{pending=false;play.disabled=false;play.classList.remove('is-loading');play.removeAttribute('aria-busy');}
 };
 voicePlayerDisposers.add(()=>{
  disposed=true;audio.pause();audio.removeAttribute('src');audio.load();
  if(url){URL.revokeObjectURL(url);messageBlobUrls.delete(url);url=null;}
 });
 frame.append(play,track,label,audio,status);return frame;
}
async function messageNode(r){
 const mine=r.sender_id===user.id,n=el('article',undefined,'message'+(mine?' mine':''));
 if(r.deleted_for_everyone_at)n.classList.add('message-deleted');
 n.dataset.messageId=r.id;
 if(r.message_type==='voice'&&r.voice_path&&!r.deleted_for_everyone_at){
  n.classList.add('voice-message');n.append(voiceMessageFrame(r));
 }else if(r.message_type==='image'&&r.photo_path){
  if(r.view_once){
   n.classList.add('view-once-message');
   const card=el('div',undefined,'view-once-card');card.append(el('span','①','view-once-icon'));
   const copy=el('div');copy.append(el('strong','View once photo'));
   if(mine){
    if(r.viewed_at){copy.append(el('small','Opened · cannot be viewed again'));card.append(copy,el('span','Opened','view-once-state'))}
    else{copy.append(el('small','Sent · recipient can open once'));card.append(copy,el('span','Sent','view-once-state'))}
   }else if(r.viewed_at){copy.append(el('small','Opened · cannot be viewed again'));card.append(copy,el('span','Opened','view-once-state'))}
   else{copy.append(el('small','Opens once in full screen'));const b=el('button','View photo once','view-once-action');b.type='button';b.onclick=()=>void openViewOnce(r);card.append(copy,b)}
   n.append(card);
  }else n.append(await normalImageFrame(r));
  if(r.body)n.append(el('p',r.body,'message-caption'));
 }else n.append(el('p',r.body,'message-text'));
 const meta=el('div',undefined,'message-meta');meta.append(el('time',timeOnly(r.created_at)));
 if(mine){
   const state=deliveryLabel(r),tick=el('span',state==='Sent'?'✓':'✓✓','delivery-state'+(r.seen_at?' seen':''));
   tick.title=state;tick.setAttribute('aria-label',state);meta.append(tick);
  }
 n.append(meta);
 const options=el('button','⋮','message-options-trigger');options.type='button';
 options.setAttribute('aria-label',mine?'Options for your message':'Message options');
 options.title='Message options';options.onclick=()=>openMessageDeleteOptions(r);
 // Touch users can tap or long press the bubble to reveal the existing
 // accessible options button. Moving/scrolling cancels the long press.
 let pressTimer=null,holdX=0,holdY=0;
 const cancelHold=()=>{if(pressTimer!==null){clearTimeout(pressTimer);pressTimer=null}};
 n.addEventListener('pointerdown',event=>{
  if(event.pointerType!=='touch'||event.target.closest('button,a,input'))return;
  holdX=event.clientX;holdY=event.clientY;cancelHold();
  pressTimer=setTimeout(()=>{n.classList.add('show-message-options');pressTimer=null},480);
 },{passive:true});
 n.addEventListener('pointermove',event=>{
  if(Math.abs(event.clientX-holdX)>14||Math.abs(event.clientY-holdY)>14)cancelHold();
 },{passive:true});
 for(const evt of ['pointerup','pointercancel','pointerleave'])n.addEventListener(evt,cancelHold,{passive:true});
 n.addEventListener('click',event=>{
  if(!window.matchMedia('(hover:none)').matches||event.target.closest('button,a,input'))return;
  n.classList.add('show-message-options');
 });
 n.append(options);return n;
}
async function renderMessages(rows,initial=false){
 const wasNear=nearBottom()||initial||!$('messages').dataset.ready;
 disposeVoicePlayers();
 for(const url of messageBlobUrls)URL.revokeObjectURL(url);messageBlobUrls.clear();
 const nodes=[];let lastDay='';
 if(!rows.length){
  const empty=el('div',undefined,'chat-empty sathivo-empty');
  empty.dataset.emptyKind='chat';
  const active=booking?.status==='accepted';
  empty.append(el('h2',active?'Say hello':'No messages yet'),el('p',active?'Send a friendly message to get started.':booking?.status==='completed'?'This booking is completed.':'Chat is available after acceptance.'));
  nodes.push(empty);
 }
 for(const r of rows){
  const key=dateKey(r.created_at);
  if(key!==lastDay){nodes.push(el('div',dayLabel(r.created_at),'date-separator'));lastDay=key}
  if(sessionUnreadBoundary&&r.id===sessionUnreadBoundary)nodes.push(el('div','New messages','unread-divider'));
  nodes.push(await messageNode(r));
 }
 if(chatDisposed){for(const url of messageBlobUrls)URL.revokeObjectURL(url);messageBlobUrls.clear();return;}
 $('messages').replaceChildren(...nodes);$('messages').dataset.ready='true';
 if(wasNear)setTimeout(()=>scrollLatest(!initial),20);
 updateJump();
}
async function markChatState(seen){
 if(chatDisposed||!booking?.id||!user||receiptInFlight)return;
 clearTimeout(markTimer);markTimer=setTimeout(async()=>{
  if(chatDisposed||receiptInFlight)return;
  const visible=seen===true&&document.visibilityState==='visible';
  if(!lastRows.some(r=>r.sender_id!==user.id&&(!r.delivered_at||(visible&&!r.seen_at))))return;
  receiptInFlight=true;
  try{
   const {error}=await client.functions.invoke('mark-chat-read',{body:{booking_id:booking.id,seen:visible}});
   if(!error)scheduleMessageRefresh();
  }catch{/* Retry on the next successful read or reconnect. */}finally{receiptInFlight=false;}
 },80);
}
// Coalesce concurrent reads, but preserve one trailing read for events arriving mid-fetch.
function loadMessages(initial=false){
 if(chatDisposed)return Promise.resolve();
 if(messageLoad){messageDirty=true;return messageLoad;}
 messageLoad=(async()=>{
  try{do{messageDirty=false;await readMessages(initial);messageReadFailed=false;initial=false;}while(messageDirty&&!chatDisposed);}
  catch(error){messageReadFailed=true;throw error;}
  finally{messageLoad=null;if(messageDirty&&!chatDisposed)scheduleMessageRefresh();}
 })();
 return messageLoad;
}
function scheduleMessageRefresh(){
 if(chatDisposed)return;
 if(messageLoad){messageDirty=true;return;}
 if(messageRefreshTimer!==null)return;
 messageRefreshTimer=setTimeout(()=>{messageRefreshTimer=null;void loadMessages(false).catch(()=>{if(!chatDisposed)$('status').textContent='Could not refresh messages. Reconnecting…';});},120);
}
async function readMessages(initial=false){
 const {data,error}=await readWithDeadline(()=>client.from('booking_messages').select('*').eq('booking_id',booking.id).order('created_at'));if(error)throw error;
 if(chatDisposed)return;
 const rows=data||[];
 // Seed existing message IDs on first load; animate only newly arriving heart messages.
 const incomingHearts=heartHistoryReady&&!initial?rows.filter(r=>isStandaloneHeart(r)&&!heartSeenMessageIds.has(r.id)):[];
 for(const row of rows)if(isStandaloneHeart(row))heartSeenMessageIds.add(row.id);
 heartHistoryReady=true;
 if(!sessionUnreadBoundary){const first=rows.find(r=>r.sender_id!==user.id&&!r.seen_at);if(first)sessionUnreadBoundary=first.id}
 // Receipt-only changes must not re-download photos or replace message bubbles.
 const contentSignature=JSON.stringify([booking.status,sessionUnreadBoundary,rows.map(({delivered_at,seen_at,...row})=>row)]);
 if(contentSignature!==lastContentSignature){
  await renderMessages(rows,initial);
  if(chatDisposed)return;
  lastContentSignature=contentSignature;
 }else{
  const byId=new Map(rows.map(row=>[row.id,row]));
  for(const node of $('messages').querySelectorAll('.message.mine')){
   const row=byId.get(node.dataset.messageId),tick=node.querySelector('.delivery-state');
   if(!row||!tick)continue;
   const state=deliveryLabel(row);tick.textContent=state==='Sent'?'✓':'✓✓';tick.title=state;tick.setAttribute('aria-label',state);tick.classList.toggle('seen',!!row.seen_at);
  }
 }
 lastRows=rows;
 if(['Could not refresh messages. Reconnecting…','Could not load messages. Reconnecting…'].includes($('status').textContent))syncComposer();
 // One celebration per new batch, even if several events arrive together.
 if(incomingHearts.length)setTimeout(()=>floatHeartMessage(incomingHearts[incomingHearts.length-1]),100);
 await markChatState(document.visibilityState==='visible');
}
function syncCompletion(){
 const button=$('chat-complete-booking');
 if(!button)return;
 const state=completionState(booking,user?.id);
 const visible=completionReady&&!blockedByMe&&!blockedByOther&&state!=='unavailable';
 button.hidden=!visible;
 button.parentElement.hidden=!visible;
 button.disabled=completionBusy;
 button.dataset.state=state;
 button.querySelector('[data-completion-label]').textContent=completionLabel(booking,user?.id,true);
}
async function completeFromChat(){
 if(completionBusy||!completionReady||blockedByMe||blockedByOther||completionState(booking,user?.id)!=='ready')return;
 completionBusy=true;syncCompletion();
 try{
  if(!await confirmCompletion()||completionState(booking,user?.id)!=='ready'||blockedByMe||blockedByOther)return;
  const result=await submitCompletion(client,booking.id);
  await loadBooking();
  if(result==='completed'){void sendBookingPush(client,booking.id,'completed');}
 }catch(error){$('status').textContent='Could not confirm completion. Please try again.';}
 finally{completionBusy=false;syncCompletion();}
}
function syncComposer(){
 syncCompletion();videoCall?.sync();
 const open=blockReady&&booking?.status==='accepted'&&!blockedByMe&&!blockedByOther;$('message-form').hidden=!(open&&composerReady);
 if(!open){voiceComposer?.cancel();if(selectedPhotoFile)clearPhotoDraft();}voiceComposer?.sync();
 if(!blockReady)$('status').textContent='Checking messaging access…';
 else if(blockedByMe)$('status').textContent='You have blocked this user. Messaging is disabled.';
 else if(blockedByOther)$('status').textContent='Messaging is unavailable because one participant has blocked the other.';
 else if(open)$('status').textContent='';
 else if(booking?.status==='pending')$('status').textContent='Chat and photo sharing will open after the companion accepts this request.';
 else $('status').textContent='This booking is '+booking.status+'. Chat history is read-only.';
}
function syncPaymentSafety(manual=false){
 const current=booking?.id,uid=user?.id;
 const eligible=paymentSafetyEligible(booking,uid);
 const button=$('payment-safety-help');
 if(button)button.hidden=!eligible;
 if(!completionReady||!eligible||blockedByMe||blockedByOther)return;
 void checkPaymentSafety({client,uid,booking,manual,isCurrent:()=>booking?.id===current&&user?.id===uid&&paymentSafetyEligible(booking,uid)&&!blockedByMe&&!blockedByOther});
}
function loadBooking(){
 if(chatDisposed)return Promise.resolve();
 if(bookingLoad){bookingDirty=true;return bookingLoad;}
 bookingLoad=(async()=>{try{do{bookingDirty=false;await readBooking();}while(bookingDirty&&!chatDisposed);}finally{bookingLoad=null;}})();
 return bookingLoad;
}
async function readBooking(){
 const {data,error}=await readWithDeadline(()=>client.from('booking_requests').select('*').eq('id',booking.id).single());if(error)throw error;
 const refreshed=(await withCurrentBookingNames(client,[data]))[0];if(chatDisposed)return;
 booking=refreshed;otherId=user.id===booking.customer_id?booking.companion_id:booking.customer_id;
 const other=user.id===booking.customer_id?booking.companion_display_name:booking.customer_display_name;
 $('chat-title').textContent=other||'Sathivo chat';
 const initial=String(other||'S').trim().charAt(0).toLocaleUpperCase('en-IN')||'S';
 $('chat-avatar').textContent=initial;
 void showChatAvatars(client,[{userId:otherId,element:$('chat-avatar')}]);
 $('chat-booking-pill').textContent=booking.status;
 $('chat-booking-pill').dataset.status=booking.status;
 $('booking-summary').textContent=booking.category+' · '+fmt(booking.requested_for)+' · '+booking.duration_minutes+' min';
 const deal=$('deal-summary');
 $('chat-deal-details').hidden=booking.agreed_hourly_rate==null;
 if(booking.agreed_hourly_rate===0){deal.textContent='Free companionship. No companionship fee. Agree separately on any travel, food or tickets. Meet safely and respect boundaries.';deal.hidden=false}else if(booking.agreed_hourly_rate){const total=Math.round(Number(booking.agreed_hourly_rate)*Number(booking.duration_minutes)/60);deal.textContent='Agreed rate: ₹'+Number(booking.agreed_hourly_rate).toLocaleString('en-IN')+'/hour · Approx. ₹'+total.toLocaleString('en-IN')+' for '+booking.duration_minutes+' minutes. Coordinate the plan here. Sathivo currently charges no platform fees or commission and does not collect, process or manage payments. Agree directly on payment by your own UPI ID, QR code, UPI-linked mobile number or cash. Verify the recipient and amount first. Sathivo does not hold funds, process refunds or provide payment protection. Never share UPI PINs, banking passwords or payment OTPs.';deal.hidden=false}else deal.hidden=true;const tips=$('chat-safety-tips');if(tips)tips.hidden=!(booking.status==='accepted'&&booking.meeting_mode==='in-person');syncComposer();
 syncPaymentSafety();
}
function presenceText(){
 const p=$('presence-status');if(!p)return;
 $('chat-avatar')?.classList.toggle('is-online',otherOnline);
 if(p.dataset.typing==='true'){p.textContent='Typing…';p.className='presence-status typing';return}
 if(otherOnline){p.textContent='Online';p.className='presence-status online';return}
 p.textContent=lastOtherActive?'Active recently':'Private booking chat';p.className='presence-status';
}
function setupPresence(){
 presenceChannel=client.channel('chat-live:'+booking.id,{config:{presence:{key:user.id},broadcast:{self:false}}})
  .on('presence',{event:'sync'},()=>{
    const state=presenceChannel.presenceState();otherOnline=Array.isArray(state[otherId])&&state[otherId].length>0;if(otherOnline)lastOtherActive=new Date();presenceText();
  })
  .on('broadcast',{event:'typing'},({payload})=>{
    if(chatDisposed||!presenceReady||payload?.user_id!==otherId||typeof payload.typing!=='boolean')return;const p=$('presence-status');clearTimeout(p._typingTimer);p.dataset.typing=payload.typing?'true':'false';presenceText();
    if(payload.typing)p._typingTimer=setTimeout(()=>{p.dataset.typing='false';presenceText()},2500)
  })
  .subscribe(status=>{if(chatDisposed)return;presenceReady=status==='SUBSCRIBED';if(presenceReady){void presenceChannel.track({user_id:user.id,online_at:new Date().toISOString()}).catch(()=>{});}else{otherOnline=false;typingSent=false;lastTypingSent=0;const p=$('presence-status');clearTimeout(p._typingTimer);p.dataset.typing='false';presenceText();}});
}
function broadcastTyping(typing){
 if(presenceReady&&!chatDisposed)void presenceChannel.send({type:'broadcast',event:'typing',payload:{user_id:user.id,typing}}).catch(()=>{});
}
function stopTyping(){
 clearTimeout(typingTimer);if(typingSent)broadcastTyping(false);typingSent=false;lastTypingSent=0;
}
function sendTyping(){
 if(!presenceReady||document.hidden||booking?.status!=='accepted'||blockedByMe||blockedByOther||!$('message').value.trim()){stopTyping();return;}
 const now=Date.now();if(!typingSent||now-lastTypingSent>=1000){typingSent=true;lastTypingSent=now;broadcastTyping(true);}
 clearTimeout(typingTimer);typingTimer=setTimeout(stopTyping,1100);
}
function syncPhotoViewport(){
 const dialog=$('photo-draft');if(!dialog?.open)return;
 const viewport=window.visualViewport;
 dialog.style.setProperty('--photo-visible-height',Math.round(viewport?.height??window.innerHeight)+'px');
 dialog.style.setProperty('--photo-visible-top',Math.max(0,Math.round(viewport?.offsetTop??0))+'px');
}
function setPhotoSending(sending){
 photoSending=sending;
 for(const id of ['send-photo','remove-photo','view-once','photo-caption'])$(id).disabled=sending;
 $('photo-draft').setAttribute('aria-busy',String(sending));
}
function clearPhotoDraft(){
 selectedPhotoFile=null;
 if(selectedPhotoPreviewUrl){URL.revokeObjectURL(selectedPhotoPreviewUrl);selectedPhotoPreviewUrl=null}
 if($('photo-input'))$('photo-input').value='';
 const dialog=$('photo-draft');if(dialog?.open)dialog.close();
 if($('photo-draft-image'))$('photo-draft-image').removeAttribute('src');
 if($('view-once'))$('view-once').checked=false;
 if($('photo-caption'))$('photo-caption').value='';
 if($('photo-preview-status'))$('photo-preview-status').textContent='';
 if($('photo-status'))$('photo-status').textContent='';
 voiceComposer?.sync();
}
function stagePhoto(file){
 if(photoSending||!canSendVoice()||voiceComposer?.active)return;
 const ps=$('photo-status'),types=['image/jpeg','image/png','image/webp'];
 if(!types.includes(file.type)){clearPhotoDraft();ps.textContent='Please choose a JPG, PNG or WebP image.';return}
 if(file.size>50*1024*1024){clearPhotoDraft();ps.textContent='This photo is extremely large. Please choose one under 50 MB.';return}
 clearPhotoDraft();selectedPhotoFile=file;selectedPhotoPreviewUrl=URL.createObjectURL(file);
 $('photo-draft-image').src=selectedPhotoPreviewUrl;
 stopTyping();$('message').blur();
 try{$('photo-draft').showModal();syncPhotoViewport();}
 catch{clearPhotoDraft();ps.textContent='Could not open photo preview. Please try again.';}
 voiceComposer?.sync();
}
async function submitPhotoDraft(){
 if(photoSending||!selectedPhotoFile||!canSendVoice()||voiceComposer?.active)return;
 setPhotoSending(true);stopTyping();
 try{if(await sendStagedPhoto())scheduleMessageRefresh();}
 catch{if(selectedPhotoFile)$('photo-preview-status').textContent='Send failed. Tap Send to retry.';}
 finally{setPhotoSending(false);voiceComposer?.sync();}
}
// Retain the same message UUID for retries of the same local recording.
const voiceRequests=new WeakMap();
async function sendStagedVoice(draft){
 if(!VOICE_NOTES_ENABLED||!canSendVoice()||!draft?.blob)throw Error('Voice messaging unavailable');
 let request=voiceRequests.get(draft.blob);
 if(!request){request={id:crypto.randomUUID(),wav:null};voiceRequests.set(draft.blob,request);}
 if(!request.wav)request.wav=await canonicalVoiceWav(draft.blob);
 if(!canSendVoice())throw Error('Messaging unavailable');
 const {data,error}=await client.functions.invoke('send-booking-voice',{
  body:request.wav,headers:{'Content-Type':'audio/wav','x-booking-id':booking.id,'x-message-id':request.id}
 });
 if(error||!data?.ok||data.id!==request.id)throw Error('Voice message not confirmed');
 scheduleMessageRefresh();void sendMessagePush(client,booking.id,request.id);
}
async function sendStagedPhoto(){
 const file=selectedPhotoFile,ps=$('photo-preview-status');if(!file||!canSendVoice())return false;
 const viewOnce=$('view-once')?.checked===true,caption=$('photo-caption').value.trim().slice(0,1000);ps.innerHTML='<span class="upload-spinner"></span> Preparing photo…';
 let prepared;try{prepared=await compressImageFile(file,{maxBytes:480*1024,maxDimension:1600,minDimension:640,maxInputBytes:50*1024*1024})}catch(error){ps.textContent=error.message||'Could not prepare this photo.';return false}
 if(selectedPhotoFile!==file||!canSendVoice())return false;
 const path=booking.id+'/'+user.id+'/'+crypto.randomUUID()+'.'+prepared.ext;ps.innerHTML='<span class="upload-spinner"></span> Sending photo…';
 const up=await client.storage.from('booking-chat-photos').upload(path,prepared.blob,{contentType:prepared.type,cacheControl:'60',upsert:false});
 if(up.error){ps.textContent='Upload failed. Tap Send to retry.';return false}
 if(selectedPhotoFile!==file||!canSendVoice()){await client.storage.from('booking-chat-photos').remove([path]);return false;}
 const msg=await client.from('booking_messages').insert({booking_id:booking.id,sender_id:user.id,message_type:'image',photo_path:path,body:caption,view_once:viewOnce}).select('id').single();
 if(msg.error){await client.storage.from('booking-chat-photos').remove([path]);ps.textContent=String(msg.error.message||'').startsWith('Sathivo: ')?msg.error.message.slice(9):'Send failed. Tap Send to retry.';return false}
 if(selectedPhotoFile===file)clearPhotoDraft();void sendMessagePush(client,booking.id,msg.data.id);return true;
}
async function report(){const sent=await openSafetyReport({client,reporterId:user.id,reportedUserId:otherId,bookingId:booking.id});if(sent)$('status').textContent='Report submitted privately to Sathivo for review.';}
async function refreshBlockState(){
 const {data,error}=await readWithDeadline(()=>client.from('user_blocks').select('blocker_id').or('and(blocker_id.eq.'+user.id+',blocked_id.eq.'+otherId+'),and(blocker_id.eq.'+otherId+',blocked_id.eq.'+user.id+')'));
 if(error){blockReady=false;syncComposer();throw error;}
 blockedByMe=(data||[]).some(b=>b.blocker_id===user.id);
 blockedByOther=(data||[]).some(b=>b.blocker_id===otherId);
 blockReady=true;completionReady=true;
 $('block-user').textContent=blockedByMe?'Unblock User':'Block User';
 if(blockedByMe||blockedByOther){stopTyping();clearPhotoDraft();}
 syncComposer();
}
async function block(){
 if(blockBusy)return;
 blockBusy=true;const button=$('block-user');button.disabled=true;
 try{
  await refreshBlockState();
  const unblock=blockedByMe;
  if(!unblock&&!await confirmSafetyBlock())return;
  if(unblock&&!window.confirm('Unblock this user? Messaging may become available again.'))return;
  const result=unblock
   ?await client.from('user_blocks').delete().eq('blocker_id',user.id).eq('blocked_id',otherId)
   :await client.from('user_blocks').insert({blocker_id:user.id,blocked_id:otherId});
  if(result.error&&(unblock||result.error.code!=='23505'))throw result.error;
  await refreshBlockState();
  if(unblock&&!blockedByMe&&!blockedByOther)$('status').textContent='User unblocked.';
 }catch{$('status').textContent='Could not update block status. Please try again.';}
 finally{blockBusy=false;button.disabled=false;}
}
function protectPrivateMedia(){
 document.addEventListener('contextmenu',e=>{if(e.target.closest?.('.messages,.secure-media-viewer'))e.preventDefault()});document.addEventListener('dragstart',e=>{if(e.target.closest?.('.messages,.secure-media-viewer'))e.preventDefault()});
 document.addEventListener('keydown',e=>{if(e.key==='PrintScreen'&&mediaViewer&&!mediaViewer.hidden)closeViewer();if(e.key==='Escape'&&mediaViewer&&!mediaViewer.hidden)closeViewer()});
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&mediaViewer&&!mediaViewer.hidden)closeViewer();if(!document.hidden)void markChatState(true)});
 window.addEventListener('blur',()=>{if(viewerIsOnce&&mediaViewer&&!mediaViewer.hidden)closeViewer()});
}
async function init(){try{
 const id=new URL(location.href).searchParams.get('booking');if(!/^[0-9a-f-]{36}$/i.test(id||''))throw Error('Invalid booking link.');
 client=await getSathivoClient();
 const u=await client.auth.getUser();if(isAuthTemporarilyUnavailable(u))throw Error('Could not verify your account. Refresh to try again.');user=u.data?.user;if(!user){const next='chat.html?booking='+encodeURIComponent(id);const login=new URL('account.html',location.href);login.searchParams.set('next',next);login.hash='login';location.replace(login.href);return}
 const p=await readWithDeadline(()=>client.from('member_profiles').select('safety_id').eq('user_id',user.id).maybeSingle(),5000);if(p.data?.safety_id)mySafetyId=p.data.safety_id;
 booking={id};await loadBooking();
 // Resolve the capability alongside the remaining chat setup, without trusting cached permission.
 const voiceAvailability=(async()=>{try{const {data,error}=await readWithDeadline(()=>client.rpc('booking_voice_available',{p_booking:booking.id}),5000);return !error&&data===true;}catch{return false;}})();
 const desktopLayout=window.matchMedia('(min-width: 961px)');
 if(desktopLayout.matches)void loadDesktopInbox();
 desktopLayout.addEventListener('change',event=>{if(event.matches)void loadDesktopInbox()});
 try{await refreshBlockState();}catch{$('status').textContent='Could not check messaging access. Reconnect or refresh.';}
 applySafetyWatermark();
 const safetyMenu=$('chat-safety-menu');
 const safetyActions=$('safety-actions');
 const safetySummary=safetyMenu.querySelector('summary');
 // Browser top-layer popovers escape the clipped, scrollable messenger.
 // Preserve the existing details toggle, report/block actions and Escape key.
 const supportsSafetyPopover=typeof safetyActions.showPopover==='function'&&
  typeof safetyActions.hidePopover==='function';
 function placeSafetyActions(){
  if(!supportsSafetyPopover||!safetyMenu.open)return;
  const rect=safetySummary.getBoundingClientRect();
  const vw=window.visualViewport?.width||window.innerWidth;
  const vh=window.visualViewport?.height||window.innerHeight;
  const offsetX=window.visualViewport?.offsetLeft||0;
  const offsetY=window.visualViewport?.offsetTop||0;
  const width=Math.min(310,Math.max(200,vw-24));
  const height=Math.min(safetyActions.scrollHeight||310,340,Math.max(150,vh-24));
  const below=vh-rect.bottom-16;
  const above=rect.top-16;
  const upwards=below<Math.min(230,height)&&above>below;
  const top=upwards?Math.max(12,rect.top-height-8)
   :Math.min(rect.bottom+8,Math.max(12,vh-100));
  const left=Math.max(12,Math.min(rect.right-width,vw-width-12));
  safetyActions.style.setProperty('--safety-overlay-top',(top+offsetY)+'px');
  safetyActions.style.setProperty('--safety-overlay-left',(left+offsetX)+'px');
  safetyActions.style.setProperty('--safety-overlay-width',width+'px');
  safetyActions.style.setProperty('--safety-overlay-height',
   Math.max(70,(upwards?Math.min(height,rect.top-top-4):vh-top-12))+'px');
 }
 safetyMenu.addEventListener('toggle',()=>{
  if(!supportsSafetyPopover)return;
  if(safetyMenu.open){
   try{
    if(!safetyActions.matches(':popover-open'))safetyActions.showPopover();
    placeSafetyActions();
   }catch(_){/* Older browsers use the in-header fallback. */}
  }else if(safetyActions.matches(':popover-open'))safetyActions.hidePopover();
 });
 safetyActions.addEventListener('toggle',()=>{
  if(supportsSafetyPopover&&!safetyActions.matches(':popover-open')&&safetyMenu.open)
   safetyMenu.open=false;
 });
 window.addEventListener('resize',placeSafetyActions,{passive:true});
 window.addEventListener('scroll',placeSafetyActions,{passive:true,capture:true});
 window.visualViewport?.addEventListener('resize',placeSafetyActions,{passive:true});
 safetyMenu.hidden=false;
 videoCall=mountVideoCall({client,bookingId:booking.id,canUse:canSendVoice,partnerName:()=> $('chat-title').textContent,report});
 document.addEventListener('click',event=>{
  if(safetyMenu.open&&!safetyMenu.contains(event.target))safetyMenu.open=false;
 });
 safetyMenu.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&safetyMenu.open){
   event.preventDefault();safetyMenu.open=false;safetyMenu.querySelector('summary')?.focus();
  }
 });
 for(const id of ['report-user','block-user']){
  $(id).addEventListener('click',()=>{safetyMenu.open=false});
 }
 const paymentHelp=$('payment-safety-help');
 if(paymentHelp)paymentHelp.addEventListener('click',()=>{safetyMenu.open=false;syncPaymentSafety(true)});
 syncPaymentSafety();
 protectPrivateMedia();setupPresence();
 // The SDK reconnects channels automatically; reconcile the history after every successful join.
 messageChannel=client.channel('booking-messages:'+booking.id).on('postgres_changes',{event:'*',schema:'public',table:'booking_messages',filter:'booking_id=eq.'+booking.id},scheduleMessageRefresh).subscribe(status=>{if(chatDisposed)return;messageReady=status==='SUBSCRIBED';if(messageReady)scheduleMessageRefresh();});
 bookingChannel=client.channel('booking-status:'+booking.id).on('postgres_changes',{event:'UPDATE',schema:'public',table:'booking_requests',filter:'id=eq.'+booking.id},()=>void loadBooking().catch(()=>{})).subscribe(status=>{if(chatDisposed)return;bookingReady=status==='SUBSCRIBED';if(bookingReady)void loadBooking().catch(()=>{});});
 const recoverChat=()=>{if(chatDisposed||document.hidden||navigator.onLine===false)return;scheduleMessageRefresh();void loadBooking().catch(()=>{});if(!blockBusy)void refreshBlockState().catch(()=>{});};
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stopTyping();else recoverChat();});
 window.addEventListener('online',recoverChat);
 window.addEventListener('offline',()=>{stopTyping();otherOnline=false;presenceText();});
 // No steady-state polling while both subscriptions are healthy.
 chatRecoveryTimer=setInterval(()=>{if(!messageReady||!bookingReady||messageReadFailed)recoverChat();},30000);
 const initialMessages=loadMessages(true).catch(()=>{if(!chatDisposed)$('status').textContent='Could not load messages. Reconnecting…';});
 $('chat-complete-booking').onclick=()=>void completeFromChat();
 const deleteDialog=$('message-delete-dialog');
 $('message-report-selected').onclick=()=>void reportSelectedMessage();
 $('message-delete-me').onclick=()=>void deleteSelectedMessage('me');
 $('message-delete-everyone').onclick=()=>void deleteSelectedMessage('everyone');
 $('message-delete-cancel').onclick=()=>{deleteDialog.close();selectedDeleteMessage=null};
 deleteDialog.addEventListener('close',()=>{if(!deleteRequestRunning)selectedDeleteMessage=null});
 $('message').addEventListener('input',()=>{sendTyping();fitComposer()});
 $('message').addEventListener('keydown',event=>{
  if(event.key!=='Enter'||event.shiftKey||event.isComposing||event.altKey||event.ctrlKey||event.metaKey)return;
  event.preventDefault();
  if(!$('send-message').disabled)$('message-form').requestSubmit();
 });
 $('attach-photo').onclick=()=>$('photo-input').click();
 $('jump-latest').onclick=()=>scrollLatest(true);
 $('messages').addEventListener('scroll',updateJump,{passive:true});
 const composer=$('message');
 composer.addEventListener('focus',()=>{
  if(window.matchMedia('(max-width: 640px)').matches){
   document.body.classList.add('chat-input-focused');
   syncChatKeyboard();
   requestAnimationFrame(syncChatKeyboard);
  }
 });
 composer.addEventListener('blur',resetChatKeyboard);
 composer.addEventListener('blur',stopTyping);
 window.visualViewport?.addEventListener('resize',syncChatKeyboard,{passive:true});
 window.visualViewport?.addEventListener('scroll',syncChatKeyboard,{passive:true});
 window.addEventListener('resize',syncChatKeyboard,{passive:true});
 // Fail closed: server grants capability only to eligible participants in an enabled booking.
 VOICE_NOTES_ENABLED=await voiceAvailability;if(chatDisposed)return;
 voiceComposer=mountVoiceComposer({form:$('message-form'),input:$('message'),attach:$('attach-photo'),send:$('send-message'),hasPhoto:()=>Boolean(selectedPhotoFile),canSend:canSendVoice,enabled:VOICE_NOTES_ENABLED,sendVoice:sendStagedVoice});
 $('message-form').onsubmit=async e=>{e.preventDefault();if(chatDisposed||!blockReady||booking.status!=='accepted'||blockedByMe||blockedByOther||voiceComposer?.active)return;const b=$('send-message');if(b.disabled)return;b.disabled=true;stopTyping();try{if(selectedPhotoFile)return;const body=$('message').value.trim();if(!body)return;const {data,error}=await client.from('booking_messages').insert({booking_id:booking.id,sender_id:user.id,message_type:'text',body}).select('id').single();if(error){$('status').textContent=error.message;return}if(isStandaloneHeart({message_type:'text',body})&&!heartSeenMessageIds.has(data.id)){heartSeenMessageIds.add(data.id);floatHeartMessage({id:data.id,sender_id:user.id,message_type:'text',body})}$('message').value='';fitComposer();scheduleMessageRefresh();void sendMessagePush(client,booking.id,data.id)}finally{b.disabled=false}};
 $('photo-input').onchange=e=>{const file=e.target.files?.[0];if(file){stagePhoto(file);voiceComposer?.sync();}};$('remove-photo').onclick=()=>{if(!photoSending)clearPhotoDraft();};$('send-photo').onclick=()=>void submitPhotoDraft();
 $('photo-draft').addEventListener('cancel',event=>{event.preventDefault();if(!photoSending)clearPhotoDraft();});
 window.visualViewport?.addEventListener('resize',syncPhotoViewport,{passive:true});
 window.visualViewport?.addEventListener('scroll',syncPhotoViewport,{passive:true});
 window.addEventListener('resize',syncPhotoViewport,{passive:true});$('report-user').onclick=()=>void report();$('block-user').onclick=()=>void block();
 // Reveal only after the correct action and all submission handlers are installed.
 composerReady=true;syncComposer();fitComposer();
 await initialMessages;
 }catch(e){$('status').textContent=e.message||'Could not load chat.'}}
window.addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
window.addEventListener('pagehide',()=>{videoCall?.dispose();videoCall=null;disposeVoicePlayers();voiceComposer?.dispose();voiceComposer=null;stopTyping();chatDisposed=true;clearTimeout(messageRefreshTimer);clearInterval(chatRecoveryTimer);lastRows=[];lastContentSignature=null;document.querySelector('.chat-heart-overlay')?.remove();closeViewer();clearPhotoDraft();clearTimeout(typingTimer);clearTimeout(markTimer);for(const url of messageBlobUrls)URL.revokeObjectURL(url);messageBlobUrls.clear();if(messageChannel)void client.removeChannel(messageChannel);if(bookingChannel)void client.removeChannel(bookingChannel);if(presenceChannel)void client.removeChannel(presenceChannel)});
void init();
