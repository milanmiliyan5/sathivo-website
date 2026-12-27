// Expiry is derived from the scheduled timestamp, never an update to a booking record.
export function isBookingExpired(booking,now=Date.now()){
 const deadline=Date.parse(booking?.requested_for??'');
 return booking?.status==='pending'&&Number.isFinite(deadline)&&deadline<=now;
}
export function effectiveBookingStatus(booking,now=Date.now()){
 return isBookingExpired(booking,now)?'expired':booking?.status;
}
export function bookingForDisplay(booking,now=Date.now()){
 return isBookingExpired(booking,now)?{...booking,status:'expired'}:booking;
}
export function nextBookingDeadline(bookings,now=Date.now()){
 let next=Infinity;
 for(const b of bookings||[]){const t=Date.parse(b?.requested_for??'');if(b?.status==='pending'&&Number.isFinite(t)&&t>now)next=Math.min(next,t);}
 return Number.isFinite(next)?next:null;
}
export function scheduleBookingDeadline(bookings,callback,now=Date.now()){
 const next=nextBookingDeadline(bookings,now);
 return next===null?null:setTimeout(callback,Math.min(2147483647,Math.max(1,next-now+10)));
}
export function isAwaitingCompletion(booking,now=Date.now()){
 const start=Date.parse(booking?.requested_for??''),duration=Number(booking?.duration_minutes);
 return booking?.status==='accepted'&&Number.isFinite(start)&&Number.isFinite(duration)&&duration>0&&start+duration*60000<=now;
}
