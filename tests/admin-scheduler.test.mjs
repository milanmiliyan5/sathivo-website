import test from 'node:test';
import assert from 'node:assert/strict';
import {parseScheduleIST,formatScheduleIST,validateScheduleConfig} from '../js/admin-app-control.js';
test('IST time conversion independent of browser timezone',()=>{
 const start=parseScheduleIST('2026-12-25T00:00');
 assert.equal(start,Date.parse('2026-12-24T18:30:00Z')/1000);
 assert.equal(formatScheduleIST(start),'2026-12-25T00:00');
 assert.equal(parseScheduleIST(''),0);
 assert.equal(Number.isNaN(parseScheduleIST('2026-02-30T12:00')),true);
});
test('scheduler accepts bounded campaigns and rejects invalid windows or empty messages',()=>{
 const c={schedule_enabled:true,schedule_start:parseScheduleIST('2026-12-24T00:00'),schedule_end:parseScheduleIST('2026-12-27T00:00'),schedule_theme:'christmas',schedule_banner:true,schedule_popup:true,schedule_title:'Merry Christmas',schedule_body:'Happy holidays'};
 assert.equal(validateScheduleConfig(c),true);
 for(const patch of [{schedule_end:c.schedule_start},{schedule_end:c.schedule_start+2678401},{schedule_title:''},{schedule_theme:'unknown'},{schedule_theme:'none',schedule_banner:false,schedule_popup:false}])assert.throws(()=>validateScheduleConfig({...c,...patch}));
 assert.equal(validateScheduleConfig({}),true);
});
