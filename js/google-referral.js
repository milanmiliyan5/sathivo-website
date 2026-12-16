// Same-tab, server-signed referral ticket. Never store OAuth tokens or user identity here.
const ticketKey='sathivo.google.referral.ticket.v1';
const ticketPattern=/^[A-F0-9]{32}\.[0-9]{16}\.[a-f0-9]{32}\.[a-f0-9]{64}$/;
export function clearGoogleReferral(storage){try{storage.removeItem(ticketKey)}catch{}}
export async function prepareGoogleReferral(client,storage,code){
 clearGoogleReferral(storage);
 if(!code)return 'none';
 if(!/^[A-F0-9]{32}$/.test(code))return 'closed';
 const {data,error}=await client.rpc('sathivo_referral_google_start',{p_code:code});
 if(error)throw Error('Could not check your invitation. Please try again.');
 if(data===null)return 'closed';
 if(typeof data!=='string'||!ticketPattern.test(data))throw Error('Could not verify your invitation. Please try again.');
 storage.setItem(ticketKey,data);
 return 'ready';
}
export async function captureGoogleReferral(client,storage){
 let ticket;
 try{ticket=storage.getItem(ticketKey)}catch{return 'none'}
 if(!ticket||!ticketPattern.test(ticket)){clearGoogleReferral(storage);return 'none'}
 try{
  const {data,error}=await client.rpc('sathivo_referral_google_capture',{p_ticket:ticket});
  if(error||typeof data!=='boolean')return 'retry';
  clearGoogleReferral(storage);
  return data?'captured':'not-eligible';
 }catch{return 'retry'}
}
