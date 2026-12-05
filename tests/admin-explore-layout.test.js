import test from 'node:test';
import assert from 'node:assert/strict';
import {validExploreLayout,moveExploreSection} from '../js/admin-app-control.js';
test('Explore layout allows reorder but keeps search before profiles',()=>{
 assert.equal(validExploreLayout('ASQRI'),true);
 assert.equal(validExploreLayout('QIASR'),true);
 for(const bad of ['ASQRR','ASRQI','ZZZZZ','ASQR','ASQRIx',null])assert.equal(validExploreLayout(bad),false);
 assert.equal(moveExploreSection('ASQRI',4,-1),'ASQIR');
 assert.equal(moveExploreSection('ASQRI',2,1),null);
 assert.equal(moveExploreSection('ASQRI',0,-1),null);
});
