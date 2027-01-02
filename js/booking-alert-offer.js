import {enableDevicePush,subscriptionUsesCurrentKey} from './push-settings.js?v=20270102-booking-1';

// Checking eligibility must never request permission or create a subscription.
export async function offerBookingAlerts(box,userId){
 const key='sathivo.booking-alerts.later.'+userId;
 if(!userId||!window.Notification||!window.PushManager||!navigator.serviceWorker||Notification.permission==='denied')return;
 try{if(sessionStorage.getItem(key))return}catch{}
 if(Notification.permission==='granted'){
  const registration=await navigator.serviceWorker.getRegistration('./');
  const subscription=await registration?.pushManager.getSubscription();
  if(subscription&&subscriptionUsesCurrentKey(subscription))return;
 }
 if(box.dataset.offerFor!==userId)return;
 const enable=box.querySelector('[data-enable-alerts]');
 const later=box.querySelector('[data-later]');
 const note=box.querySelector('[role="status"]');
 note.textContent='Get booking requests and other Sathivo notifications on this browser.';
 enable.hidden=false;
 later.textContent='Not now';
 later.onclick=()=>{
  box.hidden=true;
  try{sessionStorage.setItem(key,'1')}catch{}
 };
 enable.onclick=async()=>{
  if(enable.disabled||box.dataset.offerFor!==userId)return;
  enable.disabled=later.disabled=true;
  try{
   await enableDevicePush(userId);
   note.textContent='Device notifications are on. Manage them in Account.';
   enable.hidden=true;
   later.textContent='Done';
  }catch{
   const blocked=Notification.permission==='denied';
   note.textContent=blocked?'Notifications are blocked. Allow them in browser settings to turn on alerts.':'Notifications are off. Try again or enable them later in Account.';
   enable.hidden=blocked;
   later.textContent=blocked?'Close':'Not now';
  }finally{
   enable.disabled=later.disabled=false;
   if(enable.hidden&&!box.hidden)later.focus({preventScroll:true});
  }
 };
 box.hidden=false;
}
