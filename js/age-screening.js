// First-time profile setup only. The server retains eligibility, not the birth date.
export async function requestNewProfileAge(client){
 const status=await client.rpc('sathivo_age_screening');
 if(status.error)throw Error('Could not check eligibility. Refresh to retry.');
 if(['eligible','legacy'].includes(status.data))return true;
 if(!['required','ineligible'].includes(status.data))throw Error('Could not check eligibility. Refresh to retry.');
 const make=(tag,text)=>{const el=document.createElement(tag);if(text)el.textContent=text;return el};
 const dialog=make('dialog');dialog.id='age-screening-dialog';dialog.setAttribute('aria-labelledby','age-screening-title');
 Object.assign(dialog.style,{width:'min(380px, calc(100vw - 32px))',maxHeight:'85dvh',boxSizing:'border-box',padding:'20px',border:'1px solid #d4bac7',borderRadius:'16px',background:'Canvas',color:'CanvasText',margin:'auto'});
 const title=make('h2','Age screening');title.id='age-screening-title';
 const screen=make('form');screen.style.display='grid';screen.style.gap='10px';
 const label=make('label','Date of birth');label.htmlFor='age-screening-date';
 const date=make('input');date.id='age-screening-date';date.type='date';date.required=true;date.autocomplete='bday';date.style.width='100%';date.style.boxSizing='border-box';date.style.minHeight='44px';
 const note=make('small','Your date of birth is private.');
 const feedback=make('p');feedback.setAttribute('role','status');feedback.style.margin='0';
 const submit=make('button','Continue');submit.type='submit';submit.className='button button-primary';
 const back=make('a','Back to account');back.href='account.html#account';back.style.textAlign='center';
 screen.append(label,date,note,feedback,submit,back);dialog.append(title,screen);document.body.append(dialog);
 function denied(){
  title.textContent='Unable to continue';date.value='';for(const el of [label,date,note,submit])el.style.display='none';
  date.disabled=true;submit.disabled=true;feedback.textContent='You cannot continue. Contact support if this is a mistake.';
 }
 dialog.addEventListener('cancel',e=>e.preventDefault());dialog.showModal();
 if(status.data==='ineligible')denied();
 return new Promise(resolve=>{
  screen.addEventListener('submit',async e=>{
   e.preventDefault();if(submit.disabled||!date.value)return;
   submit.disabled=true;date.disabled=true;feedback.textContent='';
   try{
    const result=await client.rpc('sathivo_age_screening',{p_birth_date:date.value});
    if(result.error)throw Error('screening');
    if(['eligible','legacy'].includes(result.data)){date.value='';dialog.close();dialog.remove();resolve(true);return;}
    if(result.data==='ineligible'){denied();return;}
    feedback.textContent='Enter a valid date of birth.';
   }catch{feedback.textContent='Could not check eligibility. Try again.';}
   submit.disabled=false;date.disabled=false;
  });
 });
}
