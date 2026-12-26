import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('saved companion premium grid stays isolated from public Explore and detail pages',()=>{
 const h=read('companions.html'),css=read('saved-companions-premium.css'),j=read('js/companions-page.js');
 assert.match(h,/saved-companions-premium\.css\?v=20261215-1/);
 assert.match(h,/id="saved-heading" class="saved-heading" hidden/);
 assert.match(h,/class="saved-back" href="account\.html#account"/);
 assert.match(h,/id="saved-count" aria-live="polite"/);
 assert.match(css,/body\.sathivo-2d\.saved-companions-view #results\.companion-grid\{display:grid!important/);
 assert.match(css,/grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
 assert.match(css,/\.saved-row-heart\{[^}]*width:44px[^}]*height:44px/);
 assert.match(css,/\.saved-row-skeleton/);
 assert.match(css,/#saved-pagination\[hidden\]\{display:none!important\}/);
 assert.doesNotMatch(read('companion.html'),/saved-companions-premium\.css/);
 const card=j.slice(j.indexOf('function savedCard(row){'),j.indexOf('function feedNodes(rows){'));
 assert.match(card,/exploreProfileUrl\(row\.public_id\)/);
 assert.match(card,/portrait\(row\)/);
 assert.match(card,/favoriteButton\(row\)/);
 assert.match(card,/Remove '\+row\.display_name\+' from saved companions/);
 assert.match(j,/client\.from\('companion_favorites'\)\.delete\(\)\.eq\('user_id',currentUser\.id\)/);
 assert.match(j,/await loadFavorites\(\{strict:true\}\)/);
 assert.match(j,/p_public_ids:savedIds/);
 assert.match(j,/const pageSize=savedView\?24:10/);
});

