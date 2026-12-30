// YYYY-MM-DD dates rather than local timestamps. India has no daylight saving.
export function indiaDay(now=Date.now()){
 return new Date(now+19800000).toISOString().slice(0,10);
}
export function ageOn(value,today){
 if(!/^\d{4}-\d\d-\d\d$/.test(value)||value<'1900-01-01'||value>today)return null;
 const d=new Date(value+'T00:00:00Z');
 if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==value)return null;
 return Number(today.slice(0,4))-Number(value.slice(0,4))-Number(today.slice(5)<value.slice(5));
}
