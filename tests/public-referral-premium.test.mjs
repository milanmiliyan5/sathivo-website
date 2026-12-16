import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {renderPublicRewards} from '../js/referrals-public.js';
class Node{
 constructor(tag){this.tagName=tag;this.children=[];this.dataset={};this.attributes={};this.hidden=false;}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
 setAttribute(k,v){this.attributes[k]=v;}
 get firstChild(){return this.children[0];}get lastChild(){return this.children.at(-1);}
 focus(){}select(){}cloneNode(){return new Node(this.tagName);}
}
function setup(data){globalThis.document={createElement:t=>new Node(t),createElementNS:(_,t)=>new Node(t),querySelector:()=>new Node('svg')};globalThis.location={href:'https://sathivo.co/referrals.html'};const root=new Node('div'),calls=[];let refreshes=0;renderPublicRewards(root,{rpc:async(...args)=>{calls.push(args);return {data:true};}},data,async()=>{refreshes++;});const walk=n=>[n,...n.children.flatMap(walk)];return {nodes:walk(root),calls,refreshes:()=>refreshes};}
test('premium real wallet shows server balances, three slots and disabled withdrawal when empty',()=>{const {nodes}=setup({earned:0,available:0,approved:0,minimum:25,can_invite:true,code:'A'.repeat(32),referrals:[],payouts:[]});assert.equal(nodes.filter(n=>n.className==='ref-friend-slot').length,3);assert.ok(nodes.some(n=>n.textContent==='₹100'));assert.ok(nodes.some(n=>n.value==='https://sathivo.co/referral-join.html?ref='+'A'.repeat(32)));assert.equal(nodes.find(n=>n.attributes['aria-controls']==='real-ref-withdraw-form').disabled,true);assert.ok(nodes.some(n=>n.textContent==='No referrals yet'));});
test('approved referrals and manual payout use server state and prevent repeated request',async()=>{const {nodes,calls,refreshes}=setup({earned:25,available:25,approved:1,minimum:25,can_invite:false,referrals:[{status:'approved'}],payouts:[]});assert.equal(nodes.find(n=>n.className==='ref-friend-slot').dataset.state,'approved');const form=nodes.find(n=>n.id==='real-ref-withdraw-form');const open=nodes.find(n=>n.attributes['aria-controls']===form.id);assert.equal(open.disabled,false);open.onclick();assert.equal(form.hidden,false);nodes.find(n=>n.id==='real-ref-name').value=' Test Name ';nodes.find(n=>n.id==='real-ref-upi').value=' test@upi ';await form.onsubmit({preventDefault(){}});await form.onsubmit({preventDefault(){}});assert.deepEqual(calls,[['sathivo_referral_request_payout',{p_name:'Test Name',p_upi:'test@upi'}]]);assert.equal(refreshes(),1);assert.equal(form.hidden,true);});
test('public styles and artwork remain scoped to public rewards',async()=>{const css=await readFile(new URL('../referrals-public.css',import.meta.url),'utf8'),html=await readFile(new URL('../referrals.html',import.meta.url),'utf8');assert.match(css,/#ref-public-content .rp-hero/);assert.match(html,/referrals-public.css\?v=20261217-premium-2/);});

test('public reward hero states female-only eligibility above wallet',()=>{const {nodes}=setup({earned:0,available:0,approved:0});for(const copy of ['Female Members Only','Invite your female friends. Make connections. Get rewarded.','Who can participate?','Female members aged 18+','Become a Companion or Both','Published and eligible companion profile'])assert.ok(nodes.some(n=>n.textContent===copy),copy);assert.ok(nodes.findIndex(n=>n.textContent==='Female Members Only')<nodes.findIndex(n=>n.textContent==='My Rewards'));});
