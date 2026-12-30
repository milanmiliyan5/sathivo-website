import test from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {bioNoticeCopy} from '../js/bio-correction.js';

test('bio prompts are limited to recognized recipient notices',()=>{
  for(const n of [null,{}, {id:'test',kind:'review'}, {kind:'privacy'}]) assert.equal(bioNoticeCopy(n),null);
});
test('hidden bios never get a new grace period',()=>{
  for(const kind of ['privacy','content','immediate']){
    const copy=bioNoticeCopy({id:'test',kind,hidden:true});
    assert.match(copy.title,/hidden/);
    assert.doesNotMatch(copy.detail,/24 hours/);
    assert.match(copy.detail,/corrected/);
  }
});
test('privacy and content notices have separate guidance and use a server deadline',()=>{
  const n={id:'test',kind:'privacy'};
  assert.match(bioNoticeCopy(n).action,/phone numbers/);
  assert.match(bioNoticeCopy({...n,kind:'content'}).action,/platonic/);
  assert.match(bioNoticeCopy(n).detail,/within 24 hours/);
  assert.match(bioNoticeCopy({...n,deadline:'2026-12-31T12:00:00Z'}).detail,/Update by/);
});

test('an unseen notice shows the same absolute deadline after acknowledgement',()=>{
  for(const kind of ['privacy','content']){
    const n={id:'test',kind,deadline:'2026-12-31T12:00:00Z',shown:false};
    const initial=bioNoticeCopy(n).detail;
    assert.match(initial,/Update by/);
    assert.equal(bioNoticeCopy({...n,shown:true}).detail,initial);
  }
});

test('the worker and the notice RPC both anchor expiry to issuance',()=>{
  const sql=readFileSync(new URL('../supabase/migrations/20261230090155_bio_deadline_from_issue.sql',import.meta.url),'utf8');
  assert.match(sql,/n\.issued_at <= now\(\)-interval '24 hours'/);
  assert.match(sql,/n\.issued_at \+ interval '24 hours'/);
  assert.doesNotMatch(sql,/first_shown_at\s*(?:<=|\+)/);
  assert.match(sql,/n\.resolved_at is null and md5\(l\.bio\)=n\.flagged_hash/);
});
