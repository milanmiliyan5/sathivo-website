// Read-only public production smoke test. Never signs up users or sends messages.
import {readdir,readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createClient} from '@supabase/supabase-js';
import {signListingPhoto} from '../js/listing-photo-signing.js';
import {authConfig} from '../js/auth-config.js';
const base='https://sathivo.co/';
async function request(url,options={}){
 const response=await fetch(url,{...options,signal:AbortSignal.timeout(20000)});
 if(!response.ok)throw Error(`${new URL(url).pathname}: HTTP ${response.status}`);
 return response;
}
// The PR branch can introduce new public pages before Pages deploys them.
// Compare the proposed local sitemap with the *currently published* sitemap,
// skipping only not-yet-deployed public URLs; validate those locally in static
// and content tests. Existing live account/private pages are still tested.
const localSitemap=await readFile('sitemap.xml','utf8');
const publishedSitemap=await (await request(new URL('sitemap.xml',base))).text();
const listed=xml=>new Set([...xml.matchAll(/<loc>(https:\/\/sathivo\.co\/[^<]*)<\/loc>/g)].map(m=>m[1]));
const pending=new Set([...listed(localSitemap)].filter(url=>!listed(publishedSitemap).has(url)));
// Private, noindex pages are intentionally absent from the sitemap.
 // Only a PR may defer a newly added private page which did not exist at its
 // verified base commit. Existing pages and all main-branch checks stay strict.
const prBase=process.env.GITHUB_EVENT_NAME==='pull_request'?process.env.SATHIVO_PR_BASE_SHA:'';
const basePages=prBase?new Set(execFileSync('git',['ls-tree','--name-only',prBase],{encoding:'utf8'}).trim().split('\n')):null;
const pages=(await readdir('.')).filter(p=>p.endsWith('.html'));
for(const page of pages){
 if(pending.has(new URL(page,base).href)){
  console.log('SKIP pending new public page deployment',page);
  continue;
 }
 const r=await fetch(new URL(page,base),{signal:AbortSignal.timeout(20000)});
 if(r.status===404&&basePages&&!basePages.has(page)){
  const local=await readFile(page,'utf8');
  if(/<meta name="robots" content="noindex(?:,nofollow)?">/i.test(local)&&/<title>[^<]+<\/title>/i.test(local)){
   console.log('SKIP pending new private page deployment',page);
   continue;
  }
 }
 if(!r.ok)throw Error('/'+page+': HTTP '+r.status);
 const html=await r.text();
 if(!html.includes('<html')||!/<title>[^<]+<\/title>/i.test(html))throw Error(page+': invalid HTML');
 console.log('HTTP OK',page);
}
for(const path of ['robots.txt','sitemap.xml','ads.txt']){
 const r=await request(new URL(path,base));const text=await r.text();
 if(path==='robots.txt'&&!text.includes('Sitemap: https://sathivo.co/sitemap.xml'))throw Error('Sitemap reference missing');
 if(path==='sitemap.xml'&&!text.includes('<urlset'))throw Error('Invalid sitemap');
 if(path==='ads.txt'&&!text.includes('google.com, pub-'))throw Error('Invalid ads.txt');
 console.log('HTTP OK',path);
}
const headers={apikey:authConfig.publishableKey,'Content-Type':'application/json'};
const ids=new Set(),photoPaths=new Set();let total=0;
for(let offset=0;offset<240;offset+=24){
 const r=await request(authConfig.supabaseUrl+'/rest/v1/rpc/browse_public_companions_v3',{method:'POST',headers,body:JSON.stringify({p_limit:24,p_offset:offset})});
 const rows=await r.json();if(!Array.isArray(rows))throw Error('Invalid public discovery response');
 for(const row of rows){if(ids.has(row.public_id))throw Error('Repeated profile across pages');ids.add(row.public_id);if(typeof row.photo_path==='string'&&row.photo_path&&!row.photo_path.startsWith('builtin:')&&photoPaths.size<3)photoPaths.add(row.photo_path);}
 total+=rows.length;if(rows.length<24)break;
}
console.log('Public discovery pagination OK; inspected',total,'profiles (maximum 240).');
// Verify the production storage endpoint with the actual pinned SDK and
// the browser's batching helper. Never log paths, image data or signed URLs.
if(photoPaths.size>=2){
 const client=createClient(authConfig.supabaseUrl,authConfig.publishableKey,{
  auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
  global:{fetch:(url,options)=>fetch(url,{...options,signal:AbortSignal.timeout(20000)})}
 });
 const bucket=client.storage.from('listing-photos');
 let batches=0,singles=0;
 const measuredClient={storage:{from:()=>({
  createSignedUrls:(...args)=>{batches++;return bucket.createSignedUrls(...args);},
  createSignedUrl:(...args)=>{singles++;return bucket.createSignedUrl(...args);}
 })}};
 const signed=await Promise.all([...photoPaths].map(path=>signListingPhoto(measuredClient,path)));
 if(batches!==1||singles!==0)throw Error('Public photo batch endpoint did not handle visible paths');
 const urls=signed.filter(item=>!item.error&&item.data?.signedUrl).map(item=>item.data.signedUrl);
 if(urls.length<2)throw Error('Public photo signing smoke test failed');
 for(const url of urls){
  if(new URL(url).origin!==new URL(authConfig.supabaseUrl).origin)throw Error('Unexpected signed photo origin');
 }
 // One actual image fetch verifies that the signed URL works without auth.
 const img=await fetch(urls[0],{signal:AbortSignal.timeout(20000)});
 if(!img.ok||!img.headers.get('content-type')?.startsWith('image/'))throw Error('Signed public photo download failed');
 await img.body?.cancel();
 console.log('Public photo signing and image download OK');
}else console.log('SKIP public photo smoke test: fewer than two uploaded public photos');
// These unauthenticated calls must stop before any privileged handler action.
for(const slug of ['admin-maintenance','admin-users-list','delete-my-account','open-view-once-photo','mark-chat-read']){
 const r=await fetch(authConfig.supabaseUrl+'/functions/v1/'+slug,{method:'POST',headers,body:'{}',signal:AbortSignal.timeout(20000)});
 if(![401,403].includes(r.status))throw Error(slug+': expected unauthenticated rejection, got '+r.status);
 console.log('Unauthenticated access rejected',slug,r.status);
}

// Referral security regression: read-only endpoints only, never claim or request a payout.
// The intentionally public function exposes a boolean campaign status, not records.
const referralOpen=await request(authConfig.supabaseUrl+'/rest/v1/rpc/sathivo_referral_open',{
 method:'POST',headers,body:'{}'
});
if(typeof await referralOpen.json()!=='boolean')throw Error('Public referral status must be a boolean');
console.log('Public referral status exposes only a boolean');
const referralAdmin=await fetch(authConfig.supabaseUrl+'/rest/v1/rpc/sathivo_referral_admin_summary',{
 method:'POST',headers,body:'{}',signal:AbortSignal.timeout(20000)
});
if(![401,403].includes(referralAdmin.status))throw Error('Anonymous referral admin summary must be denied: HTTP '+referralAdmin.status);
console.log('Anonymous referral admin summary rejected',referralAdmin.status);
