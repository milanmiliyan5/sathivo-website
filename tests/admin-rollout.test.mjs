import test from 'node:test';
import assert from 'node:assert/strict';
import {validateRolloutConfig} from '../js/admin-app-control.js';
test('rollout validation rejects invalid scope and percentages',()=>{
 const c={rollout_enabled:true,rollout_percent:5,rollout_cities:'Mumbai, Pune',rollout_kind:'both',rollout_variant:'teal',rollout_layout:'QASRI'};
 assert.equal(validateRolloutConfig(c),true);
 for(const p of [{rollout_percent:101},{rollout_percent:5.5},{rollout_percent:-1},{rollout_kind:'other'},{rollout_layout:'RQAIS'},{rollout_variant:'inherit',rollout_layout:'inherit'}])assert.throws(()=>validateRolloutConfig({...c,...p}));
 assert.equal(validateRolloutConfig({}),true);
});
