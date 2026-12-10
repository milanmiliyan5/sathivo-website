import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {campaigns,needsReminder,reminderInterval} from '../js/profile-safety-popup.js';
test('only selected campaigns with a currently flagged published bio qualify',()=>{
 const notice={campaign_key:campaigns[0]},bad={published:true,bio:'Rental boyfriend'},now=200000000;
 assert.equal(needsReminder(notice,bad,0,now),true);
 assert.equal(needsReminder(null,bad,0,now),false);
 assert.equal(needsReminder({campaign_key:'other'},bad,0,now),false);
 assert.equal(needsReminder(notice,{...bad,bio:'I enjoy coffee and conversation'},0,now),false);
 assert.equal(needsReminder(notice,{...bad,published:false},0,now),false);
 assert.equal(needsReminder(notice,bad,now-1000,now),false);
 assert.equal(needsReminder(notice,bad,now-reminderInterval,now),true);
});
test('popup uses owner-only website notices, verifies active identity and does not write moderation status',async()=>{
 const s=await readFile(new URL('../js/profile-safety-popup.js',import.meta.url),'utf8');
 assert.match(s,/from\('website_notifications'\)/);
 assert.match(s,/\.eq\('user_id',user\.id\)/);
 assert.match(s,/identity\.data\.user\?\.id!==user\.id/);
 assert.match(s,/Update My Profile/);assert.match(s,/I Understand/);
 assert.doesNotMatch(s,/\.update\(|\.delete\(|\.insert\(/);
});
