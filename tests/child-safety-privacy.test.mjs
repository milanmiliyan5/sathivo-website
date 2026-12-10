import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
test('public child safety standards prohibit CSAE and CSAM and explain reporting',async()=>{
 const s=await read('safety.html');
 for(const text of ['id="child-safety"','Child sexual abuse and exploitation (CSAE)','child sexual abuse material (CSAM)','appropriate regional authority','https://cybercrime.gov.in/','sathivoofficial@gmail.com','Do not download, copy, attach or forward'])assert.ok(s.includes(text),text);
 for(const path of ['terms.html','privacy.html','support.html'])assert.ok((await read(path)).includes('safety.html#child-safety'),path);
});
test('privacy discloses current advertising hold without claiming SDK removal or zero telemetry',async()=>{
 const p=await read('privacy.html');
 for(const text of ['Advertisements are currently disabled','SDKs remain packaged','does not by itself establish','Firebase Cloud Messaging','Android advertising ID','Google Mobile Ads SDK'])assert.ok(p.includes(text),text);
});
