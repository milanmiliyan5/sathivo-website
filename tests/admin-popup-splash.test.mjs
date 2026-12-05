import test from 'node:test';
import assert from 'node:assert/strict';
import {validatePopupConfig} from '../js/admin-app-control.js';
test('popup requires valid ID and content; splash uses known presets',()=>{
 assert.equal(validatePopupConfig({}),true);
 assert.equal(validatePopupConfig({popup_enabled:true,popup_id:'christmas-2026',popup_title:'Hello',popup_body:'Welcome',popup_frequency:'once',splash_style:'winter'}),true);
 for(const bad of [{popup_enabled:true},{popup_id:'bad id'},{popup_action:'https://example.com'},{popup_frequency:'always'},{splash_style:'unknown'},{popup_body:'x'.repeat(321)}])assert.throws(()=>validatePopupConfig(bad));
});
