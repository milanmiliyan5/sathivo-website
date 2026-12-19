import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {CALL_SECONDS,WARNING_SECONDS,remainingSeconds,relayConfiguration} from '../js/chat-video-call.js';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('five minute timer clamps and ends on time',()=>{
 assert.equal(CALL_SECONDS,300);assert.equal(WARNING_SECONDS,30);
 assert.equal(remainingSeconds(400000,100000),300);
 assert.equal(remainingSeconds(400000,370000),30);
 assert.equal(remainingSeconds(400000,399999),1);
 assert.equal(remainingSeconds(400000,400000),0);
 assert.equal(remainingSeconds(400000,500000),0);
});
test('relay-only transport fails closed if credentials missing or STUN supplied',()=>{
 assert.throws(()=>relayConfiguration({}));
 assert.throws(()=>relayConfiguration({iceServers:[{urls:['stun:example.org']}]}));
 const iceServers=[{urls:['turns:relay.example.org:5349'],username:'temporary',credential:'temporary'}];
 assert.deepEqual(relayConfiguration({iceServers}),{iceServers,iceTransportPolicy:'relay'});
});
test('pilot is closed by default and restricted to both accepted adult participants',()=>{
 const sql=read('supabase/staged/booking-video-pilot.sql');
 assert.match(sql,/b\.status='accepted'/);
 assert.match(sql,/p\.expires_at>now\(\)/);
 assert.match(sql,/p\.customer_id=b\.customer_id and p\.companion_id=b\.companion_id/);
 assert.match(sql,/p_actor in \(b\.customer_id,b\.companion_id\)/);
 assert.match(sql,/public\.user_blocks/);
 assert.match(sql,/founder_member_restrictions/);
 assert.match(sql,/m\.adult_confirmed and m\.boundaries_accepted/);
 assert.doesNotMatch(sql,/insert into sathivo_video_internal\.pilots/i);
 assert.match(sql,/expires_at=t\+interval '5 minutes'/);
 assert.match(sql,/offer=null,answer=null/);
 assert.match(sql,/not peer_receive then raise exception/);
 assert.match(sql,/role='owner'/);
 assert.match(sql,/alter table public\.booking_video_updates enable row level security/);
 assert.match(sql,/grant select on public\.booking_video_updates to authenticated/);
 assert.match(sql,/cron\.schedule/);
});
test('header has independent switch and remote status; no recording or storage API',()=>{
 const html=read('chat.html'),js=read('js/chat-video-call.js'),page=read('js/chat-page.js');
 assert.ok(html.indexOf('id="chat-video-controls"')<html.indexOf('id="chat-safety-menu"'));
 assert.match(html,/id="chat-video-controls"[^>]*hidden/);
 assert.match(html,/id="chat-peer-video-off"[^>]*hidden/);
 assert.match(html,/role="switch" aria-label="Receive video calls"/);
 assert.match(js,/state\?\.peer_receive===false/);
 assert.match(js,/p_receive:!state.receive/);
 assert.match(js,/booking_video_updates/);
 assert.match(js,/getTracks\(\)\.forEach\(t=>t.stop\(\)\)/);
 assert.doesNotMatch(js,/MediaRecorder|\.storage\.|\.upload\(/);
 assert.match(page,/videoCall\?\.dispose\(\)/);
 assert.match(read('supabase/functions/booking-video-relay/index.ts'),/SATHIVO_VIDEO_CALLS_ENABLED"\)!=="true"/);
});

test('two mounted chat headers show independent receive preferences and remote status', async()=>{
 const {mountVideoCall}=await import('../js/chat-video-call.js');
 const elements=()=>new Map();
 const previous={document:globalThis.document,window:globalThis.window};
 const callbacks=[],prefs={a:true,b:true};let eligible=true;
 const wait=async fn=>{for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,5));}assert.fail('UI did not synchronize');};
 const make=side=>{
  const em=elements();
  const makeElement=()=>({hidden:true,disabled:false,open:false,textContent:'',attrs:{},setAttribute(k,v){this.attrs[k]=v;},querySelector(){return this.label??=makeElement();},addEventListener(){},classList:{toggle(){}},close(){this.open=false;},showModal(){this.open=true;}});
  globalThis.document={getElementById(id){if(!em.has(id))em.set(id,makeElement());return em.get(id);},addEventListener(){},removeEventListener(){}};
  globalThis.window={addEventListener(){},removeEventListener(){}};
  const client={
   async rpc(name,args){
    if(name==='booking_video_available')return {data:eligible};
    if(args.p_action==='receive'){prefs[side]=args.p_receive;setTimeout(()=>callbacks.forEach(f=>f()),0);}
    return {data:{available:eligible,receive:prefs[side],peer_receive:prefs[side==='a'?'b':'a'],call:null,server_time:new Date().toISOString()}};
   },
   channel(){return {on(_a,_b,cb){callbacks.push(cb);return this;},subscribe(cb){cb('SUBSCRIBED');return this;}};},removeChannel(){}
  };
  const mounted=mountVideoCall({client,bookingId:'test',canUse:()=>true,partnerName:()=>side,report(){}});
  return {mounted,em};
 };
 const a=make('a'),b=make('b'),get=(p,id)=>p.em.get('chat-video-'+id),off=p=>p.em.get('chat-peer-video-off');
 try{
  await wait(()=>!get(a,'controls').hidden&&!get(b,'controls').hidden);
  await get(a,'receive').onclick();
  await wait(()=>!off(b).hidden);
  assert.equal(get(b,'start').disabled,true);
  assert.equal(get(b,'receive').attrs['aria-checked'],'true');
  await get(b,'receive').onclick();
  await wait(()=>!off(a).hidden);
  assert.equal(get(a,'start').disabled,true);
  await get(b,'receive').onclick();
  await wait(()=>off(a).hidden&&!get(a,'start').disabled);
  assert.equal(get(a,'receive').attrs['aria-checked'],'false');
  eligible=false;callbacks.forEach(f=>f());
  await wait(()=>get(a,'controls').hidden&&get(b,'controls').hidden);
 }finally{a.mounted.dispose();b.mounted.dispose();globalThis.document=previous.document;globalThis.window=previous.window;}
});

test('Cloudflare relay filters STUN and unknown hosts, and expires credentials after setup plus call duration',async()=>{
 const {cloudflareRelayServers,RELAY_TTL_SECONDS}=await import('../supabase/functions/booking-video-relay/provider.mjs');
 assert.equal(RELAY_TTL_SECONDS,420);
 const iceServers=[{urls:['stun:stun.cloudflare.com:3478']},{urls:['turn:turn.cloudflare.com:3478?transport=udp','turns:turn.cloudflare.com:443?transport=tcp','turn:evil.example.com:3478'],username:'u',credential:'c'}];
 assert.deepEqual(cloudflareRelayServers({iceServers}),[{urls:['turn:turn.cloudflare.com:3478?transport=udp','turns:turn.cloudflare.com:443?transport=tcp'],username:'u',credential:'c'}]);
 assert.throws(()=>cloudflareRelayServers({iceServers:[{urls:['stun:stun.cloudflare.com:3478']}]}));
 assert.throws(()=>cloudflareRelayServers({iceServers:[{urls:['turn:turn.cloudflare.com:3478']}]}));
 const edge=read('supabase/functions/booking-video-relay/index.ts');
 assert.match(edge,/booking_video_reserve_relay/);
 assert.match(edge,/credentials\/generate-ice-servers/);
 const sql=read('supabase/staged/booking-video-guardrails.sql');
 assert.match(sql,/pg_advisory_xact_lock/);assert.match(sql,/>=20 then raise exception/);
 assert.match(sql,/sathivo_video_internal\.eligible\(p_booking,actor\)/);
});

test('relay gathering can use a confirmed relay candidate without waiting for slow alternative transports',async()=>{
 const {gatherRelayDescription}=await import('../js/chat-video-call.js');
 const relaySdp='v=0\r\na=candidate:1 1 udp 1 192.0.2.1 9999 typ relay\r\n';
 class Peer extends EventTarget{
  iceGatheringState='gathering';signalingState='stable';localDescription={sdp:'v=0\r\n'};
  async setLocalDescription(){}
  candidate(sdp){this.localDescription={sdp};this.dispatchEvent(new Event('icecandidate'));}
 }
 const peer=new Peer();
 const pending=gatherRelayDescription(peer,{type:'offer'},{timeoutMs:100,settleMs:5});
 setTimeout(()=>peer.candidate(relaySdp),1);
 assert.equal(await pending,relaySdp);
 assert.equal(peer.iceGatheringState,'gathering');
});

test('relay gathering fails closed for direct candidates or no allocation and handles completed gathering',async()=>{
 const {gatherRelayDescription}=await import('../js/chat-video-call.js');
 class Peer extends EventTarget{
  iceGatheringState='gathering';signalingState='stable';localDescription={sdp:'v=0\r\n'};
  async setLocalDescription(){}
 }
 const unsafe=new Peer();unsafe.localDescription={sdp:'v=0\r\na=candidate:1 1 udp 1 192.0.2.1 9999 typ host\r\n'};
 await assert.rejects(gatherRelayDescription(unsafe,{type:'offer'},{timeoutMs:10,settleMs:1}),/Private relay is unavailable/);
 await assert.rejects(gatherRelayDescription(new Peer(),{type:'offer'},{timeoutMs:10,settleMs:1}),/Could not reach private relay/);
 const complete=new Peer();complete.iceGatheringState='complete';complete.localDescription={sdp:'v=0\r\na=candidate:1 1 udp 1 192.0.2.1 9999 typ relay\r\n'};
 assert.equal(await gatherRelayDescription(complete,{type:'answer'}),complete.localDescription.sdp);
});

test('clean call screen keeps accessible icon controls, the privacy note and responsive stage',async()=>{
 const {setMediaButtonState}=await import('../js/chat-video-call.js');
 const html=read('chat.html'),css=read('chat-video-call.css'),js=read('js/chat-video-call.js');
 const dialog=html.slice(html.indexOf('<dialog id="chat-video-dialog"'),html.indexOf('</dialog>',html.indexOf('<dialog id="chat-video-dialog"')));
 for(const id of ['accept','decline','mic','camera','end','report']){
  assert.match(dialog,new RegExp('id="chat-video-'+id+'"[^>]*aria-label="[^"]+"[^>]*>\\s*<svg'));
 }
 assert.match(dialog,/class="chat-video-sr-only">Calls end automatically after five minutes\. Sathivo does not record calls\./);
 assert.match(dialog,/id="chat-video-local"[^>]*hidden/);
 assert.match(css,/\.chat-video-dialog\[open\]\{display:flex;flex-direction:column;/);
 assert.match(css,/#chat-video-remote\{[^}]*object-fit:cover/);
 assert.match(css,/\.chat-video-self\{[^}]*border-radius:17px/);
 assert.match(css,/\.chat-video-actions\{[^}]*border-radius:999px/);
 assert.match(css,/prefers-reduced-motion:reduce/);
 assert.match(dialog,/id="chat-video-remote-off"[^>]*aria-label="Other participant's camera is off"[^>]*hidden/);
 assert.match(dialog,/id="chat-video-local-off"[^>]*aria-label="Your camera is off"[^>]*hidden/);
 assert.match(js,/localCameraOff\.hidden=next;cameraSync\?\.send\(\)/);
 assert.match(js,/onCameraOff:off=>\{if\(pc===peer\)remoteCameraOff\.hidden=!off/);
 assert.doesNotMatch(js,/remote\.hidden\s*=|local\.hidden=!next/);
 assert.match(css,/height:100dvh;max-height:100dvh/);
 assert.match(css,/\.chat-video-dialog #chat-video-notice:empty/);
 assert.doesNotMatch(js,/mic\.textContent=|cam\.textContent=|button\.textContent=kind/);
 const attrs={},button={setAttribute(k,v){attrs[k]=v;},textContent:'icon-preserved'};
 setMediaButtonState(button,'audio',true);
 assert.equal(attrs['aria-pressed'],'true');assert.equal(attrs['aria-label'],'Unmute microphone');assert.equal(button.textContent,'icon-preserved');
 setMediaButtonState(button,'audio',false);assert.equal(attrs['aria-label'],'Mute microphone');
 setMediaButtonState(button,'video',true);assert.equal(attrs['aria-label'],'Turn camera on');
 setMediaButtonState(button,'video',false);assert.equal(attrs['aria-label'],'Turn camera off');
});

// Mirror camera intent across two connected channels, including changes before the channel opens.
test('two peers independently mirror camera status and ignore unexpected data',async()=>{
 const {bindCameraStateChannel,CAMERA_STATE_CHANNEL}=await import('../js/chat-video-call.js');
 assert.equal(CAMERA_STATE_CHANNEL,'sathivo-camera-v1');
 class Channel extends EventTarget{
  label=CAMERA_STATE_CHANNEL;readyState='connecting';sent=[];
  send(data){assert.equal(this.readyState,'open');this.sent.push(data);this.peer.dispatchEvent(new MessageEvent('message',{data}));}
  open(){this.readyState='open';this.dispatchEvent(new Event('open'));}
  close(){this.readyState='closed';}
 }
 const a=new Channel(),b=new Channel();a.peer=b;b.peer=a;
 const own={a:false,b:false},remote={a:null,b:null};
 const aa=bindCameraStateChannel(a,{getCameraOff:()=>own.a,onCameraOff:off=>remote.a=off});
 const bb=bindCameraStateChannel(b,{getCameraOff:()=>own.b,onCameraOff:off=>remote.b=off});
 own.a=true;aa.send();assert.deepEqual(a.sent,[]);
 a.open();b.open();assert.deepEqual(remote,{a:false,b:true});
 own.b=true;bb.send();assert.deepEqual(remote,{a:true,b:true});
 own.a=false;aa.send();assert.deepEqual(remote,{a:true,b:false});
 own.b=false;bb.send();assert.deepEqual(remote,{a:false,b:false});
 a.send('unknown');a.send('camera:off:unexpected');assert.equal(remote.b,false);
 aa.dispose();bb.dispose();own.a=true;aa.send();
 assert.equal(a.readyState,'closed');assert.equal(b.readyState,'closed');
 b.dispatchEvent(new MessageEvent('message',{data:'camera:off'}));assert.equal(remote.b,false);
});
