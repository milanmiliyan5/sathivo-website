import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync,mkdtempSync,writeFileSync,rmSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {ageOn} from '../js/age-preview.js';
import {inAgePreview,listenForPilot} from '../js/age-preview-entry.js';

const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const flush=()=>new Promise(resolve=>setTimeout(resolve,10));
test('birthday and leap day use the date in India provided by the server',()=>{
 assert.equal(ageOn('2001-12-31','2026-12-30'),24);
 assert.equal(ageOn('2001-12-31','2026-12-31'),25);
 assert.equal(ageOn('2008-02-29','2026-02-28'),17);
 assert.equal(ageOn('2008-02-29','2026-03-01'),18);
 for(const invalid of ['2001-02-29','2027-01-01','1899-01-01','invalid',''])assert.equal(ageOn(invalid,'2026-12-30'),null);
});
test('other accounts never mount the preview, sign-out and account changes dispose it',async t=>{
 assert.equal(await inAgePreview(null),false);
 assert.equal(await inAgePreview('other'),false);
 let update,open=0,close=0;
 const prior=globalThis.window;
 globalThis.window={addEventListener(){}};
 t.after(()=>{if(prior)globalThis.window=prior;else delete globalThis.window});
 const client={auth:{onAuthStateChange(cb){update=id=>cb('SIGNED_IN',id?{user:{id}}:null);}}};
 listenForPilot(client,async id=>id==='pilot',async()=>({mountPreview(){open++;return ()=>close++}}));
 update(null);update('other');await flush();assert.equal(open,0);
 update('pilot');update('other');await flush();assert.equal(open,0);
 update('pilot');await flush();update('pilot');await flush();assert.equal(open,1);
 update(null);assert.equal(close,1);
 update('pilot');await flush();update('other');assert.equal(close,2);
});
test('pilot storage is isolated, one-time and does not return DOB',()=>{
 const path=readdirSync(new URL('../supabase/migrations/',import.meta.url)).find(p=>p.endsWith('_private_website_age_preview.sql'));
 const sql=read('supabase/migrations/'+path);
 const digest=read('js/age-preview-entry.js').match(/const audience='([0-9a-f]{64})'/)[1];
 assert.ok(sql.includes(digest));
 assert.match(sql,/viewer uuid := auth.uid\(\)/);
 assert.match(sql,/enable row level security/);
 assert.match(sql,/private.sathivo_age_eligible\(p_birth_date,today\)/);
 assert.match(sql,/on conflict \(user_id\) do nothing/);
 assert.doesNotMatch(sql,/update public\.|insert into public\.|set birth_date|'birth_date'\s*,/i);
 assert.doesNotMatch(read('js/age-preview.js'),/console\.|sessionStorage|\.from\(|innerHTML\s*=\s*state/);
 assert.ok(read('js/age-preview-entry.js').includes("get('view')!=='booking'"));
});
const chrome=['/usr/bin/google-chrome','/opt/google/chrome/chrome'].find(existsSync);
test('320px mobile owner preview, age validation, visibility and sign-out cleanup',{skip:!chrome},()=>{
 const dir=mkdtempSync(join(tmpdir(),'age-preview-'));
 try{
  const css=['styles.css','companions.css','explore-premium.css','age-preview.css'].map(read).join('\n').replace(/@import[^;]+;/g,'');
  const src=read('js/age-preview.js').replace("new URL('../age-preview.css?v=20261230-1',import.meta.url).href","'data:text/css,'");
  const frame=`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline' data:; script-src 'unsafe-inline'">
   <style>${css}</style><body class="sathivo-2d explore-premium">
   <section id="profile-panel-personal"><input id="display_name"></section><section id="profile-panel-privacy"></section>
   <div id="results"><div class="card-heading-row" style="width:136px"><h2><a class="companion-profile-link" href="#">Sample Person</a></h2><button data-favorite-id="self">♡</button></div>
   <div class="card-heading-row"><h2><a class="companion-profile-link">Same Name</a></h2><button data-favorite-id="other">♡</button></div></div>
   <div id="detail"><div class="detail-title-row"><h1>Sample Person</h1><button data-favorite-id="self"></button></div></div>
   <script type="module">
   ${src}
   const expect=(ok,msg)=>{if(!ok)throw Error(msg)};
   const parentBody=parent.document.body;
   try{
    let record={listing:'self',years:null,today:'2026-12-30',enabled:false};
    let calls=0;
    const client={auth:{getSession:async()=>({data:{session:{user:{id:'test'}}}})},rpc:async(name,args)=>{
     expect(name==='web_age_preview_v1','unexpected RPC');
     calls++;
     if(args.p_birth_date)record.years=ageOn(args.p_birth_date,record.today);
     if(args.p_enabled!=null)record.enabled=args.p_enabled;
     return {data:{...record}};
    }};
    const flush=async()=>{for(let i=0;i<10;i++)await Promise.resolve()};
    const stop=mountPreview(client,'test');
    await flush();
    const $=selector=>document.querySelector(selector);
    expect(calls===1&&$('.st-age-settings'),'read');
    $('.st-age-settings').click();
    const dialog=$('dialog'),date=$('input[type=date]'),toggle=$('input[type=checkbox]'),save=$('.st-age-save');
    expect(!toggle.checked&&save.disabled,'defaults');
    expect(innerWidth===320&&dialog.scrollWidth<=dialog.clientWidth+1&&dialog.getBoundingClientRect().width<=300,'width');
    const enter=value=>{date.value=value;date.dispatchEvent(new Event('input',{bubbles:true}))};
    enter('2008-12-31');expect(save.disabled,'under 18');
    enter('2001-12-30');expect(!save.disabled&&$('output').textContent.includes('25'),'age');
    toggle.click();save.click();await flush();
    expect(calls===2&&record.enabled&&record.years===25,'save');
    expect($('#results .st-age-number').textContent==='25'&&$('#detail .st-age-number').textContent.trim()==='25','both views');
    expect(document.querySelectorAll('.st-age-number').length===2,'no other listing');
    expect($('.st-age-line').scrollWidth<=$('.st-age-line').clientWidth+1,'name space');
    $('#profile-panel-privacy .st-age-settings').click();
    expect(!$('dialog[open] input[type=date]'),'DOB locked');
    $('dialog[open] input[type=checkbox]').click();$('dialog[open] .st-age-save').click();await flush();
    expect(!$('.st-age-number')&&!record.enabled,'hide age');
    stop();expect(!$('.st-age-row')&&!$('.st-age-number')&&$('.companion-profile-link').textContent==='Sample Person','cleanup');
    parentBody.dataset.result='passed';
   }catch(e){parentBody.dataset.result=e.message;}
   </script>`;
  const html='<!doctype html><body><iframe width="320" height="640" srcdoc="'+frame.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;')+'"></iframe>';
  const page=join(dir,'check.html');writeFileSync(page,html);
  const output=execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking','--user-data-dir='+join(dir,'chrome'),'--dump-dom',pathToFileURL(page).href],{encoding:'utf8',timeout:25000,maxBuffer:5*1024*1024,stdio:['ignore','pipe','pipe']});
  assert.equal(output.match(/<body data-result="([^"]+)"/)?.[1],'passed');
 }finally{rmSync(dir,{force:true,recursive:true,maxRetries:3})}
});
