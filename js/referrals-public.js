// Real rewards use only server-calculated balances. The private simulator is separate.
const rupees=value=>'₹'+(Number(value)||0).toLocaleString('en-IN');
function el(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;}
function button(text,handler){const n=el('button',text,'ref-button');n.type='button';n.onclick=handler;return n;}
function line(label,value){const n=el('p');n.append(el('span',label+' · '),el('strong',value));return n;}
export function renderPublicRewards(root,client,data,refresh){
 root.replaceChildren();root.hidden=false;
 const hero=el('section',undefined,'ref-hero');hero.append(el('h2','Earn up to ₹100'),el('p','₹25 per approved referral + ₹25 after all 3 are approved.'));
 const link=new URL('referral-join.html',location.href);
 if(data.can_invite===true&&/^[A-F0-9]{32}$/.test(data.code||'')){
  link.searchParams.set('ref',data.code);
  const input=el('input');input.readOnly=true;input.value=link.href;input.setAttribute('aria-label','Your referral invitation link');
  const feedback=el('p');feedback.setAttribute('role','status');
  hero.append(input,button('Share Invite',async()=>{try{if(navigator.share)await navigator.share({title:'Join Sathivo',text:'Join Sathivo as a companion',url:link.href});else{await navigator.clipboard.writeText(link.href);feedback.textContent='Invite link copied.';}}catch{feedback.textContent='Select and copy your invite link.';}}),feedback);
 }else hero.append(el('p','Invitations are currently unavailable.'));
 root.append(hero);
 const wallet=el('section',undefined,'ref-panel');wallet.append(el('h2','My Rewards'),line('Earned',rupees(data.earned)),line('Available to withdraw',rupees(data.available)),line('Approved referrals',String(Number(data.approved)||0)+'/3'));
 const minimum=Math.max(25,Number(data.minimum)||25);
 const form=el('form');form.hidden=true;
 const name=el('input');name.id='real-ref-name';name.autocomplete='name';name.required=true;name.minLength=2;name.maxLength=100;
 const upi=el('input');upi.id='real-ref-upi';upi.required=true;upi.maxLength=120;upi.pattern='[A-Za-z0-9._\\-]+@[A-Za-z0-9.\\-]+';
 const nameLabel=el('label','Account holder name');nameLabel.htmlFor=name.id;const upiLabel=el('label','UPI ID');upiLabel.htmlFor=upi.id;
 const submit=el('button','Request Withdrawal','ref-button');submit.type='submit';
 const feedback=el('p');feedback.setAttribute('role','status');
 form.append(nameLabel,name,upiLabel,upi,el('p','Payment is reviewed and sent manually by Sathivo. Never share your UPI PIN.'),submit,feedback);
 const open=button('Withdraw Money',()=>{form.hidden=false;name.focus();});open.disabled=Number(data.available)<minimum;
 wallet.append(open,el('small','Minimum '+rupees(minimum)),form);
 let sending=false;form.onsubmit=async event=>{event.preventDefault();if(sending)return;sending=true;submit.disabled=true;try{
  const result=await client.rpc('sathivo_referral_request_payout',{p_name:name.value.trim(),p_upi:upi.value.trim()});
  if(result.error||!result.data)throw new Error('Request failed');
  name.value='';upi.value='';form.hidden=true;open.disabled=true;
  const status=el('p','Withdrawal requested. Awaiting manual payment.');status.setAttribute('role','status');wallet.append(status);
  await refresh();
 }catch{feedback.textContent='Unable to confirm request. Refresh your withdrawal history before retrying.';}finally{sending=false;submit.disabled=false;}};
 root.append(wallet);
 const referrals=el('section',undefined,'ref-panel');referrals.append(el('h2','My Referrals'));
 const entries=Array.isArray(data.referrals)?data.referrals:[];
 if(!entries.length)referrals.append(el('p','No referrals yet.'));
 for(const [i,row] of entries.entries())referrals.append(line('Friend '+(i+1),row.status==='approved'?'Approved':row.status==='rejected'?'Not approved':'Under review'));
 root.append(referrals);
 const payouts=el('section',undefined,'ref-panel');payouts.append(el('h2','Withdrawal History'));
 const records=Array.isArray(data.payouts)?data.payouts:[];
 if(!records.length)payouts.append(el('p','No withdrawals yet.'));
 for(const row of records)payouts.append(line(rupees(row.amount),String(row.status||'Pending')));
 root.append(payouts);
 const rules=el('section',undefined,'ref-panel');rules.append(el('h2','How it works'),el('p','Invite up to 3 new female friends aged 18+. Each must choose Become a Companion or Both, publish a profile with a rate and record 7 active days. Rewards require manual approval.'));
 root.append(rules,button('Refresh',()=>void refresh()));
}
