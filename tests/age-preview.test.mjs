import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync,mkdtempSync,writeFileSync,rmSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {ageOn,indiaDay} from '../js/age-date.js';
import {listenForAgeSettings} from '../js/age-preview-entry.js';

const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const flush=()=>new Promise(resolve=>setTimeout(resolve,10));
test('birthday and leap day use the date in India provided by the server',()=>{
 assert.equal(ageOn('2001-12-31','2026-12-30'),24);
 assert.equal(ageOn('2001-12-31','2026-12-31'),25);
 assert.equal(ageOn('2008-02-29','2026-02-28'),17);
 assert.equal(ageOn('2008-02-29','2026-03-01'),18);
 for(const invalid of ['2001-02-29','2027-01-01','1899-01-01','invalid',''])assert.equal(ageOn(invalid,'2026-12-30'),null);
});
test('birthday advances at midnight in India even outside the Indian time zone',()=>{
 assert.equal(indiaDay(Date.parse('2026-12-30T18:29:59Z')),'2026-12-30');
 assert.equal(indiaDay(Date.parse('2026-12-30T18:30:00Z')),'2026-12-31');
});
test('guest never opens private controls and account changes dispose them',async t=>{
 let update,close=0;
 const active=[];
 const prior=globalThis.window;
 globalThis.window={addEventListener(){}};
 t.after(()=>{if(prior)globalThis.window=prior;else delete globalThis.window});
 const client={auth:{onAuthStateChange(cb){update=id=>cb('SIGNED_IN',id?{user:{id}}:null);}}};
 listenForAgeSettings(client,async()=>({mountSettings(c,id){active.push(id);return ()=>close++}}));
 update(null);await flush();assert.equal(active.length,0);
 update('a');update(null);await flush();assert.equal(active.length,0);
 update('a');await flush();update('a');await flush();assert.deepEqual(active,['a']);
 update('b');await flush();assert.deepEqual(active,['a','b']);assert.equal(close,1);
 update(null);assert.equal(close,2);
});
test('public visibility uses a separate opt-in, current eligibility and only listing ID plus age',()=>{
 const path=readdirSync(new URL('../supabase/migrations/',import.meta.url)).find(p=>p.endsWith('_website_age_consent_and_onboarding.sql'));
 const sql=read('supabase/migrations/'+path);
 assert.match(sql,/public_age_enabled boolean not null default false/);
 assert.match(sql,/viewer uuid:=auth.uid\(\)/);
 assert.match(sql,/enable row level security/);
 assert.match(sql,/private.sathivo_age_eligible\(p_birth_date,today\)/);
 assert.match(sql,/where a.birth_date is null/);
 assert.doesNotMatch(sql,/update public\.|insert into public\.|'birth_date'\s*,/i);
 const query=sql.split('create function private.public_listing_ages_v1')[1];
 assert.match(query,/returns table\(public_id uuid, years integer\)/);
 assert.match(query,/a.public_age_enabled and a.opted_in_at is not null/);
 assert.match(query,/sathivo_rpc_internal.visible_public_listing_ids/);
 assert.doesNotMatch(query,/preview_enabled|select a.birth_date/);
 for(const file of ['js/age-preview.js','js/listing-ages.js','js/age-screening.js']){
  assert.doesNotMatch(read(file),/console\.|sessionStorage|localStorage|innerHTML\s*=\s*state/);
 }
 assert.ok(read('js/age-preview-entry.js').includes("get('view')!=='booking'"));
});
const chrome=['/usr/bin/google-chrome','/opt/google/chrome/chrome'].find(existsSync);
test('320px mobile age settings, public display, hiding and one-step new account screening',{skip:!chrome},()=>{
 const dir=mkdtempSync(join(tmpdir(),'age-preview-'));
 try{
  const css=['styles.css','companions.css','explore-premium.css','age-preview.css'].map(read).join('\n').replace(/@import[^;]+;/g,'');
  const src=['age-date','age-preview','listing-ages','age-screening'].map(name=>read('js/'+name+'.js').replace(/^import .*$/gm,'')).join('\n');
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
    let record={listing:'self',years:null,today:'2026-12-30',enabled:false,companion:true,prompt:false};
    let calls=0;
    const client={auth:{getSession:async()=>({data:{session:{user:{id:'test'}}}})},rpc:async(name,args)=>{
     expect(name==='my_web_age_v1','unexpected RPC');
     calls++;
     if(args.p_birth_date)record.years=ageOn(args.p_birth_date,record.today);
     if(args.p_enabled!=null)record.enabled=args.p_enabled;
     return {data:{...record}};
    }};
    const flush=async()=>{for(let i=0;i<10;i++)await Promise.resolve()};
    const pub={rpc:async(name,args)=>{
     expect(name==='public_listing_ages_v1'&&args.p_public_ids.length,'public read');
     return {data:record.enabled?[{public_id:'self',years:record.years}]:[]};
    }};
    const stopCards=watchPublicAges(document.querySelector('#results'),pub);
    const stopDetail=watchPublicAges(document.querySelector('#detail'),pub);
    const stop=mountSettings(client,'test');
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
    stop();stopCards();stopDetail();expect(!$('.st-age-row')&&!$('.st-age-number')&&$('.companion-profile-link').textContent==='Sample Person','cleanup');
    const attempts=[];
    const signup=requestNewProfileAge({rpc:async(name,args)=>{
     attempts.push([name,args]);
     return {data:name==='sathivo_age_screening'?'required':'eligible'};
    }});
    await flush();
    const field=$('#age-screening-date'),box=$('#age-screening-dialog input[type=checkbox]');
    expect(!box.checked,'new member default');
    field.value='2000-04-10';field.dispatchEvent(new Event('input'));
    expect(!box.disabled&&$('#age-screening-dialog output').textContent==='Your age: '+ageOn(field.value,indiaDay()),'live count');
    box.click();$('#age-screening-dialog button[type=submit]').click();
    expect(await signup,'approved once');
    expect(attempts.length===2&&attempts[0][1]===undefined&&attempts[1][0]==='web_age_onboard_v1'&&attempts[1][1].p_enabled===true,'one DOB submission');
    expect(!$('#age-screening-dialog'),'cleared date');
    const skip=await requestNewProfileAge({rpc:async()=>({data:'eligible'})});
    expect(skip&&!$('#age-screening-dialog'),'already screened');
    parentBody.dataset.result='passed';
   }catch(e){parentBody.dataset.result=e.message;}
   </script>`;
  const html='<!doctype html><body><iframe width="320" height="640" srcdoc="'+frame.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;')+'"></iframe>';
  const page=join(dir,'check.html');writeFileSync(page,html);
  const output=execFileSync(chrome,['--headless','--no-first-run','--disable-background-networking','--user-data-dir='+join(dir,'chrome'),'--dump-dom',pathToFileURL(page).href],{encoding:'utf8',timeout:25000,maxBuffer:5*1024*1024,stdio:['ignore','pipe','pipe']});
  assert.equal(output.match(/<body data-result="([^"]+)"/)?.[1],'passed');
 }finally{rmSync(dir,{force:true,recursive:true,maxRetries:3})}
});
