import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, mkdtempSync, readFileSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';

const chrome=['/usr/bin/google-chrome','/opt/google/chrome/chrome'].find(path=>existsSync(path));

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const source=read('js/chat-page.js');
const css=[...read('chat.html').matchAll(/href="([\w.-]+\.css)\?/g)].map(m=>read(m[1])).join('\n');
const fragment=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end));

// Keep network, media and account state out of the fixture. Exercise the production bubble
// renderer and the receipt-only refresh branch on the same DOM nodes.
const fixture=`<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<style>${css}</style>
<body class="sathivo-2d chat-premium"><div class="chat-workspace"><div id="messages" class="messages"></div></div><div id="status"></div>
<script type="module">
${source.split('\n').filter(l=>/^(const el=|const timeOnly=|function deliveryLabel\()/.test(l)).join('\n')}
${fragment('async function messageNode(r)','async function renderMessages(')}
${fragment('async function readMessages(initial=false)','function syncCompletion()')}
const $=id=>document.getElementById(id),user={id:'self'},booking={id:'b',status:'accepted'};
let lastRows=[],lastContentSignature=null,chatDisposed=false,heartHistoryReady=false,sessionUnreadBoundary=null;
const heartSeenMessageIds=new Set(),isStandaloneHeart=()=>false,markChatState=()=>{};
const normalImageFrame=()=>el('div'),voiceMessageFrame=()=>el('div');
const rows=[{body:'hello'},{message_type:'image',photo_path:'photo'},{message_type:'image',photo_path:'once',view_once:true},{message_type:'voice',voice_path:'voice'}]
 .map((row,i)=>({...row,id:String(i),sender_id:'self',created_at:'2026-01-01T00:00:00Z'}));
const readWithDeadline=async()=>({data:rows.map(r=>({...r}))});
async function renderMessages(list){$('messages').replaceChildren(...await Promise.all(list.map(messageNode)))}
try{
 await readMessages(true);
 const ticks=[...document.querySelectorAll('.message.mine .delivery-state')];
 if(ticks.length!==4)throw Error('Missing receipt');
 const dark=matchMedia('(prefers-color-scheme:dark)').matches;
 for(const state of ['Sent','Delivered','Seen']){
   if(state==='Delivered')rows.forEach(r=>r.delivered_at='delivered');
   if(state==='Seen')rows.forEach(r=>r.seen_at='seen');
   await readMessages();
   ticks.forEach((tick,i)=>{
     const darkVoice=dark&&i===3;
     const expected=state==='Seen'?(darkVoice?'rgb(100, 186, 255)':'rgb(0, 94, 214)'):(darkVoice?'rgb(198, 201, 211)':'rgb(97, 101, 115)');
     if(!tick.isConnected||tick.getAttribute('aria-label')!==state||tick.textContent!==(state==='Sent'?'✓':'✓✓')||getComputedStyle(tick).color!==expected)
       throw Error([i,state,tick.textContent,getComputedStyle(tick).color].join(' '));
   });
 }
 lastContentSignature=null;
 await readMessages(true);
 if(document.querySelectorAll('.delivery-state.seen').length!==4)throw Error('Missing initial seen state');
 const incoming=await messageNode({...rows[0],sender_id:'peer'});
 if(incoming.querySelector('.delivery-state'))throw Error('Receipt on incoming message');
 document.body.dataset.result=dark?'dark':'light';
}catch(e){document.body.dataset.error=e.message}
</script>`;

for(const theme of ['light','dark'])test('chat receipts change in place for text, photos and voice in '+theme+' mode',{skip:!chrome},()=>{
 const folder=mkdtempSync(join(tmpdir(),'chat-receipts-'));
 try{
   const file=join(folder,'test.html');
   writeFileSync(file,fixture);
   const output=execFileSync(chrome,['--headless','--disable-background-networking','--no-first-run',
     ...(theme==='dark'?['--force-dark-mode']:[]),'--user-data-dir='+join(folder,'profile'),
     '--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:20000,maxBuffer:4*1024*1024,stdio:['ignore','pipe','pipe']});
   const body=output.match(/<body[^>]+>/)?.[0]||'';
   assert.ok(body.includes('data-result="'+theme+'"'),body);
 }finally{rmSync(folder,{force:true,recursive:true,maxRetries:3})}
});
