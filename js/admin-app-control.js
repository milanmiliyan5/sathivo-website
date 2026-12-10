// Versioned Android-only configuration. No server authorization is delegated to UI flags.
const studioOptions={"theme_preset":["original","rose","teal","winter"],"background_style":["solid","gradient"],"card_style":["original","soft","compact","gold"],"button_shape":["original","soft","pill"],"type_style":["original","compact","large"],"nav_style":["original","outline","filled"],"nav_color":["default","burgundy","teal","slate","gold"]}; 
const popupOptions={"popup_style":["classic","rose","winter","gold"],"popup_frequency":["once","daily","session"],"popup_action":["dismiss","support"],"popup_icon":["info","gift","sparkles","tree"],"splash_style":["original","rose","winter","gold"]}; 
const popupDefaults={popup_enabled:false,popup_id:'welcome',popup_title:'',popup_body:'',popup_style:'classic',popup_frequency:'once',popup_action:'dismiss',popup_icon:'info',splash_style:'original',splash_tagline:''};
export function validatePopupConfig(c){
 for(const [k,allowed] of Object.entries(popupOptions))if(k in c&&!allowed.includes(c[k]))throw Error('Invalid popup or splash option: '+k);
 if('popup_id' in c&&(typeof c.popup_id!=='string'||!/^[A-Za-z0-9_-]{1,40}$/.test(c.popup_id)))throw Error('Campaign ID must contain 1–40 letters, numbers, underscores or hyphens.');
 for(const [k,max] of Object.entries({popup_title:80,popup_body:320,splash_tagline:60}))if(k in c&&(typeof c[k]!=='string'||c[k].length>max))throw Error('Invalid or too long: '+k);
 if('popup_enabled' in c&&typeof c.popup_enabled!=='boolean')throw Error('Invalid popup setting.');
 if(c.popup_enabled===true&&(!c.popup_id||!c.popup_title?.trim()||!c.popup_body?.trim()))throw Error('An enabled popup requires campaign ID, title and message.');
 return true;
}
const scheduleDefaults={schedule_enabled:false,schedule_start:0,schedule_end:0,schedule_theme:'none',schedule_banner:false,schedule_popup:false,schedule_title:'',schedule_body:''};
const scheduleTimeKeys=['schedule_start','schedule_end'];
const scheduleBoolKeys=['schedule_enabled','schedule_banner','schedule_popup'];
const scheduleTextKeys=['schedule_theme','schedule_title','schedule_body'];
export function formatScheduleIST(seconds){
 if(!Number.isInteger(seconds)||seconds<=0||seconds>4102444800)return '';
 return new Date((seconds+19800)*1000).toISOString().slice(0,16);
}
export function parseScheduleIST(value){
 if(value==='')return 0;
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value))return NaN;
 const time=Date.parse(value+':00+05:30')/1000;
 return formatScheduleIST(time)===value?time:NaN;
}
export function validateScheduleConfig(c){
 for(const k of scheduleBoolKeys)if(k in c&&typeof c[k]!=='boolean')throw Error('Invalid schedule switch: '+k);
 for(const k of scheduleTimeKeys)if(k in c&&(!Number.isInteger(c[k])||c[k]<0||c[k]>4102444800))throw Error('Enter a valid IST date and time.');
 if('schedule_theme' in c&&!['none','christmas','new_year'].includes(c.schedule_theme))throw Error('Invalid festival theme.');
 for(const [k,max] of Object.entries({schedule_title:80,schedule_body:320}))if(k in c&&(typeof c[k]!=='string'||c[k].length>max))throw Error('Campaign text is too long.');
 if(c.schedule_enabled===true){
  const start=c.schedule_start,end=c.schedule_end;
  if(!Object.keys(scheduleDefaults).every(k=>Object.hasOwn(c,k))||!Number.isInteger(start)||!Number.isInteger(end)||start<1577836800||end-start<60||end-start>2678400)throw Error('Schedule must have a valid start and end, lasting 1 minute to 31 days.');
  if(c.schedule_theme==='none'&&!c.schedule_banner&&!c.schedule_popup)throw Error('Select a festival theme, announcement or popup.');
  if((c.schedule_banner||c.schedule_popup)&&(!c.schedule_title?.trim()||!c.schedule_body?.trim()))throw Error('Campaign title and message are required.');
 }
 return true;
}
const rolloutDefaults={rollout_enabled:false,rollout_percent:0,rollout_cities:'',rollout_kind:'all',rollout_variant:'inherit',rollout_layout:'inherit'};
const rolloutKeys=Object.keys(rolloutDefaults);
export function validateRolloutConfig(c){
 if('rollout_enabled' in c&&typeof c.rollout_enabled!=='boolean')throw Error('Invalid rollout switch.');
 if('rollout_percent' in c&&(!Number.isInteger(c.rollout_percent)||c.rollout_percent<0||c.rollout_percent>100))throw Error('Rollout percentage must be a whole number from 0 to 100.');
 if('rollout_cities' in c&&(typeof c.rollout_cities!=='string'||c.rollout_cities.length>240||/[\x00-\x1f\x7f]/.test(c.rollout_cities)))throw Error('Invalid saved city filter.');
 if('rollout_kind' in c&&!['all','customer','companion','both'].includes(c.rollout_kind))throw Error('Invalid account type.');
 if('rollout_variant' in c&&!['inherit','rose','teal','winter','gold'].includes(c.rollout_variant))throw Error('Invalid visual variant.');
 if('rollout_layout' in c&&!['inherit','ASQRI','QASRI','QRIAS','QIASR'].includes(c.rollout_layout))throw Error('Invalid layout variant.');
 if(c.rollout_enabled===true&&(!rolloutKeys.every(k=>Object.hasOwn(c,k))||(c.rollout_variant==='inherit'&&c.rollout_layout==='inherit')))throw Error('Select at least one valid rollout variant.');
 return true;
}
const layoutDefault='ASQRI';
const layoutNames={A:'Announcement',S:'Community Support',Q:'Search & filters',R:'Companion profiles',I:'Invite a friend'};
export function validExploreLayout(value){
 return typeof value==='string'&&/^[ASQRI]{5}$/.test(value)&&new Set(value).size===5&&value.indexOf('Q')<value.indexOf('R');
}
export function moveExploreSection(value,index,delta){
 if(!validExploreLayout(value)||!Number.isInteger(index)||![1,-1].includes(delta))return null;
 const list=value.split(''),next=index+delta;
 if(index<0||index>=list.length||next<0||next>=list.length)return null;
 [list[index],list[next]]=[list[next],list[index]];
 const candidate=list.join('');
 return validExploreLayout(candidate)?candidate:null;
}
const studioDefaults=Object.fromEntries(Object.entries(studioOptions).map(([k,v])=>[k,v[0]]));
const visualKeys=[...Object.keys(studioDefaults),'champion_style','cta_color','explore_cta','book_cta','banner_color','banner_style'];
const studioPresets={
 christmas:{theme_preset:'rose',background_style:'gradient',card_style:'gold',button_shape:'pill',nav_color:'gold',cta_color:'burgundy',banner_style:'festive'},
 new_year:{theme_preset:'winter',background_style:'gradient',card_style:'gold',button_shape:'pill',nav_color:'slate',cta_color:'slate',banner_style:'festive'},
 original:{},
};
const defaults={top_companions:true,referral:true,nearby:true,ads:false,banner_title:'',banner_body:'',banner_color:'burgundy',champion_style:'glass',cta_color:'default',explore_cta:'Get to know',book_cta:'Book Now',contribution_headline:true,invite_tile:true,banner_style:'classic',latest_build:0,minimum_build:0,maintenance_mode:false,maintenance_message:'',...studioDefaults,explore_layout:layoutDefault,announcement_visible:true,...popupDefaults,...scheduleDefaults,...rolloutDefaults};
const colors={default:'#6B2146',burgundy:'#6B2146',teal:'#175E59',slate:'#35465B',gold:'#805019'};
const styles={glass:'Glossy trophy',classic:'Classic trophy',crown:'Premium award',badge:'Medal badge'};
// Release hold: no founder draft, imported backup or history restore may enable ads.
export function protectPublishedConfig(config){return config===null?null:{...config,ads:false};}
export function changedConfigKeys(before,after){
 if(after===null)return ['Clear selected-account override'];
 const base={...defaults,...(before||{})},next={...defaults,...after};
 return Object.keys(defaults).filter(key=>!Object.is(base[key],next[key]));
}
export function pauseVisualCampaigns(config){
 return protectPublishedConfig({...config,popup_enabled:false,schedule_enabled:false,rollout_enabled:false,rollout_percent:0});
}
export function initAppControl(client){
 const root=document.getElementById('app-control-center');if(!root)return;
 root.hidden=false;
 const q=id=>root.querySelector('#'+id),scope=q('app-config-scope'),target=q('app-config-target'),status=q('app-config-status'),history=q('app-config-history');
 const keys=['top_companions','referral','nearby','ads','contribution_headline','invite_tile','announcement_visible','popup_enabled',...scheduleBoolKeys];
 const fields=['banner_title','banner_body','banner_color','champion_style','cta_color','explore_cta','book_cta','banner_style',...Object.keys(studioDefaults),'explore_layout',...Object.keys(popupDefaults).filter(k=>k!=='popup_enabled'),...scheduleTextKeys];
 const releaseKeys=['latest_build','minimum_build','maintenance_mode','maintenance_message'];
 let published=null,loadedGlobalVersion=null;
 function updateScope(){
  for(const k of releaseKeys)q('app-config-'+k).disabled=scope.value!=='all'||busy;
  q('app-config-emergency-reset').disabled=scope.value!=='all'||busy||!loaded;
  q('app-config-pause-campaigns').disabled=scope.value!=='all'||busy||!loaded||!published;
  q('app-config-discard-draft').disabled=busy||!loaded;
  q('app-config-publish').disabled=busy||!loaded;
  q('app-config-restore').disabled=busy||!loaded||!rows.length;
  q('app-config-ads').disabled=true;
  for(const k of rolloutKeys)q('app-config-'+k).disabled=scope.value!=='all'||busy;
  for(const id of ['publish-rollout','stop-rollout','reset-rollout'])q('app-config-'+id).disabled=scope.value!=='all'||busy||!loaded;
  for(const button of q('app-config-rollout-stages').querySelectorAll('button'))button.disabled=scope.value!=='all'||busy||!loaded;
 }
 const cols='id,target_user,config,created_at';
 let rows=[],loaded=false,loadedTarget=null,busy=false;
 function audience(){if(scope.value==='all')return null;const value=target.value.trim();if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value))throw Error('Enter the selected account user UUID.');return value.toLowerCase();}
 function setForm(c){c=protectPublishedConfig({...defaults,...c});for(const k of keys)q('app-config-'+k).checked=c[k];for(const k of fields)q('app-config-'+k).value=c[k];for(const k of scheduleTimeKeys)q('app-config-'+k).value=formatScheduleIST(c[k]);for(const k of rolloutKeys){const el=q('app-config-'+k);if(k==='rollout_enabled')el.checked=c[k];else el.value=c[k];}for(const k of releaseKeys){const el=q('app-config-'+k);if(k==='maintenance_mode')el.checked=c[k];else el.value=c[k];}preview();}
 function form(){
  const c=Object.fromEntries([...keys.map(k=>[k,q('app-config-'+k).checked]),...fields.map(k=>[k,q('app-config-'+k).value.trim()])]);
  for(const k of scheduleTimeKeys)c[k]=parseScheduleIST(q('app-config-'+k).value);
  if(scope.value==='all')for(const k of releaseKeys){const el=q('app-config-'+k);c[k]=k==='maintenance_mode'?el.checked:k.endsWith('_build')?Number(el.value):el.value.trim();}
  return c;
 }
 function rolloutForm(){
  return Object.fromEntries(rolloutKeys.map(k=>{const el=q('app-config-'+k);return [k,k==='rollout_enabled'?el.checked:k==='rollout_percent'?(el.value===''?NaN:Number(el.value)):el.value.trim()];}));
 }
 function renderLayoutEditor(c){
  const order=validExploreLayout(c.explore_layout)?c.explore_layout:layoutDefault;
  const editor=q('app-config-layout-editor'),active=document.activeElement;
  const focusKey=editor.contains(active)?active.dataset.layoutFocus:null;
  editor.replaceChildren();
  const flags={A:c.announcement_visible,S:c.contribution_headline,I:c.invite_tile};
  for(const [index,id] of Array.from(order).entries()){
   const row=document.createElement('div');row.style.cssText='display:flex;align-items:center;gap:8px;border:1px solid var(--border,#e5cdd9);border-radius:10px;padding:8px';
   const label=document.createElement('span');label.style.flex='1';label.textContent=(index+1)+'. '+layoutNames[id]+(flags[id]===false?' (hidden)':'');
   row.append(label);
   for(const [delta,word,arrow] of [[-1,'up','↑'],[1,'down','↓']]){
    const button=document.createElement('button');button.type='button';button.className='admin-btn';button.textContent=arrow;
    button.setAttribute('aria-label','Move '+layoutNames[id]+' '+word);button.dataset.layoutFocus=id+word;
    const moved=moveExploreSection(order,index,delta);
    button.disabled=!moved||busy||!loaded;
    button.addEventListener('click',()=>{if(!loaded||busy||!moved)return;q('app-config-explore_layout').value=moved;preview();status.textContent='Layout draft updated. Review before publishing.';});
    row.append(button);
   }
   editor.append(row);
  }
  if(focusKey){for(const el of editor.querySelectorAll('button'))if(el.dataset.layoutFocus===focusKey&&!el.disabled){el.focus();break;}}
 }
 function preview(){
  const c=form(),show=c.announcement_visible&&Boolean(c.banner_title||c.banner_body),banner=q('app-config-preview-banner');
  const order=validExploreLayout(c.explore_layout)?c.explore_layout:layoutDefault;
  const previewIds={A:'banner',S:'support',Q:'search',R:'results',I:'invite'};
  const previewRoot=q('app-config-preview-layout');
  for(const id of order)previewRoot.append(q('app-config-preview-'+previewIds[id]));
  renderLayoutEditor(c);
  const r=rolloutForm(),rolloutPreview=q('app-config-rollout-preview');
  const percent=r.rollout_enabled&&Number.isInteger(r.rollout_percent)?Math.max(0,Math.min(100,r.rollout_percent)):0;
  q('app-config-rollout-preview-bar').style.width=percent+'%';
  rolloutPreview.style.background=({rose:'#FFEEF5',teal:'#EAF6F3',winter:'#EEF3FC',gold:'#FFF6E5'}[r.rollout_variant]||'#FDF6F9');
  try{validateRolloutConfig(r);q('app-config-rollout-preview-title').textContent=scope.value!=='all'?'Global scope only':r.rollout_enabled?percent+'% visual rollout draft':'Rollout disabled';}catch(e){q('app-config-rollout-preview-title').textContent=e.message;}
  q('app-config-rollout-preview-details').textContent=[r.rollout_cities||'All saved cities',r.rollout_kind,r.rollout_variant,r.rollout_layout].join(' · ');
  const schedulePreview=q('app-config-schedule-preview'),scheduleState=q('app-config-schedule-state');
  const now=Date.now()/1000;
  try{
   validateScheduleConfig(c);
   scheduleState.textContent=!c.schedule_enabled?'Disabled draft':now<c.schedule_start?'Scheduled draft · future window':now<c.schedule_end?'Active window if published':'Expired window';
  }catch(e){scheduleState.textContent=e.message;}
  schedulePreview.style.background=c.schedule_theme==='new_year'?'#EEF3FC':c.schedule_theme==='christmas'?'#FFF6E5':'#FDF6F9';
  q('app-config-schedule-preview-title').textContent=c.schedule_title||'Campaign preview';
  q('app-config-schedule-preview-body').textContent=c.schedule_body||'No campaign message';
  q('app-config-schedule-preview-details').textContent=[c.schedule_theme==='none'?'Baseline theme':c.schedule_theme==='christmas'?'Christmas':'New Year',c.schedule_banner?'Announcement':null,c.schedule_popup?'Popup':null,formatScheduleIST(c.schedule_start).replace('T',' '),formatScheduleIST(c.schedule_end).replace('T',' ')].filter(Boolean).join(' · ')+' (IST)';
  const accents={classic:'#6B2146',rose:'#8B3158',winter:'#35465B',gold:'#805019'};
  q('app-config-preview-popup-status').textContent=(c.popup_enabled?'Enabled draft':'Disabled draft')+' · '+c.popup_frequency;
  q('app-config-preview-popup-icon').textContent=({info:'Information',gift:'Gift',sparkles:'Sparkles',tree:'Tree'}[c.popup_icon]||'Information');
  q('app-config-preview-popup-icon').style.color=accents[c.popup_style]||accents.classic;
  q('app-config-preview-popup-title').textContent=c.popup_title||'Popup title';
  q('app-config-preview-popup-body').textContent=c.popup_body||'Announcement message';
  q('app-config-preview-popup-action').hidden=c.popup_action!=='support';
  const splash=q('app-config-preview-splash');
  splash.style.background=({original:'#FFF7F4',rose:'#FFEEF5',winter:'#EEF3FC',gold:'#FFF6E5'}[c.splash_style]||'#FFF7F4');
  splash.style.color=({original:'#471429',rose:'#471429',winter:'#35465B',gold:'#805019'}[c.splash_style]||'#471429');
  q('app-config-preview-splash-tagline').textContent=c.splash_tagline||'Find your kind of company.';
  q('app-config-preview-splash-decoration').textContent=({original:'',rose:'Heart',winter:'Snowflake',gold:'Sparkles'}[c.splash_style]||'');
  const palettes={original:['#FDF6F9','#F5E2EB'],rose:['#FFEEF5','#F9E1EC'],teal:['#EAF6F3','#DCEEE7'],winter:['#EEF3FC','#E0EAF9']};
  const bg=palettes[c.theme_preset]||palettes.original;
  q('app-config-preview').style.background=c.background_style==='gradient'?'linear-gradient(135deg,'+bg.join(',')+')':bg[0];
  const card=q('app-config-preview-card');
  card.style.borderRadius=({original:23,soft:30,compact:14,gold:23}[c.card_style]||23)+'px';
  card.style.border=c.card_style==='gold'?'2px solid #D1AA62':'1px solid #E5CDD9';
  q('app-config-preview-profile-name').style.fontSize=({original:29,compact:26,large:31}[c.type_style]||29)+'px';
  q('app-config-preview-profile-name').style.fontWeight=c.type_style==='compact'?'700':'800';
  q('app-config-preview-active-tab').style.background=colors[c.nav_color]||colors.default;
  q('app-config-preview-nav-style').textContent='Navigation icons: '+c.nav_style;
  for(const id of ['app-config-preview-explore','app-config-preview-book'])q(id).style.borderRadius=({original:14,soft:10,pill:28}[c.button_shape]||14)+'px';
  banner.hidden=!show;banner.style.background=c.banner_style==='festive'?'linear-gradient(135deg,'+(colors[c.banner_color]||colors.default)+',#6B2146)':(colors[c.banner_color]||colors.default);
  banner.style.border=c.banner_style==='festive'?'1px solid #D4AE62':'0';
  q('app-config-preview-title').textContent=c.banner_title;q('app-config-preview-body').textContent=c.banner_body;
  q('app-config-preview-champion').textContent=c.top_companions?(styles[c.champion_style]||styles.glass):'';
  q('app-config-preview-support').hidden=!c.contribution_headline;q('app-config-preview-invite').hidden=!c.invite_tile;
  for(const [id,k] of [['app-config-preview-explore','explore_cta'],['app-config-preview-book','book_cta']]){
   const el=q(id);el.textContent=c[k]||defaults[k];el.style.background=colors[c.cta_color]||colors.default;
  }
 }
 for(const k of [...keys,...fields,...scheduleTimeKeys,...rolloutKeys]){q('app-config-'+k).addEventListener('input',preview);q('app-config-'+k).addEventListener('change',preview);}
 function validate(c){
  if(c===null)return true;
  for(const k of ['explore_cta','book_cta'])if(k in c&&(typeof c[k]!=='string'||!c[k].trim()||c[k].length>22||/[\x00-\x1f\x7f]/.test(c[k])))throw Error('Button labels must contain 1–22 characters without line breaks.');
  for(const k of ['latest_build','minimum_build'])if(k in c&&(!Number.isInteger(c[k])||c[k]<0||c[k]>999999999))throw Error('Build numbers must be whole numbers from 0 to 999999999.');
  if((c.minimum_build||0)>(c.latest_build||0))throw Error('Minimum build cannot exceed the latest published build.');
  if('maintenance_mode' in c&&typeof c.maintenance_mode!=='boolean')throw Error('Invalid maintenance setting.');
  if('maintenance_message' in c&&(typeof c.maintenance_message!=='string'||c.maintenance_message.length>240))throw Error('Maintenance message is too long.');
  if(Object.keys(c).some(k=>!Object.hasOwn(defaults,k)))throw Error('Unknown configuration field.');
  for(const k of keys)if(k in c&&typeof c[k]!=='boolean')throw Error('Invalid feature flag: '+k);
  for(const k of fields)if(k in c&&typeof c[k]!=='string')throw Error('Invalid design setting: '+k);
  if('champion_style' in c&&!Object.hasOwn(styles,c.champion_style))throw Error('Invalid Champion style.');
  if('cta_color' in c&&!Object.hasOwn(colors,c.cta_color))throw Error('Invalid button color.');
  if('banner_color' in c&&!['burgundy','slate','teal'].includes(c.banner_color))throw Error('Invalid banner color.');
  if('banner_style' in c&&!['classic','festive'].includes(c.banner_style))throw Error('Invalid banner style.');
  for(const [key,allowed] of Object.entries(studioOptions))if(key in c&&!allowed.includes(c[key]))throw Error('Invalid Design Studio option: '+key);
  validatePopupConfig(c);
  validateScheduleConfig(c);
  validateRolloutConfig(c);
  if('explore_layout' in c&&!validExploreLayout(c.explore_layout))throw Error('Invalid Explore layout. Each section must occur once, with search before profiles.');
  if((c.banner_title||'').length>100||(c.banner_body||'').length>400)throw Error('Announcement is too long.');
  return true;
 }
 function lock(v){busy=v;for(const el of root.querySelectorAll('button'))el.disabled=v;scope.disabled=v;target.disabled=v;q('app-config-import').disabled=v;updateScope();renderLayoutEditor(form());}
 function renderPublishedSummary(){
  const summary=q('app-config-published-summary');
  if(!loaded){summary.textContent='Load a configuration to view published settings.';return;}
  const c={...defaults,...published};
  summary.textContent=['Published '+(rows[0]?'v'+rows[0].id:'inherited/default'),'Maintenance: '+(c.maintenance_mode?'ON':'OFF'),'Minimum build: '+(c.minimum_build||'none'),'Popup: '+(c.popup_enabled?'ON':'OFF'),'Schedule: '+(c.schedule_enabled?'ON':'OFF'),'Rollout: '+(c.rollout_enabled?c.rollout_percent+'%':'OFF'),'Legacy ads flag: '+(c.ads?'ON (release hold applies)':'OFF')].join(' · ');
 }
 function invalidate(){loaded=false;published=null;loadedGlobalVersion=null;history.replaceChildren();renderPublishedSummary();target.hidden=scope.value==='all';status.textContent='Load this audience before publishing.';updateScope();renderLayoutEditor(form());}
 async function load(){if(busy)return;lock(true);loaded=false;renderPublishedSummary();try{
   const a=audience();let query=client.from('app_config_versions').select(cols).order('id',{ascending:false}).limit(20);
   query=a?query.eq('target_user',a):query.is('target_user',null);
   const {data,error}=await query;if(error)throw error;rows=data||[];
   let config=rows[0]?.config;loadedGlobalVersion=null;
   if(!config&&a){const g=await client.from('app_config_versions').select('id,config').is('target_user',null).order('id',{ascending:false}).limit(1).maybeSingle();if(g.error)throw g.error;config=g.data?.config;loadedGlobalVersion=g.data?.id??null;}
   setForm(config);published=config?structuredClone(config):null;loadedTarget=a;loaded=true;history.replaceChildren();
   for(const row of rows){const opt=document.createElement('option');opt.value=String(row.id);opt.textContent='Version '+row.id+' · '+new Date(row.created_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+(row.config===null?' · inherit global':'');history.append(opt);}
   status.textContent='Loaded '+(a?'selected account':'all users')+' · '+(rows[0]?'version '+rows[0].id:'no override');renderPublishedSummary();
 }catch(e){status.textContent=e.message||'Could not load configuration.';}finally{lock(false);}}
 async function publish(config){if(busy||!loaded)return;let a;try{a=audience();if(a!==loadedTarget)throw Error('Load the selected audience first.');}catch(e){status.textContent=e.message;return;}
 config=protectPublishedConfig(config);
 try{validate(config);}catch(e){status.textContent=e.message;return;}
 if(a&&config!==null){config={...config};for(const k of [...releaseKeys,...rolloutKeys])delete config[k];}
 if(!a&&config?.minimum_build>0&&!window.confirm('Confirm a compatible signed build is available on Google Play. This may require eligible users to update. Continue?'))return;
 const changes=changedConfigKeys(published,config);
 const summary=changes.length?changes.map(k=>k.replaceAll('_',' ')).join(', '):'No effective setting changes';
 if(!window.confirm('Publish to '+(a?'this selected account':'ALL compatible Android users')+'?\n\nChanged settings: '+summary+'\n\nAdvertisements stay OFF. Membership remains unavailable.'))return;
 lock(true);try{
  const latest=async targetUser=>{
   let query=client.from('app_config_versions').select('id').order('id',{ascending:false}).limit(1);
   query=targetUser?query.eq('target_user',targetUser):query.is('target_user',null);
   const result=await query.maybeSingle();if(result.error)throw result.error;return result.data?.id??null;
  };
  if(await latest(a)!==(rows[0]?.id??null)||(a&&loadedGlobalVersion!==null&&await latest(null)!==loadedGlobalVersion)){
   loaded=false;renderPublishedSummary();throw Error('Configuration changed in another session. Reload the audience and review before publishing.');
  }
  const {error}=await client.from('app_config_versions').insert({target_user:a,config});if(error)throw error;status.textContent='Published.';}catch(e){status.textContent=e.message||'Publish failed.';lock(false);return;}lock(false);await load();}
 scope.addEventListener('change',invalidate);target.addEventListener('input',invalidate);
 function applyDesignPreset(preset){
  if(!loaded||busy){status.textContent='Load an audience first.';return;}
  const current=form(),original=Object.fromEntries(visualKeys.map(k=>[k,defaults[k]]));
  setForm({...current,...original,...preset});
  status.textContent='Design draft updated. Review the preview before publishing.';
 }
 q('app-config-apply-preset').addEventListener('click',()=>applyDesignPreset(studioPresets[q('app-config-festival-preset').value]||{}));
 q('app-config-reset-design').addEventListener('click',()=>applyDesignPreset({}));
 q('app-config-reset-schedule').addEventListener('click',()=>{
  if(!loaded||busy){status.textContent='Load an audience first.';return;}
  setForm({...form(),...scheduleDefaults});
  status.textContent='Schedule cleared in draft. Publish to apply.';
 });
 q('app-config-stop-schedule').addEventListener('click',()=>{
  if(!loaded||busy||!published||published.schedule_enabled!==true){status.textContent='No enabled published schedule for the loaded audience.';return;}
  void publish({...published,schedule_enabled:false});
 });
 q('app-config-reset-popup-splash').addEventListener('click',()=>{
  if(!loaded||busy){status.textContent='Load an audience first.';return;}
  setForm({...form(),...popupDefaults});
  status.textContent='Popup and splash reset in draft only. Review before publishing.';
 });
 q('app-config-reset-layout').addEventListener('click',()=>{
  if(!loaded||busy){status.textContent='Load an audience first.';return;}
  q('app-config-explore_layout').value=layoutDefault;preview();
  status.textContent='Original layout loaded in draft. Visibility and other settings unchanged.';
 });
 for(const button of q('app-config-rollout-stages').querySelectorAll('button'))button.addEventListener('click',()=>{
  if(!loaded||busy||scope.value!=='all')return;q('app-config-rollout_percent').value=button.dataset.rolloutPercent;preview();
 });
 q('app-config-reset-rollout').addEventListener('click',()=>{
  if(!loaded||busy||scope.value!=='all')return;
  for(const k of rolloutKeys){const el=q('app-config-'+k);if(k==='rollout_enabled')el.checked=false;else el.value=rolloutDefaults[k];}
  preview();status.textContent='Rollout draft reset. Published settings unchanged.';
 });
 q('app-config-publish-rollout').addEventListener('click',()=>{
  if(!loaded||busy||loadedTarget!==null||!published)return;
  void publish({...published,...rolloutForm()});
 });
 q('app-config-stop-rollout').addEventListener('click',()=>{
  if(!loaded||busy||loadedTarget!==null||!published)return;
  void publish({...published,rollout_enabled:false,rollout_percent:0});
 });
 q('app-config-load').addEventListener('click',load);
 q('app-config-publish').addEventListener('click',()=>{const c=form();if(scope.value==='all'&&published)for(const k of rolloutKeys)if(Object.hasOwn(published,k))c[k]=published[k];void publish(c);});
 q('app-config-restore').addEventListener('click',()=>{const row=rows.find(r=>String(r.id)===history.value);if(row)void publish(row.config);});
 q('app-config-reset').addEventListener('click',()=>{if(scope.value==='test')void publish(null);else status.textContent='Clear override is for selected accounts only.';});
 q('app-config-export').addEventListener('click',()=>{
  if(!loaded||!published){status.textContent='Load a published configuration first.';return;}
  const blob=new Blob([JSON.stringify({format:'sathivo-app-config-v1',config:published},null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='sathivo-app-config-'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 });
 q('app-config-import').addEventListener('change',async event=>{
  const file=event.target.files?.[0];event.target.value='';if(!file)return;
  if(!loaded||busy){status.textContent='Load an audience first.';return;}
  const targetAtStart=loadedTarget;
  try{
   if(file.size>32768)throw Error('Backup exceeds 32 KB.');
   const data=JSON.parse(await file.text());
   if(data?.format!=='sathivo-app-config-v1'||!data.config||typeof data.config!=='object'||Array.isArray(data.config))throw Error('Invalid configuration backup.');
   if(!loaded||loadedTarget!==targetAtStart||busy)throw Error('Audience changed; load the backup again.');
   validate(data.config);setForm(data.config);
   status.textContent='Backup loaded for preview only. Review before publishing.';
  }catch(e){status.textContent=e.message||'Could not load backup.';}
 });
 q('app-config-discard-draft').addEventListener('click',()=>{
  if(!loaded||busy)return;setForm(published);status.textContent='Draft discarded. Published configuration unchanged.';
 });
 q('app-config-pause-campaigns').addEventListener('click',()=>{
  if(!loaded||busy||loadedTarget!==null||!published)return;
  void publish(pauseVisualCampaigns(published));
 });
 q('app-config-emergency-reset').addEventListener('click',()=>{
  if(!loaded||loadedTarget!==null||!published)return;
  void publish({...published,latest_build:0,minimum_build:0,maintenance_mode:false,maintenance_message:''});
 });
 invalidate();void load();
}
