import test from 'node:test';
import assert from 'node:assert/strict';
import {photoReviewKind} from '../js/photo-review.js';
const base={published:true,moderation_status:'active',user_id:'owner'};
test('only public active listing photos can be previewed',()=>{
 for(const [patch,expected] of [[{photo_path:'owner/avatar.webp'},'uploaded'],[{photo_path:'other/avatar.webp'},'unavailable'],[{photo_path:'builtin:female-1'},'builtin'],[{photo_path:'builtin:invalid'},'unavailable'],[{photo_path:null},'unavailable'],[{photo_path:'owner/avatar.webp',published:false},'private'],[{photo_path:'owner/avatar.webp',moderation_status:'suspended'},'private']])assert.equal(photoReviewKind({...base,...patch}),expected);
});
