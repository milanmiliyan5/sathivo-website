import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {experienceCategories} from '../js/experience-categories.js';
import {profileActivityPath,createProfileActivityIcon} from '../js/profile-activity-icons.js';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('all canonical profile activities have distinct local outline artwork',()=>{
 const doc={createElement:tag=>node(tag),createElementNS:(ns,tag)=>{assert.equal(ns,'http://www.w3.org/2000/svg');return node(tag)}};
 function node(tag){return {tag,attrs:{},children:[],setAttribute(k,v){this.attrs[k]=v},append(...children){this.children.push(...children)}}}
 assert.equal(experienceCategories.length,21);
 assert.equal(new Set(experienceCategories.map(profileActivityPath)).size,21);
 for(const value of experienceCategories){
  assert.notEqual(profileActivityPath(value),profileActivityPath('unknown'));
  const icon=createProfileActivityIcon(value,doc),svg=icon.children[0];
  assert.equal(icon.attrs['aria-hidden'],'true');
  assert.equal(svg.tag,'svg');assert.equal(svg.attrs.stroke,'currentColor');
  assert.equal(svg.children[0].attrs.d,profileActivityPath(value));
  assert.match(profileActivityPath(value),/^M/);
 }
});
test('profile editor uses SVG only for activity icons, preserving native controls',()=>{
 const j=read('js/profile-page.js'),h=read('profile.html'),css=read('profile-premium.css');
 assert.match(j,/createProfileActivityIcon\(value,document\)/);
 assert.match(j,/label\.append\(input,icon,name\)/);
 assert.match(j,/input\.name='categories';input\.value=value/);
 assert.doesNotMatch(j,/el\('i',visual\.icon,'category-choice-icon'\)/);
 assert.match(css,/\.category-choice-icon svg\{display:block/);
 assert.match(css,/input\[type=checkbox\]\{appearance:auto;grid-column:3/);
 assert.match(h,/profile-page\.js\?v=20261215-activity-icons-1/);
 assert.doesNotMatch(read('js/companions-page.js'),/profile-activity-icons/);
});
