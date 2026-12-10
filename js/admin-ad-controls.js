// Independent global advertisement policy. RLS enforces owner-only writes.
export const adControlKeys=["master_enabled","explore","requests","account","rankings","profile_back","chat_open","request_sent","profile_saved","booking_completed"];
export function validAdControls(row){
 return !!row&&Number.isSafeInteger(row.revision)&&row.revision>=0&&adControlKeys.every(k=>typeof row[k]==='boolean');
}
export const adReleaseHold=true;
export const allAdsOff=()=>Object.fromEntries(adControlKeys.map(k=>[k,false]));
export function initAdControls(client){
 const root=document.getElementById('founder-ad-controls');if(!root||root.dataset.bound)return;
 root.dataset.bound='true';root.hidden=false;
 const q=k=>root.querySelector('#ad-control-'+k),status=q('status');
 let loaded=null,busy=false;
 const columns=['revision',...adControlKeys].join(',');
 function lock(v){busy=v;for(const k of adControlKeys)q(k).disabled=adReleaseHold||v||!loaded;q('save').disabled=adReleaseHold||v||!loaded;q('load').disabled=v;q('stop').disabled=v;}
 function render(row){if(!validAdControls(row))throw Error('Invalid advertisement settings.');loaded=row;for(const k of adControlKeys)q(k).checked=row[k];status.textContent='Published master: '+(row.master_enabled?'ON (test build only)':'OFF')+' · revision '+row.revision+' · Advertising release hold: ON';}
 async function read(){const {data,error}=await client.from('app_ad_controls').select(columns).eq('id',true).single();if(error)throw error;if(!validAdControls(data))throw Error('Invalid advertisement settings.');return data;}
 async function write(patch,revision){const {data,error}=await client.from('app_ad_controls').update({...patch,revision:revision+1}).eq('id',true).eq('revision',revision).select(columns).maybeSingle();if(error)throw error;if(!validAdControls(data))throw Error('Settings changed or permission denied. Reload and try again.');return data;}
 async function run(work){if(busy)return;lock(true);try{await work();}catch(e){loaded=null;status.textContent=e.message||'Could not save advertisement settings.';}finally{lock(false);}}
 q('load').onclick=()=>void run(async()=>render(await read()));
 q('save').onclick=()=>{if(adReleaseHold||!loaded||busy||!window.confirm('Publish global advertisement settings? Live ads remain locked.'))return;const patch=Object.fromEntries(adControlKeys.map(k=>[k,q(k).checked]));void run(async()=>render(await write(patch,loaded.revision)));};
 q('stop').onclick=()=>{if(busy||!window.confirm('Disable all advertisements on compatible builds?'))return;void run(async()=>{const current=await read();render(await write(allAdsOff(),current.revision));});};
 lock(false);
}
