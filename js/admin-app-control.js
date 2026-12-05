// Versioned Android-only configuration. No server authorization is delegated to UI flags.
const defaults={top_companions:true,referral:true,nearby:true,ads:true,banner_title:'',banner_body:'',banner_color:'burgundy',champion_style:'glass',cta_color:'default',explore_cta:'Get to know',book_cta:'Book Now',contribution_headline:true,invite_tile:true,banner_style:'classic'};
const colors={default:'#6B2146',burgundy:'#6B2146',teal:'#175E59',slate:'#35465B',gold:'#805019'};
const styles={glass:'Glossy trophy',classic:'Classic trophy',crown:'Premium award',badge:'Medal badge'};
export function initAppControl(client){
 const root=document.getElementById('app-control-center');if(!root)return;
 root.hidden=false;
 const q=id=>root.querySelector('#'+id),scope=q('app-config-scope'),target=q('app-config-target'),status=q('app-config-status'),history=q('app-config-history');
 const keys=['top_companions','referral','nearby','ads','contribution_headline','invite_tile'];
 const fields=['banner_title','banner_body','banner_color','champion_style','cta_color','explore_cta','book_cta','banner_style'];
 const cols='id,target_user,config,created_at';
 let rows=[],loaded=false,loadedTarget=null,busy=false;
 function audience(){if(scope.value==='all')return null;const value=target.value.trim();if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value))throw Error('Enter the selected account user UUID.');return value.toLowerCase();}
 function setForm(c){c={...defaults,...c};for(const k of keys)q('app-config-'+k).checked=c[k];for(const k of fields)q('app-config-'+k).value=c[k];preview();}
 function form(){return Object.fromEntries([...keys.map(k=>[k,q('app-config-'+k).checked]),...fields.map(k=>[k,q('app-config-'+k).value.trim()])]);}
 function preview(){
  const c=form(),show=Boolean(c.banner_title||c.banner_body),banner=q('app-config-preview-banner');
  banner.hidden=!show;banner.style.background=c.banner_style==='festive'?'linear-gradient(135deg,'+(colors[c.banner_color]||colors.default)+',#6B2146)':(colors[c.banner_color]||colors.default);
  banner.style.border=c.banner_style==='festive'?'1px solid #D4AE62':'0';
  q('app-config-preview-title').textContent=c.banner_title;q('app-config-preview-body').textContent=c.banner_body;
  q('app-config-preview-champion').textContent=c.top_companions?(styles[c.champion_style]||styles.glass):'';
  q('app-config-preview-support').hidden=!c.contribution_headline;q('app-config-preview-invite').hidden=!c.invite_tile;
  for(const [id,k] of [['app-config-preview-explore','explore_cta'],['app-config-preview-book','book_cta']]){
   const el=q(id);el.textContent=c[k]||defaults[k];el.style.background=colors[c.cta_color]||colors.default;
  }
 }
 for(const k of [...keys,...fields]){q('app-config-'+k).addEventListener('input',preview);q('app-config-'+k).addEventListener('change',preview);}
 function validate(c){
  if(c===null)return true;
  for(const k of ['explore_cta','book_cta'])if(k in c&&(typeof c[k]!=='string'||!c[k].trim()||c[k].length>22||/[\x00-\x1f\x7f]/.test(c[k])))throw Error('Button labels must contain 1–22 characters without line breaks.');
  return true;
 }
 function lock(v){busy=v;for(const el of root.querySelectorAll('button'))el.disabled=v;scope.disabled=v;target.disabled=v;}
 function invalidate(){loaded=false;history.replaceChildren();target.hidden=scope.value==='all';status.textContent='Load this audience before publishing.';}
 async function load(){if(busy)return;lock(true);loaded=false;try{
   const a=audience();let query=client.from('app_config_versions').select(cols).order('id',{ascending:false}).limit(20);
   query=a?query.eq('target_user',a):query.is('target_user',null);
   const {data,error}=await query;if(error)throw error;rows=data||[];
   let config=rows[0]?.config;if(!config&&a){const g=await client.from('app_config_versions').select('config').is('target_user',null).order('id',{ascending:false}).limit(1).maybeSingle();if(g.error)throw g.error;config=g.data?.config;}
   setForm(config);loadedTarget=a;loaded=true;history.replaceChildren();
   for(const row of rows){const opt=document.createElement('option');opt.value=String(row.id);opt.textContent='Version '+row.id+' · '+new Date(row.created_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+(row.config===null?' · inherit global':'');history.append(opt);}
   status.textContent='Loaded '+(a?'selected account':'all users')+' · '+(rows[0]?'version '+rows[0].id:'no override');
 }catch(e){status.textContent=e.message||'Could not load configuration.';}finally{lock(false);}}
 async function publish(config){if(busy||!loaded)return;let a;try{a=audience();if(a!==loadedTarget)throw Error('Load the selected audience first.');}catch(e){status.textContent=e.message;return;}
 try{validate(config);}catch(e){status.textContent=e.message;return;}
 if(!window.confirm('Publish to '+(a?'this selected account':'ALL compatible Android users')+'?'))return;
 lock(true);try{const {error}=await client.from('app_config_versions').insert({target_user:a,config});if(error)throw error;status.textContent='Published.';}catch(e){status.textContent=e.message||'Publish failed.';lock(false);return;}lock(false);await load();}
 scope.addEventListener('change',invalidate);target.addEventListener('input',invalidate);
 q('app-config-load').addEventListener('click',load);
 q('app-config-publish').addEventListener('click',()=>publish(form()));
 q('app-config-restore').addEventListener('click',()=>{const row=rows.find(r=>String(r.id)===history.value);if(row)void publish(row.config);});
 q('app-config-reset').addEventListener('click',()=>{if(scope.value==='test')void publish(null);else status.textContent='Clear override is for selected accounts only.';});
 invalidate();void load();
}
