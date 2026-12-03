const shell=document.getElementById('support-headline');
const endpoint='https://ujutlzjsgbqtlisecpnh.supabase.co/functions/v1/sathivo-contribution-recognition';
if(shell){
 const link=shell.querySelector('.support-headline-link'),track=shell.querySelector('.support-headline-track'),pause=shell.querySelector('.support-headline-pause');
 pause.addEventListener('click',()=>{
  const paused=shell.classList.toggle('is-paused');
  pause.setAttribute('aria-pressed',String(paused));
  pause.setAttribute('aria-label',paused?'Resume contribution headline':'Pause contribution headline');
  pause.title=paused?'Resume headline':'Pause headline';pause.textContent=paused?'▶':'Ⅱ';
 });
 function set(items){
  const group=document.createElement('span');group.className='support-headline-set';
  for(const item of items){
   const span=document.createElement('span');span.className='support-headline-item';
   const name=document.createElement('span');name.textContent=item.name;
   const amount=document.createElement('strong');amount.className='support-headline-amount';amount.textContent='₹'+(item.amount_paise/100).toLocaleString('en-IN');
   span.append(name,amount);group.append(span);
  }
  const copy=group.cloneNode(true);copy.setAttribute('aria-hidden','true');
  track.replaceChildren(group,copy);shell.hidden=false;
  const width=group.getBoundingClientRect().width;
  shell.style.setProperty('--support-duration',Math.max(12,width/30)+'s');
 }
 const load=async()=>{
  try{
   const response=await fetch(endpoint,{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(12000)});
   if(!response.ok)return;
   const data=await response.json();
   const items=Array.isArray(data.items)?data.items.filter(i=>typeof i.name==='string'&&i.name.trim()&&Number.isSafeInteger(i.amount_paise)&&i.amount_paise>=1000&&i.amount_paise<=1000000).slice(0,5):[];
   if(items.length)set(items);
  }catch{/* A failed feed must not affect the Home page. */}
 };
 void load();
}
