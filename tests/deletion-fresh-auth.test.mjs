import test from 'node:test';
import assert from 'node:assert/strict';
import {hasFreshDeletionAuth} from '../backend/staged-delete-my-account/fresh-auth.mjs';
const now=10000,uid='test-user',base={sub:uid,role:'authenticated',session_id:'00000000-0000-4000-8000-000000000001'};
test('recent password or OTP passes; old, wrong-account, anonymous, future or OAuth-only fails',()=>{
 for(const method of ['password','otp','recovery'])assert.equal(hasFreshDeletionAuth({...base,amr:[{method,timestamp:now-299}]},uid,now),true);
 for(const claims of [{...base,amr:[{method:'password',timestamp:now-301}]},{...base,amr:[{method:'oauth',timestamp:now}]},{...base,sub:'another',amr:[{method:'otp',timestamp:now}]},{...base,is_anonymous:true,amr:[{method:'otp',timestamp:now}]},{...base,amr:[{method:'otp',timestamp:now+31}]},{...base,session_id:null,amr:[{method:'otp',timestamp:now}]},{...base,amr:[]}])assert.equal(hasFreshDeletionAuth(claims,uid,now),false);
});
