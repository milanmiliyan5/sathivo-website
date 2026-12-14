import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../js/chat-page.js',import.meta.url),'utf8');
const photoFunctions=source.slice(source.indexOf('function syncPhotoViewport(){'),source.indexOf('async function report(){'));
function setup(once,failAt){
 const nodes={
  'photo-status':{textContent:'',innerHTML:''},
  'photo-input':{value:''},
  'photo-draft':{open:false,style:{setProperty(){}},showModal(){this.open=true},close(){this.open=false},setAttribute(){}},
  'photo-draft-image':{removeAttribute(){}},
  'photo-preview-status':{textContent:'',innerHTML:''},
  'photo-caption':{value:'',disabled:false},'send-photo':{},'remove-photo':{},
  'view-once':{checked:false},message:{value:'Unsent text draft',maxLength:2000,blur(){}}
 };
 // Model DOM replacement semantics: clearing textContent also clears spinner markup.
 for(const id of ['photo-status','photo-preview-status'])Object.defineProperty(nodes[id],'textContent',{get(){return this.innerHTML},set(value){this.innerHTML=value}});
 const calls=[];
 const context=vm.createContext({
  $:id=>nodes[id],selectedPhotoFile:null,selectedPhotoPreviewUrl:null,photoSending:false,
  canSendVoice:()=>true,voiceComposer:{active:false,sync(){}},stopTyping(){},scheduleMessageRefresh(){},
  window:{innerHeight:800,visualViewport:{height:800,offsetTop:0}},
  URL:{createObjectURL:()=> 'blob:test',revokeObjectURL(){}},fitComposer(){},
  booking:{id:'booking',status:'accepted'},user:{id:'sender'},crypto:{randomUUID:()=> 'photo'},
  compressImageFile:async(file,options)=>{calls.push({action:'compress',options});return {blob:'compressed-blob',ext:'webp',type:'image/webp',originalBytes:713000,outputBytes:77000}},
  client:{storage:{from:()=>({upload:async(path,blob)=>{calls.push({action:'upload',blob});return failAt==='upload'?{error:true}:{}},remove:async()=>{calls.push({action:'remove'})}})},from:()=>({insert:row=>{calls.push({action:'insert',row});return {select:()=>({single:async()=>failAt==='insert'?{error:true}:{data:{id:'msg'}}})}}})},
  sendMessagePush(){calls.push({action:'push'})}
 });
 vm.runInContext(photoFunctions,context);
 context.stagePhoto({type:'image/jpeg',size:713000});
 nodes['view-once'].checked=once;
 nodes['photo-caption'].value='Photo caption';
 return {context,nodes,calls};
}
for(const once of [false,true]){
 test('Photo compression stays enabled and success status is silent: view once='+once,async()=>{
  const {context,nodes,calls}=setup(once);
  assert.equal(nodes['photo-preview-status'].textContent,'');
  assert.equal(await context.sendStagedPhoto(),true);
  assert.equal(nodes['photo-preview-status'].textContent,'');
  assert.equal(calls[0].action,'compress');
  assert.equal(calls[0].options.maxBytes,480*1024);
  assert.equal(calls[1].blob,'compressed-blob');
  assert.equal(calls[2].row.view_once,once);
  assert.equal(calls[2].row.body,'Photo caption');
  assert.equal(nodes.message.value,'Unsent text draft');
  assert.equal(nodes['photo-draft'].open,false);
  assert.equal(nodes['view-once'].checked,false);
 });
}
for(const failure of ['upload','insert']){
 test('Photo failure feedback remains visible: '+failure,async()=>{
  const {context,nodes,calls}=setup(false,failure);
  assert.equal(await context.sendStagedPhoto(),false);
  assert.match(nodes['photo-preview-status'].textContent,/failed.*retry/i);
  assert.equal(nodes['photo-draft'].open,true);
  assert.equal(nodes['photo-caption'].value,'Photo caption');
  if(failure==='insert')assert.ok(calls.some(c=>c.action==='remove'));
 });
}
test('Photo composer no longer exposes technical compression sizes',()=>{
 assert.doesNotMatch(photoFunctions,/formatBytes|originalBytes|outputBytes|Sending compressed photo|Photo sent\.|View-once photo sent\./);
 assert.match(photoFunctions,/Preparing photo/);
 assert.match(photoFunctions,/Sending photo/);
});

test('Closing preview preserves unsent chat text and does not send',()=>{
 const {context,nodes,calls}=setup(true);
 assert.equal(nodes['photo-draft'].open,true);
 context.clearPhotoDraft();
 assert.equal(nodes['photo-draft'].open,false);
 assert.equal(nodes.message.value,'Unsent text draft');
 assert.equal(nodes['photo-caption'].value,'');
 assert.equal(nodes['view-once'].checked,false);
 assert.equal(calls.length,0);
});
test('Double send taps do not duplicate the photo upload',async()=>{
 const {context,calls,nodes}=setup(true);
 await Promise.all([context.submitPhotoDraft(),context.submitPhotoDraft()]);
 assert.equal(calls.filter(c=>c.action==='upload').length,1);
 assert.equal(calls.filter(c=>c.action==='insert').length,1);
 assert.equal(nodes['send-photo'].disabled,false);
});
test('Preview rejects send if booking access is lost',async()=>{
 const {context,calls}=setup(false);
 context.canSendVoice=()=>false;
 await context.submitPhotoDraft();
 assert.equal(calls.length,0);
});
