import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {assertVersionedAsset} from './versioned-asset.mjs';
test('first-time safety declarations stay compact and wrap within the profile card',async()=>{
 const css=await readFile(new URL('../profile.css',import.meta.url),'utf8');
 const html=await readFile(new URL('../profile.html',import.meta.url),'utf8');
 assertVersionedAsset(html,'profile.css','20261204');
 assert.match(css,/#profile-panel-personal :is\(input:not\(\[type=file\]\):not\(\[type=hidden\]\):not\(\[type=checkbox\]\):not\(\[type=radio\]\),select,textarea\)/);
 assert.match(css,/#profile-safety-section label\.check\{[^}]*grid-template-columns:20px minmax\(0,1fr\)[^}]*min-height:44px/);
 assert.match(css,/#profile-safety-section label\.check input\[type=checkbox\]\{[^}]*width:20px;height:20px[^}]*margin:0;padding:0/);
 assert.match(css,/#profile-safety-section label\.check\[hidden\]\{display:none!important\}/);
 assert.match(html,/name="adult_confirmed" type="checkbox" required><span>I confirm I am 18 or older\.<\/span>/);
 assert.match(html,/name="boundaries_accepted" type="checkbox" required><span>I agree to strictly platonic companionship\.<\/span>/);
});
