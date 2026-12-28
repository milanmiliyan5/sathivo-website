// Shared with isolated unit tests; no I/O or credentials.
export const COMPLETION_STAGE=10;
const pending={title:"Pending booking reminder",body:"You have a pending booking request. Please review and respond if the request is still relevant."};
const completion={title:"Booking completion reminder",body:"Has your booked session ended? Please mark it complete only if it actually took place."};
export function reminderMessage(stage){return stage===COMPLETION_STAGE?completion:pending;}
export function eligibleReminder(booking,row,now=Date.now()){
 if(!booking||booking.companion_id!==row.target_user_id)return false;
 const start=Date.parse(booking.requested_for);
 if(!Number.isFinite(start))return false;
 if(row.stage===COMPLETION_STAGE){
  const duration=Number(booking.duration_minutes),end=start+duration*60000;
  return booking.status==="accepted"&&Number.isFinite(duration)&&duration>=30&&duration<=480&&end<=now-30*60000&&end>now-24*3600000;
 }
 const created=Date.parse(booking.created_at);
 return row.stage>=1&&row.stage<=9&&booking.status==="pending"&&start>now&&Number.isFinite(created)&&now-created<7*86400000;
}
