// Group by viewer-local calendar day, not elapsed 24-hour intervals.
export function localDayKey(date){
 return Number.isFinite(date.getTime())?[date.getFullYear(),date.getMonth()+1,date.getDate()].join('-'):'';
}
export function groupNotifications(rows,now=new Date()){
 const today=new Date(now.getFullYear(),now.getMonth(),now.getDate());
 const yesterday=new Date(today.getFullYear(),today.getMonth(),today.getDate()-1);
 const tomorrow=new Date(today.getFullYear(),today.getMonth(),today.getDate()+1);
 const groups=new Map();
 for(const row of rows){
  const date=typeof row.created_at==='string'&&row.created_at.trim()?new Date(row.created_at):new Date(NaN);
  const stamp=date.getTime();
  const label=stamp>=tomorrow.getTime()?'Scheduled':stamp>=today.getTime()?'Today':stamp>=yesterday.getTime()?'Yesterday':'Earlier';
  if(!groups.has(label))groups.set(label,[]);
  groups.get(label).push(row);
 }
 return Array.from(groups,([label,items])=>({label,items}));
}
