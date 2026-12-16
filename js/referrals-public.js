// Public rewards use server-calculated balances; preview controls are never mounted here.
const rupees=value=>'₹'+(Number(value)||0).toLocaleString('en-IN');
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const paths={wallet:'M20 8V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1H5a2 2 0 0 1 0-4M21 12h-5a2 2 0 0 0 0 4h5',person:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M3 21v-2a6 6 0 0 1 6-6h3m6-2v8m-4-4h8',gift:'M3 8h18v4H3zM5 12v9h14v-9M12 8v13M12 8C3 8 5 0 9 4l3 4C21 8 19 0 15 4z',lock:'M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4',check:'m5 12 4 4 10-10',copy:'M8 8h12v13H8zM16 8V3H3v13h5',share:'M12 16V3m-5 5 5-5 5 5M5 12H3v9h18v-9h-2',refresh:'M20 11a8 8 0 1 0-2 6M20 4v7h-7',shield:'M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6zM8 12l3 3 5-6',users:'M16 21v-3a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v3M16 13a5 5 0 0 1 6 5v3M13 5a4 4 0 1 1-8 0 4 4 0 0 1 8 0M17 2a4 4 0 0 1 0 8'};
function icon(key){const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),p=document.createElementNS(ns,'path');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');svg.setAttribute('focusable','false');p.setAttribute('d',paths[key]);svg.append(p);return svg;}
function button(text,handler,symbol,cls='ref-button'){const n=el('button',undefined,cls);n.type='button';if(symbol)n.append(icon(symbol));n.append(el('span',text));n.onclick=handler;return n;}
function panel(title,symbol){const p=el('section',undefined,'ref-panel rp-panel');const h=el('h2',undefined,'rp-heading');if(symbol)h.append(icon(symbol));h.append(el('span',title));p.append(h);return p;}
function amount(label,value,cls){const n=el('div',undefined,cls);n.append(el('small',label),el('strong',value));return n;}
function line(label,value,status){const n=el('div',undefined,'rp-record');n.append(el('strong',label),el('span',value,'ref-actual-status'));if(status)n.lastChild.dataset.status=status;return n;}
function empty(symbol,title,copy){const n=el('div',undefined,'rp-empty');n.append(icon(symbol),el('strong',title));if(copy)n.append(el('small',copy));return n;}
export function renderPublicRewards(root,client,data,refresh){
 root.replaceChildren();root.hidden=false;
 const entries=Array.isArray(data.referrals)?data.referrals:[],records=Array.isArray(data.payouts)?data.payouts:[];
 const approved=Math.max(0,Math.min(3,Number(data.approved)||0));
 const hero=el('section',undefined,'ref-hero rp-hero');
 const eligibilityLabel=el('div',undefined,'rp-female-label');eligibilityLabel.append(icon('person'),el('span','Female Members Only'));hero.append(eligibilityLabel);
 const main=el('div',undefined,'ref-simple-hero'),copy=el('div');
 copy.append(el('small','FRIENDSHIP REWARDS','rp-kicker'),el('p','Earn up to','ref-up-to'),el('h2','₹100','ref-reward-amount'));
 main.append(copy);
 // Reuse the original premium golden gift artwork, not the demo UI or controls.
 const gift=document.querySelector('#ref-content .ref-gold-gift')?.cloneNode(true);if(gift)main.append(gift);
 const breakdown=el('div',undefined,'rp-breakdown');breakdown.append(amount('Per approved friend','₹25'),amount('Completion bonus','+ ₹25'));
 hero.append(main,el('p','Invite your female friends. Make connections. Get rewarded.','rp-tagline'),breakdown);root.append(hero);
 const eligibility=panel('Who can participate?','shield'),requirements=el('ul',undefined,'rp-eligibility');
 for(const text of ['Female members aged 18+','Become a Companion or Both','Published and eligible companion profile']){const item=el('li');item.append(icon('check'),el('span',text));requirements.append(item);}
 eligibility.append(requirements);root.append(eligibility);
 const wallet=panel('My Rewards','wallet'),balances=el('div',undefined,'rp-balances');
 balances.append(amount('Total earned',rupees(data.earned)),amount('Available balance',rupees(data.available),'rp-available'));wallet.append(balances);
 const minimum=Math.max(25,Number(data.minimum)||25);
 const form=el('form',undefined,'rp-form');form.hidden=true;
 const name=el('input');name.id='real-ref-name';name.autocomplete='name';name.required=true;name.minLength=2;name.maxLength=100;
 const upi=el('input');upi.id='real-ref-upi';upi.required=true;upi.maxLength=120;upi.pattern='[A-Za-z0-9._\\-]+@[A-Za-z0-9.\\-]+';upi.autocapitalize='off';upi.spellcheck=false;
 const nameLabel=el('label','Account holder name');nameLabel.htmlFor=name.id;const upiLabel=el('label','UPI ID');upiLabel.htmlFor=upi.id;
 const submit=el('button','Request Withdrawal','ref-button');submit.type='submit';
 const feedback=el('p',undefined,'rp-feedback');feedback.setAttribute('role','status');
 const open=button('Withdraw Rewards',()=>{form.hidden=!form.hidden;open.setAttribute('aria-expanded',String(!form.hidden));if(!form.hidden)name.focus();},'wallet');
 form.id='real-ref-withdraw-form';open.setAttribute('aria-controls',form.id);open.setAttribute('aria-expanded','false');open.disabled=!(Number(data.available)>=minimum);
 form.append(nameLabel,name,upiLabel,upi,el('p','Paid manually after review. Never share your UPI PIN.','ref-muted'),submit,feedback);
 const payoutStatus=el('p',undefined,'rp-feedback');payoutStatus.setAttribute('role','status');
 wallet.append(open,el('small','Minimum withdrawal '+rupees(minimum)+' · UPI','rp-hint'),form,payoutStatus);
 let sending=false;form.onsubmit=async event=>{event.preventDefault();if(sending||open.disabled)return;sending=true;submit.disabled=true;open.disabled=true;try{
  const result=await client.rpc('sathivo_referral_request_payout',{p_name:name.value.trim(),p_upi:upi.value.trim()});
  if(result.error||!result.data)throw new Error('Request failed');
  name.value='';upi.value='';form.hidden=true;open.setAttribute('aria-expanded','false');payoutStatus.textContent='Withdrawal requested. Awaiting manual payment.';
  await refresh();
 }catch{feedback.textContent='Unable to confirm request. Refresh your withdrawal history before retrying.';payoutStatus.textContent=feedback.textContent;}finally{sending=false;submit.disabled=false;}};
 const history=el('details',undefined,'rp-history');history.append(el('summary','Withdrawal History'));
 if(!records.length)history.append(el('p','No withdrawals yet.','ref-muted'));
 for(const row of records){const item=line(rupees(row.amount),String(row.status||'Pending'),row.status);history.append(item);}
 wallet.append(history);root.append(wallet);
 const journey=panel('Your Invitations');const count=el('p',approved+'/3 approved','rp-count');journey.append(count);
 const slots=el('div',undefined,'ref-friend-slots');
 for(let i=0;i<3;i++){const row=entries[i],state=row?.status||'empty',slot=el('div',undefined,'ref-friend-slot');slot.dataset.state=state;const badge=el('span',undefined,'ref-slot-icon');badge.append(icon(state==='approved'?'check':'person'));slot.append(badge,el('strong','Friend '+(i+1)),el('strong',state==='rejected'?'₹0':'₹25','ref-slot-reward'),el('small',state==='approved'?'Approved':state==='rejected'?'Not approved':row?'Under review':'Invite'));slots.append(slot);}
 const progress=el('progress');progress.max=3;progress.value=approved;progress.setAttribute('aria-label','Approved referrals out of three');
 const bonus=el('div',undefined,'ref-simple-bonus');bonus.dataset.earned=String(approved===3);const bonusCopy=el('div');bonusCopy.append(el('strong','Extra ₹25 bonus'),el('small',approved===3?'All 3 referrals approved':'Complete all 3 referrals'));bonus.append(icon('gift'),bonusCopy,icon(approved===3?'check':'lock'));journey.append(slots,progress,bonus);root.append(journey);
 const invite=panel('Share your invitation'),link=new URL('referral-join.html',location.href);
 if(data.can_invite===true&&/^[A-F0-9]{32}$/.test(data.code||'')){
  link.searchParams.set('ref',data.code);
  const input=el('input');input.readOnly=true;input.value=link.href;input.setAttribute('aria-label','Your referral invitation link');
  const notice=el('p',undefined,'rp-feedback');notice.setAttribute('role','status');
  async function copyLink(){try{await navigator.clipboard.writeText(link.href);notice.textContent='Invite link copied.';}catch{input.focus();input.select();notice.textContent='Select and copy your invite link.';}}
  const copyButton=button('Copy',copyLink,'copy','ref-icon-button rp-copy');copyButton.setAttribute('aria-label','Copy referral link');
  const linkRow=el('div',undefined,'ref-link-row');linkRow.append(input,copyButton);
  invite.append(linkRow,button('Invite Friends',async()=>{try{if(navigator.share)await navigator.share({title:'Join Sathivo',text:'Join Sathivo as a companion',url:link.href});else await copyLink();}catch(e){if(e?.name!=='AbortError')await copyLink();}},'share'),notice);
 }else invite.append(el('p','Invitations are currently unavailable.','ref-muted'));
 root.append(invite);
 const referrals=panel('My Referrals');const heading=referrals.firstChild;const reload=button('Refresh',async()=>{reload.disabled=true;try{await refresh();}catch{reload.disabled=false;status.textContent='Could not refresh. Please try again.';}},'refresh','ref-refresh rp-refresh');reload.setAttribute('aria-label','Refresh referral progress');heading.append(reload);
 const status=el('p',undefined,'rp-feedback');status.setAttribute('role','status');
 if(!entries.length)referrals.append(empty('users','No referrals yet','Invite your first friend to get started.'));
 for(const [i,row] of entries.entries())referrals.append(line('Friend '+(i+1),row.status==='approved'?'Approved':row.status==='rejected'?'Not approved':'Under review',row.status));
 referrals.append(status);root.append(referrals);
 const rules=el('details',undefined,'ref-panel rp-panel rp-rules');rules.append(el('summary','How it works'),el('p','Invite up to 3 new female friends aged 18+. Each must choose Become a Companion or Both, publish a profile with a rate and record 7 active days. Rewards require manual approval.'));root.append(rules);
 const footer=el('p',undefined,'rp-footer');footer.append(icon('shield'),el('span','Secure rewards · Manual verification'));root.append(footer);
}
