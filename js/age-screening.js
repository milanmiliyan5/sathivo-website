import {ageOn,indiaDay} from './age-date.js?v=20261230-2';
// One submission. Existing eligibility decisions are honored unchanged.
export async function requestNewProfileAge(client){
 const status=await client.rpc('sathivo_age_screening');
 if(status.error)throw Error('Could not check eligibility. Refresh to retry.');
 if(['eligible','legacy'].includes(status.data))return true;
 if(!['required','ineligible'].includes(status.data))throw Error('Could not check eligibility. Refresh to retry.');
 const make=(tag,text)=>{const el=document.createElement(tag);if(text)el.textContent=text;return el};
 const dialog=make('dialog');dialog.id='age-screening-dialog';dialog.setAttribute('aria-labelledby','age-screening-title');
 Object.assign(dialog.style,{width:'min(380px, calc(100vw - 32px))',maxHeight:'85dvh',boxSizing:'border-box',padding:'20px',border:'1px solid #d4bac7',borderRadius:'16px',background:'Canvas',color:'CanvasText',margin:'auto'});
 const title=make('h2','Date of birth');title.id='age-screening-title';
 const screen=make('form');screen.style.display='grid';screen.style.gap='10px';
 const date=make('input');date.id='age-screening-date';date.type='date';date.required=true;date.autocomplete='bday';date.setAttribute('aria-label','Date of birth');date.style.width='100%';date.style.boxSizing='border-box';date.style.minHeight='44px';
 date.min='1900-01-01';date.max=indiaDay();
 const note=make('small','We check that you are 18+ and save your date of birth privately. Contact support for corrections.');
 const count=make('output','');count.setAttribute('aria-live','polite');count.style.fontWeight='650';
 const label=make('label');label.className='st-age-check';
 label.style.cssText='display:flex;align-items:center;gap:9px;font-size:14px;line-height:1.4';
 const check=make('input');check.type='checkbox';check.checked=false;
 check.style.cssText='width:19px;height:19px;flex:none;accent-color:#6b2146';
 label.append(check,'Show my age on my public companion profile');
 const sync=()=>{
  const years=ageOn(date.value,indiaDay());
  count.textContent=years===null?'':'Your age: '+years;
  check.disabled=years===null||years<18;
  if(check.disabled)check.checked=false;
 };
 date.onchange=sync;date.oninput=sync;sync();
 const feedback=make('p');feedback.setAttribute('role','status');feedback.style.margin='0';
 const submit=make('button','Continue');submit.type='submit';submit.className='button button-primary';
 const back=make('a','Back to account');back.href='account.html#account';back.style.textAlign='center';
 screen.append(note,date,count,label,feedback,submit,back);dialog.append(title,screen);document.body.append(dialog);
 function denied(){
  title.textContent='Unable to continue';date.value='';for(const el of [date,note,submit,count,label])el.style.display='none';
  date.disabled=true;submit.disabled=true;feedback.textContent='You cannot continue. Contact support if this is a mistake.';
 }
 dialog.addEventListener('cancel',e=>e.preventDefault());dialog.showModal();
 if(status.data==='ineligible')denied();
 return new Promise(resolve=>{
  screen.addEventListener('submit',async e=>{
   e.preventDefault();if(submit.disabled||!date.value)return;
   submit.disabled=true;date.disabled=true;check.disabled=true;feedback.textContent='';
   try{
    const result=await client.rpc('web_age_onboard_v1',{p_birth_date:date.value,p_enabled:check.checked});
    if(result.error)throw Error('screening');
    if(['eligible','legacy'].includes(result.data)){date.value='';dialog.close();dialog.remove();resolve(true);return;}
    if(result.data==='ineligible'){denied();return;}
    feedback.textContent='Enter a valid date of birth.';
   }catch{feedback.textContent='Could not check eligibility. Try again.';}
   submit.disabled=false;date.disabled=false;sync();
  });
 });
}
