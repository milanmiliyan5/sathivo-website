import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
test('all static native dropdown pages and generated booking form pages load the same chevron stylesheet',async()=>{
 for(const page of (await readdir(new URL('../',import.meta.url))).filter(p=>p.endsWith('.html'))){const s=await read(page);if(/<select\b/i.test(s)||['companion.html','bookings.html','requests.html'].includes(page))assert.match(s,/href="dropdown-chevron\.css\?v=20261216-1"/,page);}
});
test('chevron keeps native single-select semantics and high-contrast fallback',async()=>{const css=await read('dropdown-chevron.css');for(const token of ['select:not([multiple])','[size="1"]','%236B2146','stroke-width=\'2.8\'','right 16px center','24px 24px','padding-right:52px','forced-colors:active','appearance:auto'])assert.ok(css.includes(token),token);});
