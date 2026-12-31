import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import {countBioWords,profileQualitySuggestions,profileQualityReminder,profileQualityFields} from '../js/profile-quality.js';

const read=name=>readFile(new URL('../'+name,import.meta.url),'utf8');
const good={profile_kind:'companion',bio:'I enjoy coffee walks movies books music and friendly conversations.',interests:'Music',availability:'Weekends'};
const incomplete={profile_kind:'both',bio:'  ',interests:'  ',availability:null};

test('detects advisory gaps only for companion or both accounts',()=>{
 assert.deepEqual(profileQualitySuggestions(incomplete),['bio','interests','availability']);
 assert.deepEqual(profileQualitySuggestions({...incomplete,profile_kind:'companion'}),['bio','interests','availability']);
 assert.deepEqual(profileQualitySuggestions(good),[]);
 for(const bio of ['A','👍','ହ','Hi'])assert.deepEqual(profileQualitySuggestions({...good,bio}),[]);
 assert.deepEqual(profileQualitySuggestions({...incomplete,profile_kind:'customer'}),[]);
 assert.deepEqual(profileQualitySuggestions(null),[]);
 assert.deepEqual(profileQualitySuggestions({...good,availability:' ',interests:'\n'}),['interests','availability']);
});
test('word guidance supports multilingual bios and ignores numbers and punctuation',()=>{
 assert.equal(countBioWords(good.bio),10);
 assert.equal(countBioWords('    !!! 123 🎉 ... '),0);
 assert.ok(countBioWords('मुझे चाय किताबें संगीत सैर फिल्में और अच्छी बातचीत करना पसंद है')>=10);
 assert.ok(countBioWords('ମୁଁ ବହି ପଢ଼ିବା ସଙ୍ଗୀତ ଶୁଣିବା କଫି ପିଇବା ଏବଂ ଚାଲିବା ପସନ୍ଦ କରେ')>=10);
});
test('reminders wait for saved details and respect guided tab availability',()=>{
 assert.equal(profileQualityReminder(null,good,['personal']),null);
 assert.deepEqual(profileQualityReminder(incomplete,incomplete,['personal']),{fields:['bio','interests'],next:'bio'});
 const edited={...incomplete,bio:good.bio};
 assert.deepEqual(profileQualityReminder(incomplete,edited,['personal','companion']),{fields:['bio','interests','availability'],next:'interests'});
 assert.deepEqual(profileQualityReminder(incomplete,good,['personal','companion']),{fields:['bio','interests','availability'],next:null});
 assert.equal(profileQualityReminder(good,good,['personal','companion']),null);
 assert.equal(profileQualityReminder(incomplete,{...good,profile_kind:'customer'},['personal']),null);
});
test('profile reminder renders only after loading, guides the next field, and clears after save',async()=>{
 const js=await read('js/profile-page.js');
 const block=js.slice(js.indexOf('function getQualityReminder(){'),js.indexOf('function updateCompleteness(){'));
 const nodes={};let click,focused;
 for(const id of ['profile-quality-reminder','profile-quality-copy','profile-quality-action','profile_kind','fields','bio','interests','availability'])nodes[id]={textContent:'',hidden:true,disabled:false};
 nodes['profile_kind'].value='both';
 nodes['profile-quality-action'].addEventListener=(kind,fn)=>{assert.equal(kind,'click');click=fn;};
 const ctx=vm.createContext({profileLoaded:false,savedSectionProfile:incomplete,profileSaving:false,isCompanionKind:()=>true,currentDraft:()=>ctx.draft,draft:incomplete,availableProfileTabs:()=>['personal','companion'],profileQualityReminder,profileQualityFields,$:id=>nodes[id],revealProfileControl:control=>{focused=control;}});
 vm.runInContext(block+'\nupdateQualityReminder();',ctx);
 assert.equal(nodes['profile-quality-reminder'].hidden,true);
 ctx.profileLoaded=true;vm.runInContext('updateQualityReminder()',ctx);
 assert.equal(nodes['profile-quality-reminder'].hidden,false);
 assert.equal(nodes['profile-quality-copy'].textContent,'Bio · Interests · Availability');
 assert.equal(nodes['profile-quality-action'].textContent,'Edit bio');
 click();assert.equal(focused,nodes.bio);
 ctx.draft=good;vm.runInContext('updateQualityReminder()',ctx);
 assert.equal(nodes['profile-quality-action'].hidden,true);
 assert.match(nodes['profile-quality-copy'].textContent,/Save your edited details/);
 ctx.savedSectionProfile=good;vm.runInContext('updateQualityReminder()',ctx);
 assert.equal(nodes['profile-quality-reminder'].hidden,true);
});
test('Account reminder is hidden until the current member profile read succeeds',async()=>{
 const js=await read('js/account-page.js'),html=await read('account.html'),profile=await read('profile.html'),editor=await read('js/profile-page.js');
 assert.match(html,/id="account-profile-quality" hidden/);
 assert.match(html,/<strong>My Profile<\/strong><\/span><span id="account-profile-quality" hidden/);
 assert.match(js,/\.select\('display_name,avatar_path,safety_id,gender,adult_confirmed,profile_kind,bio,interests,availability'\)\.eq\('user_id',user\.id\)\.maybeSingle\(\);\s*if\(error\|\|!current\(\)\)return;/);
 assert.match(js,/function renderAccount\(user\)\{\s*const quality=[\s\S]*?quality\.hidden=true;quality\.textContent='';/);
 assert.match(profile,/id="profile-quality-reminder" hidden/);
 assert.match(profile,/id="profile-quality-action" hidden/);
 assert.match(profile,/Up to 600 characters\. No phone numbers, email or exact addresses/);
 assert.match(profile,/id="bio" name="bio" maxlength="1200"/);
 assert.match(editor,/bioLengthProblem\(draft\.bio\)/);
 assert.match(editor,/profileLoaded=true;syncBioModeration\(\);updateQualityReminder\(\)/);
 const submit=editor.slice(editor.indexOf("form.addEventListener('submit'"),editor.indexOf('async function init()'));
 assert.doesNotMatch(submit,/profileQualitySuggestions|countBioWords|profileQualityReminder\(/);
 assert.doesNotMatch(await read('companion.html'),/account-profile-quality|profile-quality-reminder/);
});
