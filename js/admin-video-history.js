// Owner-only RPC returns metadata, never media or connection signaling.
export async function initVideoHistory(client){
 const p=document.getElementById('admin-video-history'),body=document.getElementById('admin-video-rows'),status=document.getElementById('admin-video-status'),button=document.getElementById('admin-video-refresh');
 if(!p||!body||!button)return;
 let running=false,loaded=false;
 async function refresh(){
  if(running)return;running=true;button.disabled=true;
  try{
   const {data,error}=await client.rpc('booking_video_admin_history');
   if(error||!Array.isArray(data))throw Error('Call activity unavailable');
   const rows=data.map(r=>{const tr=document.createElement('tr');const d=Math.max(0,Math.min(300,Number(r.duration_seconds)||0));const fields=[['Caller',r.caller],['Receiver',r.receiver],['Booking ID',r.booking_id],['Time',new Date(r.created_at).toLocaleString('en-IN')],['Status',r.status],['Duration',Math.floor(d/60)+':'+String(d%60).padStart(2,'0')]];for(const [label,text] of fields){const td=document.createElement('td');td.dataset.label=label;td.textContent=text??'—';tr.append(td);}return tr;});
   body.replaceChildren(...rows);status.textContent=rows.length?'Latest '+rows.length+' calls · No recordings.':'No video calls yet.';p.hidden=false;loaded=true;
  }catch{if(loaded)status.textContent='Could not refresh call activity.';}
  finally{running=false;button.disabled=false;}
 }
 button.onclick=()=>void refresh();
 await refresh();
}
