import test from 'node:test';
import assert from 'node:assert/strict';
import {isBookingExpired,effectiveBookingStatus,bookingForDisplay,nextBookingDeadline,isAwaitingCompletion} from '../js/booking-expiry.js';
const time=Date.parse('2026-12-28T11:30:00Z');
const pending={status:'pending',requested_for:'2026-12-28T17:00:00+05:30',duration_minutes:60};
test('pending expires exactly at schedule, accepted and other statuses unchanged',()=>{
 assert.equal(isBookingExpired(pending,time-1),false);assert.equal(isBookingExpired(pending,time),true);
 assert.equal(effectiveBookingStatus(pending,time),'expired');
 assert.equal(bookingForDisplay(pending,time).status,'expired');assert.equal(pending.status,'pending');
 for(const status of ['accepted','cancelled','declined','completed'])assert.equal(effectiveBookingStatus({...pending,status},time),status);
 assert.equal(nextBookingDeadline([pending],time-1),time);assert.equal(nextBookingDeadline([pending],time),null);
 assert.equal(isBookingExpired({status:'pending',requested_for:null},time),false);
});
test('accepted awaiting completion never becomes expired',()=>{
 const accepted={...pending,status:'accepted'};
 assert.equal(isAwaitingCompletion(accepted,time+3599999),false);
 assert.equal(isAwaitingCompletion(accepted,time+3600000),true);
 assert.equal(effectiveBookingStatus(accepted,time+86400000),'accepted');
});
