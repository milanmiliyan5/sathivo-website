import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {experienceCategories} from '../js/experience-categories.js';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
test('clean homepage preserves all 21 activity deep links and entry / trust content',async()=>{
 const html=await read('index.html'),css=await read('home-clean.css'),directory=await read('js/companions-page.js');
 const expanded=html.split('<details class="premium-more container" id="home-more">')[1];
 assert.ok(expanded);
 const values=[...expanded.matchAll(/href="companions\.html\?category=([^"]+)"/g)].map(m=>decodeURIComponent(m[1]));
 assert.deepEqual(values,experienceCategories);
 for(const id of ['free-join-promo','how-it-works','guides','safety','faq','android-coming-soon','sathivo-entry-preflight','info-dialog'])assert.ok(html.includes('id="'+id+'"'),id);
 assert.match(html,/home-entry\.js/);assert.match(html,/launch-splash\.js/);assert.match(html,/policy-warning-gate\.js/);
 assert.match(directory,/requestedCategory&&experienceCategoryGroups\.some/);
 assert.match(css,/@media\(max-width:640px\)/);assert.match(css,/prefers-reduced-motion/);
});
test('premium home exposes one hero and four highlights with accessible detailed content',async()=>{
 const html=await read('index.html'),css=await read('home-premium.css'),js=await read('js/home-premium.js');
 const top=html.split('<main id="main">')[1].split('<details class="premium-more container" id="home-more">')[0];
 assert.match(top,/Good company\.<br><em>Better moments\.<\/em>/);
 assert.equal((top.match(/class="hero-photo"/g)||[]).length,1);
 assert.equal((top.match(/class="premium-activity premium-activity-/g)||[]).length,4);
 assert.match(top,/href="#experiences"/);
 assert.match(top,/href="how-it-works.html"/);
 assert.match(top,/href="safety.html"/);
 assert.match(top,/Strictly platonic · 18\+ · Free to join/);
 assert.match(top,/No platform fees right now\. Profiles show Free or an hourly rate\./);
 assert.doesNotMatch(top,/id="free-join-promo"|id="faq"|id="support-headline"/);
 assert.doesNotMatch(html,/<div class="home-quiet-announcement home-moving-announcement"/);
 assert.match(html,/<details class="premium-more container" id="home-more">/);
 assert.match(html,/<details class="premium-footer-more">/);
 assert.match(js,/disclosure\.open=true/);
 assert.match(js,/hashchange/);
 assert.match(css,/background:#fcf9f4/);
 assert.match(css,/grid-template-areas:"intro" "photo" "action"/);
 assert.match(css,/prefers-reduced-motion/);
});

test('premium mobile information links cannot inherit absolute header nav and the approved light palette stays consistent',async()=>{
 const html=await read('index.html'),css=await read('home-premium.css');
 for(const name of ['premium-trust-links','premium-footer-links']){
  assert.ok(html.includes('<div class="'+name+'" role="navigation"'));
  assert.ok(!html.includes('<nav class="'+name+'"'));
 }
 assert.match(html,/home-premium\.css\?v=20261215-2/);
 assert.match(css,/body\.home-premium\{color-scheme:light;background:#fcf9f4/);
 assert.doesNotMatch(css,/prefers-color-scheme:dark/);
 assert.match(css,/\.premium-trust-links,\.home-premium \.premium-footer-links\{position:static;inset:auto;display:flex/);
 assert.match(css,/\.site-header \.brand\{color:#38212d\}/);
});
