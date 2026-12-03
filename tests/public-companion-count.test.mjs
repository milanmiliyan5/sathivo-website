import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
test('public discovery hides numerical result counts and preserves pagination',()=>{
 const js=readFileSync(new URL('../js/companions-page.js',import.meta.url),'utf8');
 assert.doesNotMatch(js,/'Showing '\s*\+\s*rows\.length/);
 assert.match(js,/if\(rows.length\)\$\('status'\)\.textContent='';/);
 assert.match(js,/p_offset:discover\?0:page\*pageSize/);
 assert.match(js,/\$\('next'\)\.disabled=all\.length<=pageSize/);
 assert.match(js,/\$\('previous'\)\.disabled=page===0/);
});
