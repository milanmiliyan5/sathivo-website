import test from 'node:test';
import assert from 'node:assert/strict';
import {eligibleReminder,reminderMessage,COMPLETION_STAGE} from '../supabase/functions/scheduled-booking-reminders/reminder-policy.mjs';
const now=Date.parse('2026-12-28T12:00:00Z');
const b={companion_id:'companion',status:'accepted',requested_for:'2026-12-28T10:30:00Z',duration_minutes:60,created_at:'2026-12-28T09:00:00Z'};
const row={stage:COMPLETION_STAGE,target_user_id:'companion'};
test('completion grace boundary and recipient',()=>{
 assert.equal(eligibleReminder(b,row,now),true);
 assert.equal(eligibleReminder(b,row,now-1),false);
 assert.equal(eligibleReminder(b,{...row,target_user_id:'customer'},now),false);
 for(const status of ['completed','cancelled','pending','declined'])assert.equal(eligibleReminder({...b,status},row,now),false);
 assert.equal(eligibleReminder(b,row,now+24*3600000),false);
 assert.match(reminderMessage(COMPLETION_STAGE).body,/only if it actually took place/);
});
test('pending reminder behaviour remains unchanged',()=>{
 const pending={...b,status:'pending',requested_for:'2026-12-28T13:00:00Z'};
 assert.equal(eligibleReminder(pending,{...row,stage:1},now),true);
 assert.equal(eligibleReminder(pending,{...row,stage:1},now+3600000),false);
 assert.match(reminderMessage(1).title,/Pending/);
});
