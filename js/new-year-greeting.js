// One India-time event. Only Home, Explore and Account include this module.
export const START=Date.parse('2027-01-01T00:00:00+05:30');
export const END=Date.parse('2027-01-02T00:00:00+05:30');
export const active=(now=Date.now())=>now>=START&&now<END;
const guest='sathivo.ny2027.guest';
const screenIsBusy='dialog[open],[aria-modal="true"],.incoming-video-alert,.sathivo-launch-screen,.mobile-header-menu[open],#directory-filters[open],form[aria-busy="true"],[data-updating="true"]';
export function canShow(doc,loc){
 if(!active()||doc.hidden||doc.fullscreenElement||!doc.hasFocus())return false;
 if(loc.hash&&loc.hash!=='#account')return false;
 if(loc.pathname.endsWith('/account.html')&&!doc.querySelector('[data-panel="account"]:not([hidden])'))return false;
 if(doc.documentElement.matches('.sathivo-entry-pending,.sathivo-policy-gate-open')||
    doc.body.matches('.modal-open,.auth-pending,[data-profile-saving]')||doc.querySelector(screenIsBusy))return false;
 return !doc.activeElement?.matches('input,textarea,select,[contenteditable],button[disabled]');
}

// Bursts decelerate as sparks fall. Paint a static final frame on reduced motion.
export function decorate(canvas){
 const ctx=canvas.getContext('2d');
 if(!ctx)return ()=>{};
 const width=canvas.clientWidth,height=canvas.clientHeight;
 const scale=Math.min(2,window.devicePixelRatio||1);
 canvas.width=Math.round(width*scale);canvas.height=Math.round(height*scale);
 ctx.scale(scale,scale);
 const gold=['#fff6d7','#ffd578','#ffb03e','#ffdf89','#f9bd63'];
 const bursts=[[-.01,.2,0],[.97,.25,.28],[.24,.01,1.1],[.72,.04,1.8],[.08,.15,2.7],[.94,.18,3.3]];
 const sparks=bursts.map(()=>Array.from({length:64},(_,i)=>({
  a:i*2.4,r:width*(.085+.155*Math.random()),c:gold[i%gold.length]
 })));
 const flecks=Array.from({length:54},(_,i)=>({
  x:(i%2?1:-1)*(.37+Math.random()*.13),y:Math.random(),speed:.12+Math.random()*.18,
  spin:1+Math.random()*4,c:gold[i%gold.length]
 }));
 function paint(t){
  ctx.clearRect(0,0,width,height);
  ctx.lineCap='round';
  bursts.forEach(([x,y,delay],k)=>{
   const age=t-delay;
   if(age<0||age>1.65)return;
   const r=1-Math.exp(-age*3.1);
   ctx.globalAlpha=Math.min(1,(1.65-age)*.86);
   for(const s of sparks[k]){
    const dx=Math.cos(s.a)*s.r,dy=Math.sin(s.a)*s.r;
    const px=width*x+dx*r,py=height*y+dy*r+18*age*age;
    ctx.strokeStyle=s.c;ctx.lineWidth=1.25;
    ctx.beginPath();ctx.moveTo(px,py);
    ctx.lineTo(px-dx*(1-r)*.48,py-dy*(1-r)*.48-4*age);ctx.stroke();
    ctx.fillStyle='#fff5d6';ctx.fillRect(px,py,1.7,1.7);
   }
  });
  for(const f of flecks){
   const spin=f.spin*t+f.y*10;
   ctx.globalAlpha=.8*Math.min(1,Math.max(0,5-t));
   ctx.save();ctx.translate(width*(.5+f.x)+Math.sin(spin)*6,height*((f.y+f.speed*t)%1));
   ctx.rotate(spin);ctx.fillStyle=f.c;ctx.fillRect(-1,-3,2.6,7*Math.cos(spin));ctx.restore();
  }
  ctx.globalAlpha=1;
 }
 paint(.62);
 if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)return ()=>{};
 let frame,previous=-40;
 const start=performance.now();
 function tick(now){
  const elapsed=now-start;
  if(elapsed>=5000){paint(.62);return;}
  if(elapsed-previous>=32){paint(.35+elapsed/1000);previous=elapsed;}
  frame=requestAnimationFrame(tick);
 }
 frame=requestAnimationFrame(tick);
 return ()=>cancelAnimationFrame(frame);
}

export function showGreeting(onExplore){
 const d=document.createElement('dialog');
 if(!d.showModal)return null;
 d.className='ny27';
 d.setAttribute('aria-labelledby','ny27-title');
 d.setAttribute('aria-describedby','ny27-wish ny27-thanks');
 d.innerHTML=`<div class="ny27-card">
 <canvas aria-hidden="true"></canvas>
 <button type="button" class="ny27-x" aria-label="Close greeting">×</button>
 <h2 class="ny27-heading" id="ny27-title">Happy<br>New Year <span class="ny27-year">2027</span></h2>
 <div class="ny27-rule" aria-hidden="true">✦</div>
 <p class="ny27-copy" id="ny27-wish">New beginnings, meaningful connections and beautiful memories await.</p>
 <p class="ny27-copy" id="ny27-thanks">Thank you for being a part of our journey.</p>
 <p class="ny27-team">Team Sathivo ♡</p>
 <button type="button" class="ny27-go">Let’s Explore 2027 <span aria-hidden="true">→</span></button>
 </div>`;
 const close=()=>{if(d.open)d.close();};
 d.querySelector('.ny27-x').onclick=close;
 d.querySelector('.ny27-go').onclick=()=>{close();onExplore();};
 d.addEventListener('click',event=>{if(event.target===d)close();});
 document.body.append(d);
 try{d.showModal();}catch{d.remove();return null;}
 let stop;
 const observer=new MutationObserver(()=>{
  if(document.querySelector('.incoming-video-alert,.sbi-dialog[open],.st-bio-notice[open]'))close();
 });
 observer.observe(document.body,{childList:true});
 d.addEventListener('close',()=>{observer.disconnect();stop?.();d.remove();},{once:true});
 try{stop=decorate(d.querySelector('canvas'));}catch{/* A greeting still works without canvas. */}
 return d;
}

function seen(key){
 try{if(localStorage.getItem(key)==='1')return true;}catch{}
 try{return sessionStorage.getItem(key)==='1';}catch{return false;}
}
function remember(key){
 try{localStorage.setItem(key,'1');}catch{}
 try{sessionStorage.setItem(key,'1');}catch{}
}
async function session(){
 const {getSathivoClient}=await import('./supabase-client.js?v=20261228-session-1');
 const client=await getSathivoClient();
 const {data,error}=await client.auth.getSession();
 if(error)throw error;
 return {client,userId:data.session?.user?.id};
}
export function startGreeting(readSession=session,open=showGreeting){
 let timer,dialog,done=false,paused=false,busy=false,claimed=null,errors=0;
 const clear=()=>{clearTimeout(timer);timer=undefined;};
 const close=()=>{if(dialog?.open)dialog.close();};
 function schedule(ms=0){
  clear();
  const now=Date.now();
  if(now>=END){close();return;}
  if(paused||document.hidden)return;
  if(now<START){
   timer=setTimeout(()=>schedule(),Math.min(2147483647,START-now));
  }else if(done){
   if(dialog?.open)timer=setTimeout(close,END-now);
  }else if(!busy){
   timer=setTimeout(attempt,Math.min(ms,END-now));
  }
 }
 function display(key){
  if(paused||!canShow(document,location))return;
  dialog=open(()=>{
   if(!location.pathname.endsWith('/companions.html'))location.assign('companions.html');
  });
  if(dialog){
   remember(key);done=true;
   dialog.addEventListener('close',()=>{clear();dialog=null;},{once:true});
  }
 }
 async function attempt(){
  if(paused||busy||done||!active()||document.hidden)return;
  if(!canShow(document,location)){schedule(3000);return;}
  busy=true;
  try{
   const {userId,client}=await readSession();
   if(paused||!canShow(document,location))return;
   if(!userId){
    if(location.pathname.endsWith('/account.html'))return;
    const once=()=>{
     if(seen(guest))done=true;
     else display(guest);
    };
    if(navigator.locks?.request)await navigator.locks.request(guest,once);
    else once();
    return;
   }
   const key='sathivo.ny2027.member.'+userId;
   if(seen(key)){done=true;return;}
   if(claimed!==key){
    const {data,error}=await client.rpc('claim_new_year_2027');
    if(error||data==null)throw Error('Greeting unavailable');
    if(data!==true){done=true;return;}
    claimed=key;
   }
   if(seen(guest)){remember(key);done=true;return;}
   display(key);
  }catch{errors++;}
  finally{
   busy=false;
   schedule(errors?Math.min(60000,2000*2**Math.min(5,errors)):2000);
  }
 }
 document.addEventListener('visibilitychange',()=>schedule(300));
 window.addEventListener('focus',()=>{if(!busy&&!done)schedule(300);});
 window.addEventListener('pagehide',()=>{paused=true;clear();close();});
 window.addEventListener('pageshow',e=>{if(e.persisted){paused=false;schedule(300);}});
 window.addEventListener('storage',e=>{if(e.key===guest&&e.newValue==='1'&&!claimed)close();});
 // An already open tab gets the midnight timer. A fresh visit allows time
 // for the entry splash, booking notices and safety checks to finish first.
 schedule(6000);
}
if(typeof document!=='undefined'&&typeof window!=='undefined'&&Date.now()<END)startGreeting();
