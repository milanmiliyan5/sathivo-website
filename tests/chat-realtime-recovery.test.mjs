import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../js/chat-page.js',import.meta.url),'utf8');
function fragment(a,b){return source.slice(source.indexOf(a),source.indexOf(b));}
test('concurrent message refreshes serialize with a trailing read',async()=>{
 const pending=[],calls=[];
 const ctx=vm.createContext({chatDisposed:false,messageLoad:null,messageDirty:false,messageReadFailed:false,messageRefreshTimer:null,readMessages:initial=>{calls.push(initial);return new Promise(r=>pending.push(r));},setTimeout,clearTimeout});
 vm.runInContext(fragment('function loadMessages(initial=false)','async function readMessages(initial=false)'),ctx);
 const first=ctx.loadMessages(true);const second=ctx.loadMessages();ctx.loadMessages();
 assert.equal(first,second);assert.equal(calls.length,1);
 pending.shift()();await new Promise(resolve=>setImmediate(resolve));assert.equal(calls.length,2);assert.equal(calls[1],false);
 pending.shift()();await first;assert.equal(ctx.messageLoad,null);
});
test('message read errors unlock refresh and flag recovery',async()=>{
 const ctx=vm.createContext({chatDisposed:false,messageLoad:null,messageDirty:false,messageReadFailed:false,messageRefreshTimer:null,readMessages:async()=>{throw Error('offline')},setTimeout,clearTimeout});
 vm.runInContext(fragment('function loadMessages(initial=false)','async function readMessages(initial=false)'),ctx);
 await assert.rejects(ctx.loadMessages(),/offline/);assert.equal(ctx.messageLoad,null);assert.equal(ctx.messageReadFailed,true);
});
test('read receipts skip already acknowledged rows and never mark hidden tab as seen',async()=>{
 const calls=[];let timer;
 const ctx=vm.createContext({chatDisposed:false,booking:{id:'b'},user:{id:'me'},receiptInFlight:false,markTimer:null,lastRows:[{sender_id:'other',delivered_at:'yes',seen_at:'yes'}],document:{visibilityState:'visible'},clearTimeout(){},setTimeout:fn=>{timer=fn;},client:{functions:{invoke:async(name,options)=>{calls.push(options.body);return {};}}},scheduleMessageRefresh(){}});
 vm.runInContext(fragment('async function markChatState(seen)','// Coalesce concurrent reads'),ctx);
 await ctx.markChatState(true);await timer();assert.equal(calls.length,0);
 ctx.lastRows=[{sender_id:'other',delivered_at:null,seen_at:null}];await ctx.markChatState(true);ctx.document.visibilityState='hidden';await timer();assert.equal(calls[0].seen,false);
 ctx.lastRows=[{sender_id:'other',delivered_at:'yes',seen_at:null}];ctx.document.visibilityState='visible';await ctx.markChatState(true);await timer();assert.equal(calls[1].seen,true);
});
test('typing heartbeat stays active during continuous input and clears on hide',()=>{
 let now=1000;const calls=[];
 const ctx=vm.createContext({presenceReady:true,document:{hidden:false},booking:{status:'accepted'},blockedByMe:false,blockedByOther:false,$:()=>({value:'hello'}),typingSent:false,lastTypingSent:0,typingTimer:null,chatDisposed:false,Date:{now:()=>now},user:{id:'me'},presenceChannel:{send:async message=>calls.push(message.payload.typing)},clearTimeout(){},setTimeout(){}});
 vm.runInContext(fragment('function broadcastTyping(typing)','function clearPhotoDraft()'),ctx);
 ctx.sendTyping();now+=500;ctx.sendTyping();now+=600;ctx.sendTyping();assert.deepEqual(calls,[true,true]);
 ctx.document.hidden=true;ctx.sendTyping();assert.deepEqual(calls,[true,true,false]);
});
test('receipt-only updates retain private media and reconnect re-reads without healthy polling',()=>{
 assert.match(source,/rows\.map\(\(\{delivered_at,seen_at,\.\.\.row\}\)=>row\)/);
 assert.match(source,/if\(contentSignature!==lastContentSignature\)\{\s*await renderMessages/);
 assert.match(source,/if\(messageReady\)scheduleMessageRefresh\(\)/);
 assert.match(source,/if\(!messageReady\|\|!bookingReady\|\|messageReadFailed\)recoverChat\(\)/);
 assert.match(source,/if\(chatDisposed\|\|document.hidden\|\|navigator.onLine===false\)return/);
 assert.match(source,/window\.addEventListener\('online',recoverChat\)/);
});
