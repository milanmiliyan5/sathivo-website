import test from 'node:test';
import assert from 'node:assert/strict';
import {bioLength,bioLengthProblem} from '../js/bio-length.js';
import {profileSectionCompletion} from '../js/profile-section-completion.js';
import {publicationProblem} from '../js/listing-publish.js';
import {checkDraft} from '../js/bio-draft-check.js';

test('personal save, section completion, publishing and guide count code points after trimming',()=>{
  for(const [bio,n] of [
    ['',0],['  ',0],[' A ',1],['ह',1],['😊',1],['Hi',2],
    [' I love coffee runs😊  ',19],['I love coffee runs😊!',20],
    ['🌿'.repeat(19),19],['ह'.repeat(19)+'🌿',20],['A'.repeat(599)+'😊',600],
    ['A'.repeat(600)+'😊',601],['🧑‍💻',3],['a\u0301',2]
  ]){
    const p={profile_kind:'companion',display_name:'Example',gender:'female',location_id:1,
      city_name:'City',languages:'Hindi',avatar_path:'builtin:female-1',bio,
      categories:['coffee'],hourly_rate:100,adult_confirmed:true,boundaries_accepted:true};
    const valid=n>=1&&n<=600;
    assert.equal(bioLength(bio),n);
    assert.equal(!bioLengthProblem(bio),valid);
    assert.equal(profileSectionCompletion(p,p).personal,valid);
    assert.equal(publicationProblem(p),bioLengthProblem(bio));
    assert.equal(checkDraft(bio).length===0,valid);
  }
});
