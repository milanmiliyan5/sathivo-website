import {getSathivoClient} from './supabase-client.js?v=20261228-session-1';
import {bindCustomAmountLimit,contributionPrefill} from './contribution-amount.js?v=20261120-app-prefill-1';
const $=id=>document.getElementById(id);
let client,allowed=false,busy=false,pendingId=null,receiptUserId=null,checkoutOpen=false,verifyInFlight=false,lastReceiptCheck=0;
const status=(s,success=false)=>{$('contribution-status').textContent=s;$('contribution-status').dataset.success=String(success)};
const api=async body=>{const {data,error}=await client.functions.invoke('sathivo-contribution-checkout',{body});if(error)throw Error('Contribution request unavailable. If a payment was attempted, check its status or contact support before retrying.');return data};
const amount=()=>{const a=document.querySelector('input[name=amount]:checked')?.value;return a==='custom'?Number($('custom-amount').value):Number(a)};
const validAmount=n=>Number.isInteger(n)&&n>=10&&n<=10000;
function syncPayButton(){
 const n=amount(),valid=validAmount(n);
 $('contribution-pay-label').textContent=busy?'Processing…':pendingId?'Payment pending':valid?'Contribute ₹'+n.toLocaleString('en-IN'):'Contribute';
 $('contribution-pay').disabled=!allowed||busy||!!pendingId||!valid;
}
const state=()=>{$('contribution-fieldset').disabled=!allowed||busy||!!pendingId;$('contribution-refresh').hidden=!pendingId||busy;syncPayButton()};
function sdk(){return new Promise((resolve,reject)=>{if(window.Razorpay)return resolve();const script=document.createElement('script');script.src='https://checkout.razorpay.com/v1/checkout.js';script.onload=resolve;script.onerror=reject;document.head.append(script)})}
function pendingKey(){return 'sathivo.contribution.pending.'+receiptUserId}
function remember(id){pendingId=id;try{if(receiptUserId){if(id)sessionStorage.setItem(pendingKey(),id);else sessionStorage.removeItem(pendingKey());}if(!id)sessionStorage.removeItem('sathivo.contribution.pending')}catch{}state()}
function displayReceipt(r){if(r.status==='captured'){try{localStorage.setItem('sathivo.support-headline.changed.v1',String(Date.now()));}catch{}status('Thank you! Your ₹'+(r.amount_paise/100)+' contribution is verified. ♡',true);remember(null);const dialog=$('contribution-thanks');$('contribution-thanks-amount').textContent='₹'+(r.amount_paise/100).toLocaleString('en-IN');if(dialog?.showModal&&!dialog.open)dialog.showModal()}else if(r.status==='refunded'||r.status==='partially_refunded'){status('Your contribution has a recorded refund. Contact Support for details.');remember(null)}else if(r.status==='failed'){status('Payment attempt failed. Check your bank before trying again.');remember(null)}else{status('Awaiting verified payment status. Do not pay again until you have checked the result.');state()}}
async function check(){if(!pendingId||busy||checkoutOpen||verifyInFlight)return;busy=true;lastReceiptCheck=Date.now();state();try{const id=pendingId;const r=await api({action:'receipt',id});if(pendingId!==id||verifyInFlight)return;if(receiptUserId){try{sessionStorage.setItem(pendingKey(),id);if(sessionStorage.getItem('sathivo.contribution.pending')===id)sessionStorage.removeItem('sathivo.contribution.pending')}catch{}}displayReceipt(r)}catch(e){if(!verifyInFlight)status(e.message)}finally{busy=verifyInFlight||checkoutOpen;state()}}
function recoverReceipt(){if(!document.hidden&&navigator.onLine!==false&&Date.now()-lastReceiptCheck>=5000)void check()}
window.addEventListener('online',recoverReceipt);
document.addEventListener('visibilitychange',recoverReceipt);
$('contribution-refresh').addEventListener('click',()=>void check());
bindCustomAmountLimit($('custom-amount'));
function syncCustomAmount(){
 const custom=document.querySelector('input[name=amount]:checked')?.value==='custom';
 $('custom-label').hidden=!custom;
 $('custom-amount').disabled=!custom;
 syncPayButton();
}
$('contribution-form').addEventListener('change',syncCustomAmount);
$('custom-amount').addEventListener('input',syncPayButton);
// Amount-only hint from the Android app; never authorizes checkout or consent.
const prefill=contributionPrefill(new URLSearchParams(location.search).get('amount'));
if(prefill!==null){
 const preset=[10,25,50,100,200].includes(prefill)?String(prefill):'custom';
 const radio=document.querySelector('input[name=amount][value="'+preset+'"]');
 if(radio){
  radio.checked=true;
  if(preset==='custom'){
   $('custom-amount').value=String(prefill);
   $('custom-amount').dispatchEvent(new Event('input'));
  }
 }
}
syncCustomAmount();
$('contribution-form').addEventListener('submit',async e=>{
 e.preventDefault();if(!allowed||busy||pendingId)return;
 const n=amount();if(!Number.isInteger(n)||n<10||n>10000){status('Enter a whole rupee amount from ₹10–₹10,000.');return}
 busy=true;state();status('Preparing secure checkout…');
 try{await sdk();const o=await api({action:'create',amount_paise:n*100});remember(o.id);
 const checkout=new window.Razorpay({key:o.key_id,amount:o.amount,currency:o.currency,order_id:o.order_id,name:'Sathivo',description:'Voluntary platform support',theme:{color:'#963b60'},handler:async r=>{if(verifyInFlight||pendingId!==o.id)return;checkoutOpen=false;verifyInFlight=true;busy=true;state();status('Verifying your payment…');try{displayReceipt(await api({action:'verify',id:o.id,payment_id:r.razorpay_payment_id,signature:r.razorpay_signature}))}catch(e){status(e.message)}finally{verifyInFlight=false;busy=false;state()}},modal:{ondismiss:()=>{checkoutOpen=false;if(verifyInFlight||pendingId!==o.id)return;busy=false;state();status('Checkout closed. Check payment status before making another contribution.')}}});
 checkout.on('payment.failed',()=>{if(!verifyInFlight&&pendingId===o.id)status('Payment attempt failed. Close checkout and check payment status before trying again.')});checkoutOpen=true;checkout.open();status('Complete your payment in Razorpay.');}
 catch(e){checkoutOpen=false;busy=false;state();status(e.message||'Could not open checkout.')}
});
async function init(){try{client=await getSathivoClient();const r=await api({action:'status'});const u=await client.auth.getUser();if(u.data.user){receiptUserId=u.data.user.id;try{pendingId=sessionStorage.getItem(pendingKey())||sessionStorage.getItem('sathivo.contribution.pending')}catch{}}
 allowed=!!r.enabled&&!!u.data.user;
 if(pendingId){await check();return}
 if(!r.enabled)status('Contributions are not open yet. Sathivo remains free to use.');
 else if(!u.data.user){status('Sign in to make an optional contribution.');$('contribution-login').hidden=false}
 else status('Choose an amount to continue.');state();
 }catch{status('Contributions are temporarily unavailable. Sathivo remains free to use.');state()}}
void init();