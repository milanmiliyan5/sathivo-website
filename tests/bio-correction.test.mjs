import test from 'node:test';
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
