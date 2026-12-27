// In-memory, page-scoped snapshots. No persistent cache or background polling.
export function createAdminSectionLoader(loaders,onState=()=>{}){
 const ready=new Set(),pending=new Map();
 return {
  ready:key=>ready.has(key),
  request(key,{force=false}={}){
   if(!Object.hasOwn(loaders,key))return Promise.resolve(false);
   if(pending.has(key))return pending.get(key);
   if(!force&&ready.has(key))return Promise.resolve(true);
   ready.delete(key);
   onState(key,'loading');
   const request=Promise.resolve().then(()=>loaders[key]()).then(result=>{
    if(result===false){onState(key,'error');return false;}
    ready.add(key);onState(key,'ready');return true;
   }).catch(error=>{onState(key,'error',error);return false;}).finally(()=>pending.delete(key));
   pending.set(key,request);
   return request;
  }
 };
}
export const sectionDataset=Object.freeze({
 'users-section':'users','bookings-section':'bookings','support-section':'supports',
 'feedback-section':'supports','reports-section':'reports','listings-section':'listings',
 'deletions-section':'deletions','official-inbox-section':'inbox','referrals-section':'referrals',
 'contributions-section':'contributions','founder-section':'founder','health-section':'health'
});
