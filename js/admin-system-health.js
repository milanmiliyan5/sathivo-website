// Owner-only read; no browser polling, writes, personal data, or raw errors.
const $=id=>document.getElementById(id);
const nf=new Intl.NumberFormat('en-IN');
const fmt=new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'});
const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
export function countText(value){
 return typeof value==='number'&&Number.isSafeInteger(value)&&value>=0?nf.format(value):'—';
}
function timeText(value){
 if(typeof value!=='string')return '—';
 const date=new Date(value);return Number.isNaN(date.getTime())?'—':fmt.format(date);
}
export function probeStatus(state){
 return ({ok:'Healthy',failed:'Failed',no_response:'No response',stale:'Stale',pending:'Awaiting check'})[state]||'Unknown';
}
function card(label,value,note){
 const a=node('article',undefined,'metric-card');
 a.append(node('span',label),node('strong',value),node('small',note));
 return a;
}
export function dispatchStatus(last){
 if(!last)return 'Awaiting first response';
 if(last.result==='ok')return 'HTTP accepted';
 if(last.result==='failed')return 'HTTP failed';
 if(last.result==='no_response')return 'No response';
 if(last.result==='dispatch_error')return 'Dispatch failed';
 return 'Unknown';
}
export function requestDeliveryCards(report){
 const rows=report?.channels;
 const reminders=report?.pending_reminders;
 const cards=['web','android'].map(channel=>{
  const label=channel==='web'?'Web · new requests':'Android · new requests';
  const group=Array.isArray(rows)?rows.filter(r=>r?.channel===channel):[];
  if(!group.length)return [label,'—',Array.isArray(rows)?'No recorded outcomes':'Summary unavailable'];
  const count=(outcome,phase='initial')=>{
   const matches=group.filter(r=>r.phase===phase&&r.outcome===outcome);
   if(matches.some(r=>countText(r.n)==='—'))return '—';
   return countText(matches.reduce((sum,r)=>sum+r.n,0));
  };
  const accepted=group.some(r=>r.phase==='initial')?count('sent')+' accepted':'—';
  const retry=group.some(r=>r.phase==='retry')?[
   'Retries scheduled '+count('scheduled','retry'),'Retry accepted '+count('sent','retry'),
   'Retry failed '+count('failed','retry'),'Retry unknown '+count('unknown','retry'),
   'Retry skipped '+count('skipped','retry'),'Retry invalid '+count('invalid','retry')
  ]:[];
  return [label,accepted,[
   'No device '+count('no_device'),'Invalid '+count('invalid'),'Failed '+count('failed'),
   'Unknown '+count('unknown'),'Skipped '+count('skipped'),
   ...retry
  ].join(' · ')];
 });
 cards.push(['Pending request reminders',reminders?countText(reminders.with_acceptance)+' / '+countText(reminders.bookings):'—',
  reminders?'Bookings with a push accepted out of bookings with reminders created · Email due events '+countText(reminders.email_due):'Summary unavailable']);
 return cards;
}
export function notificationMonitoringCards(data){
 const cards=[];
 const push=Array.isArray(data.booking_push_outcomes)?data.booking_push_outcomes:[];
 if(push.length){
  const sum=(phase,outcomes,channel)=>push.filter(x=>x.phase===phase&&outcomes.includes(x.outcome)&&(!channel||x.channel===channel)).reduce((total,x)=>total+(Number.isSafeInteger(x.n)&&x.n>=0?x.n:0),0);
  const split=(phase,outcomes)=>'Web '+countText(sum(phase,outcomes,'web'))+' · Android '+countText(sum(phase,outcomes,'android'));
  cards.push(
   ['Push accepted by provider',countText(sum('initial',['sent'])),split('initial',['sent'])+' · not device receipt'],
   ['Push rejected / unknown',countText(sum('initial',['failed','unknown'])),split('initial',['failed','unknown'])+' · initial attempts'],
   ['Invalid devices',countText(sum('initial',['invalid'])),split('initial',['invalid'])+' · invalid subscriptions/tokens'],
   ['No registered device',countText(sum('initial',['no_device'])),split('initial',['no_device'])+' · not a provider failure'],
   ['Push retries recovered',countText(sum('retry',['sent'])),'Scheduled '+countText(sum('retry',['scheduled']))+' · rejected/unknown '+countText(sum('retry',['failed','unknown']))]
  );
 }else cards.push(['Booking / chat push outcomes','—','No new delivery metrics recorded']);
 const d=data.reminder_dispatch;
 if(!d||!d.events||!d.http_24h){
  cards.push(['Reminder monitoring','—','Summary unavailable']);
  return cards;
 }
 const h=d.http_24h,e=d.events,l=d.last;
 const note=[l?.http_status!=null?'HTTP '+countText(l.http_status):null,l?.completed_at?'Last response '+timeText(l.completed_at)+' IST':null,'Awaiting response '+countText(d.http_pending)].filter(Boolean).join(' · ');
 cards.push(
  ['Reminder scheduler',dispatchStatus(l),note],
  ['Reminder HTTP failures',h.total>0?countText(h.failed):'—',h.total>0?'Of '+countText(h.total)+' tracked requests · collected every 5 min':'No dispatches tracked yet'],
  ['Reminders waiting',countText(e.waiting),'Eligible to send · processing '+countText(e.processing)],
  ['Reminders unfinished',countText(e.unfinished),'Claimed more than 5 min ago'],
  ['Older unclaimed reminders',countText(e.aged_unclaimed),'Not replayed · may be expired or ineligible'],
  ['Reminders processed',countText(e.processed),'Of '+countText(e.created)+' created · Web accepted '+countText(e.web_accepted)+' · Android accepted '+countText(e.android_accepted)]
 );
 return cards;
}
const probes={website:'Website',auth:'Auth service',data_api:'Data API / database'};
function render(data){
 if(!data||!Array.isArray(data.probes)||!Array.isArray(data.jobs)||!data.notifications||timeText(data.generated_at)==='—')throw Error('Invalid health response');
 const serviceCards=Object.keys(probes).map(key=>{
  const p=data.probes.find(item=>item.probe===key)||{};
  const notes=[p.checked_at?'Checked '+timeText(p.checked_at)+' IST':'No completed check',
   p.http_status!=null?'HTTP '+countText(p.http_status):null,
   p.elapsed_ms!=null?'Last '+countText(p.elapsed_ms)+' ms':null,
   '24h: '+countText(p.failed)+' failed / '+countText(p.samples),
   p.p95_ms!=null?'Probe p95 '+countText(p.p95_ms)+' ms':'Probe p95 pending'].filter(Boolean);
  return card(probes[key],probeStatus(p.state),notes.join(' · '));
 });
 $('health-probes').replaceChildren(...serviceCards);
 const rows=data.jobs.map(job=>{
  const tr=node('tr');
  const states={succeeded:'Succeeded',failed:'Failed',running:'Running',starting:'Starting',connecting:'Connecting',sending:'Sending'};
  const values=[String(job.name||'Unknown').replace(/^sathivo-/,''),job.active===false?'Disabled':states[job.last_status]||(job.last_run?'Unknown':'Awaiting first run'),timeText(job.last_run),countText(job.completed),countText(job.failed)];
  ['Job','Status','Last run (IST)','Completed','Failed'].forEach((label,i)=>{
   const cell=node('td',values[i]);cell.dataset.label=label;tr.append(cell);
  });
  return tr;
 });
 $('health-jobs').replaceChildren(...rows);
 const n=data.notifications;
 $('health-events').replaceChildren(
  card('Bookings recorded',countText(data.bookings_recorded),'Created booking records; not failure rate'),
  card('Extra web push sent',countText(n.extra_web_push_sent),'Recorded by announcement sender'),
  card('Extra web push failed',countText(n.extra_web_push_failed),'Recorded by announcement sender'),
  card('Booking emails marked sent',countText(n.booking_emails_marked_sent),'Of '+countText(n.booking_emails_recorded)+' recorded')
 );
 $('health-request-delivery').replaceChildren(...requestDeliveryCards(data.request_delivery).map(args=>card(...args)));
 $('health-notification-events').replaceChildren(...notificationMonitoringCards(data).map(args=>card(...args)));
 const allowed=['sent','failed','disabled','skipped','pending','queued','error','unknown'];
 const statuses=n.reminder_email_statuses&&typeof n.reminder_email_statuses==='object'?n.reminder_email_statuses:{};
 const statusPairs=allowed.filter(k=>Object.hasOwn(statuses,k)).map(k=>k+': '+countText(statuses[k]));
 if(Object.keys(statuses).some(k=>!allowed.includes(k)))statusPairs.push('other outcomes recorded');
 $('health-reminder-statuses').textContent='Booking reminder email outcomes: '+(statusPairs.join(' · ')||'No recorded outcomes');
 $('health-data').hidden=false;
 $('health-status').textContent='Updated '+timeText(data.generated_at)+' IST · Checks run independently of this page.';
}
export async function loadSystemHealth(client){
 $('health-status').textContent='Loading health checks…';
 $('health-data').hidden=true;
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),8000);
 try{
  const {data,error}=await client.rpc('owner_system_health').abortSignal(controller.signal);
  if(error)throw error;
  render(data);return true;
 }catch{
  $('health-status').textContent='Health summary unavailable. Refresh All to retry. A missing summary is not a healthy result.';
  return false;
 }finally{clearTimeout(timeout);}
}
