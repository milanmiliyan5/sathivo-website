import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {experienceCategories} from '../js/experience-categories.js';
import {profileActivityIcon} from '../js/profile-activity-icons.js';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('all 21 canonical activities have distinct safe outline SVGs',()=>{
 const doc={createElementNS(ns,tag){return {ns,tag,attrs:{},children:[],setAttribute(k,v){this.attrs[k]=v},append(n){this.children.push(n)}}}};
 const icons=experienceCategories.map(value=>profileActivityIcon(value,doc));
 for(const icon of icons){
  assert.equal(icon.ns,'http://www.w3.org/2000/svg');
  assert.equal(icon.tag,'svg');
  assert.equal(icon.attrs['aria-hidden'],'true');
  assert.equal(icon.attrs.focusable,'false');
  assert.equal(icon.attrs.stroke,'currentColor');
  assert.equal(icon.children.length,1);
  assert.equal(icon.children[0].tag,'path');
  assert.match(icon.children[0].attrs.d,/^M/);
 }
 assert.equal(new Set(icons.map(x=>x.children[0].attrs.d)).size,21);
 assert.notEqual(profileActivityIcon('unknown',doc).children[0].attrs.d,icons[0].children[0].attrs.d);
 const page=read('js/profile-page.js'),css=read('profile-premium.css');
 assert.match(page,/icon\.append\(profileActivityIcon\(value\)\)/);
 assert.match(page,/label\.append\(input,icon,name,tick\)/);
 assert.match(page,/input\.name='categories';input\.value=value/);
 assert.doesNotMatch(page,/el\('i',visual\.icon,'category-choice-icon'\)/);
 assert.match(css,/label:has\(input:checked\) \.category-choice-tick\{visibility:visible\}/);
 assert.match(css,/label\[data-activity-tone\] input\[type=checkbox\]/);
 assert.doesNotMatch(read('js/companions-page.js'),/profile-activity-icons/);
});
