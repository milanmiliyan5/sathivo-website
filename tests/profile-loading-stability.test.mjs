import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {isAuthTemporarilyUnavailable} from '../js/read-deadline.js';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const source=read('js/companions-page.js');
const detail=source.slice(source.indexOf('async function detail()'),source.indexOf('// State/district options'));
const refresh=source.slice(source.indexOf('let viewerReadPending=null;'),source.indexOf('async function loadPublicLocations()'));

test('account restoration never reloads or hides the rendered public profile',async()=>{
 assert.doesNotMatch(refresh,/\bdetail\(\)/);
 assert.doesNotMatch(detail,/\$\('detail'\)\.hidden\s*=\s*true/);
 let updates=0,authCalls=0;
 const ctx=vm.createContext({isAuthTemporarilyUnavailable,authStarted:false,detailAuthReady:false,detailAuthFailed:false,boundedTask:task=>Promise.resolve().then(task),currentUser:null,directory:false,bookingView:false,client:{auth:{getUser:async()=>{authCalls++;return {data:{user:{id:'viewer'}}};}}},loadFavorites:async()=>{},document:{querySelectorAll:()=>[]},syncFavoriteButtons:()=>{},refreshDetailAccount:async()=>{updates++;}});
 vm.runInContext(refresh+'\nrefreshAccountInBackground();refreshAccountInBackground();',ctx);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(authCalls,1);
 assert.equal(updates,1);
 assert.equal(ctx.detailAuthReady,true);
 assert.match(detail,/if\(!copy\.isConnected\)return/);
 assert.match(detail,/bookingAction\.replaceWith\(nextAction\)/);
});
test('skeleton is present before JavaScript and clears on success or failure',()=>{
 const html=read('companion.html');
 assert.match(html,/id="profile-skeleton"[^>]*aria-hidden="true"/);
 assert.match(html,/profile-shimmer/);
 assert.match(html,/prefers-reduced-motion:reduce/);
 assert.match(detail,/finally\{setProfileLoading\(false\);\}/);
 const loading=source.slice(source.indexOf('function setProfileLoading('),source.indexOf('let favoritesLoaded='));
 const nodes={'profile-skeleton':{hidden:false},'booking-skeleton':{hidden:true},detail:{setAttribute(k,v){this[k]=v;}},status:{}};
 const ctx=vm.createContext({$:id=>nodes[id],bookingView:false});
 vm.runInContext(loading+'\nsetProfileLoading(true);',ctx);
 assert.equal(nodes['profile-skeleton'].hidden,false);
 assert.equal(nodes.detail['aria-busy'],'true');
 vm.runInContext('setProfileLoading(false);',ctx);
 assert.equal(nodes['profile-skeleton'].hidden,true);
 assert.equal(nodes.detail['aria-busy'],'false');
 ctx.bookingView=true;
 vm.runInContext('setProfileLoading(true);',ctx);
 assert.equal(nodes['profile-skeleton'].hidden,true);
 assert.equal(nodes['booking-skeleton'].hidden,false);
 assert.equal(nodes.status.textContent,'Loading booking details…');
 vm.runInContext('setProfileLoading(false);',ctx);
 assert.equal(nodes['booking-skeleton'].hidden,true);
 assert.equal(nodes.detail['aria-busy'],'false');
});

test('booking route starts with its own form-shaped loader before asynchronous initialization',()=>{
 const html=read('companion.html');
 assert.match(html,/id="booking-skeleton"[^>]*aria-hidden="true" hidden/);
 assert.match(html,/booking-sk-schedule/);
 assert.match(html,/booking-sk-total/);
 assert.match(html,/booking-sk-submit/);
 assert.match(html,/getElementById\('booking-skeleton'\)\.hidden=false/);
 assert.match(html,/booking-page-view \.booking-form\[data-site-slide\]/);
 assert.match(detail,/replaceChildren\(bookingForm\(r,access\)\)/);
 assert.match(detail,/finally\{setProfileLoading\(false\);\}/);
});

test('transient account restoration failure can be retried without replacing the profile',async()=>{
 let authCalls=0,updates=0;
 const ctx=vm.createContext({isAuthTemporarilyUnavailable,authStarted:false,detailAuthReady:false,detailAuthFailed:false,currentUser:null,directory:false,bookingView:false,boundedTask:task=>Promise.resolve().then(task),client:{auth:{getUser:async()=>{authCalls++;if(authCalls===1)throw Error('network');return {data:{user:{id:'viewer'}}};}}},loadFavorites:async()=>{},document:{querySelectorAll:()=>[]},syncFavoriteButtons:()=>{},refreshDetailAccount:async()=>{updates++;}});
 vm.runInContext(refresh+'\nrefreshAccountInBackground();',ctx);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(ctx.detailAuthFailed,true);assert.equal(ctx.authStarted,false);
 vm.runInContext('refreshAccountInBackground();refreshAccountInBackground();',ctx);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(authCalls,2);assert.equal(updates,2);assert.equal(ctx.detailAuthFailed,false);assert.equal(ctx.currentUser.id,'viewer');
});
