// Read-only presentation helpers. Never infer activity from missing records.
const dayMs=86400000;
function istDay(value){const t=Date.parse(value);return Number.isFinite(t)?new Date(t+19800000).toISOString().slice(0,10):null;}
export function activityWeek(entry,now=new Date().toISOString()){
 const start=istDay(entry.joined_at),today=istDay(now);
 if(!start||!today)return [];
 const byDay=new Map((entry.days||[]).map(d=>[d.day,d]));
 return Array.from({length:7},(_,i)=>{
  const date=new Date(Date.parse(start+'T00:00:00Z')+i*dayMs).toISOString().slice(0,10);
  const record=byDay.get(date);
  return {date,day:i+1,state:record?'recorded':date>today?'upcoming':date===today?'not-yet':'not-recorded',seconds:record?Math.max(0,Number(record.seconds)||0):null};
 });
}
export function groupInvitations(rows){
 const groups=new Map();
 for(const e of rows){
  const key=e.referrer_id||'unknown:'+e.id;
  if(!groups.has(key))groups.set(key,{name:e.referrer_name||'Unknown',id:e.referrer_id||null,members:[]});
  groups.get(key).members.push(e);
 }
 return [...groups.values()].map(g=>{
  const members=[...g.members].sort((a,b)=>String(a.joined_at).localeCompare(String(b.joined_at)));
  const approved=members.filter(e=>e.status==='approved').length,pending=members.filter(e=>e.status==='pending').length;
  return {...g,members,approved,pending,rejected:members.filter(e=>e.status==='rejected').length,approvedReward:approved*25+(approved===3?25:0),pendingReward:pending*25,bonus:approved===3?25:0};
 });
}
