import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
test('child safety uses existing report dialog and private support channel',async()=>{
 const ui=await read('js/safety-actions.js'),support=await read('support.html');
 assert.match(ui,/'underage','Suspected underage user'/);
 assert.match(ui,/'child-safety','Child safety concern'/);
 assert.match(ui,/childNote.hidden=true/);
 assert.match(ui,/client.from\('user_reports'\).insert\(entry\)/);
 assert.match(support,/href="safety\.html#child-safety">(?:(?!<\/a>)[\s\S])*?<strong>Child Safety<\/strong>/);
});
test('admin fetches outstanding child safety reports separately from recent report cap',async()=>{
 const ui=await read('js/admin-page.js'),html=await read('admin.html');
 assert.match(html,/value="child-priority"/);
 assert.match(ui,/\.in\('reason',\['underage','child-safety'\]\)\.in\('status',\['open','reviewed'\]\)/);
 assert.match(ui,/Number\(urgentChildReport\(b\)\)-Number\(urgentChildReport\(a\)\)/);
 assert.match(ui,/Review full report/);
});
