import test from 'node:test';
import assert from 'node:assert/strict';
import {readdir,readFile,stat} from 'node:fs/promises';
import path from 'node:path';

const root=process.cwd();
const read=p=>readFile(path.join(root,p),'utf8');

test('shared browser Supabase client is the only persistent auth client', async()=>{
  const entries=await readdir(path.join(root,'js'),{withFileTypes:true});
  const offenders=[];
  for(const entry of entries){
    if(!entry.isFile()||!entry.name.endsWith('.js'))continue;
    const source=await read('js/'+entry.name);
    if(source.includes('supabase.createClient')&&!['supabase-client.js','account-page.js'].includes(entry.name)){
      offenders.push(entry.name);
    }
  }
  assert.deepEqual(offenders,[]);
  const shared=await read('js/supabase-client.js');
  assert.match(shared,/storageKey:\s*['"]sathivo\.auth\.v1['"]/);
  const recovery=await read('js/account-page.js');
  assert.match(recovery,/storageKey:\s*['"]sathivo\.recovery\.v1['"]/);
});

test('all audited website Edge Function sources are tracked and use the pinned Supabase JS version', async()=>{
  const expected=[
    'push-subscription',
    'send-booking-push',
    'open-view-once-photo',
    'mark-chat-read',
    'admin-dashboard-stats',
    'submit-support',
    'delete-my-account',
    'track-site-visit',
    'send-nearby-email',
    'send-nearby-push',
    'send-booking-email',
    'admin-users-list',
    'admin-maintenance',
  ];
  for(const slug of expected){
    const file=path.join(root,'supabase','functions',slug,'index.ts');
    await stat(file);
    const source=await readFile(file,'utf8');
    if(['send-nearby-email','send-booking-email'].includes(slug)) {
      // Deliberately disabled endpoint: no Supabase SDK or email provider is needed.
      assert.match(source,slug==='send-nearby-email'?/nearby_email_disabled/:/booking_email_disabled/);
      assert.doesNotMatch(source,/api\.resend\.com/);
    } else {
      assert.match(source,/npm:@supabase\/supabase-js@2\.116\.0/,slug+' must use the project-pinned Supabase JS version');
    }
  }
});

test('profile publishing requires a photo or built-in avatar', async()=>{
  const source=await read('js/listing-publish.js');
  assert.match(source,/if\(!p\.avatar_path\)throw Error\(/);
  assert.match(source,/isBuiltinAvatar\(p\.avatar_path\)/);
});


test('exact city and town entry is shared by profiles and discovery', async()=>{
  const profile=await read('js/profile-page.js');
  const discovery=await read('js/companions-page.js');
  const publish=await read('js/listing-publish.js');
  const migration=await read('supabase/migrations/20261008180738_exact_city_town_profile_discovery.sql');

  assert.match(profile,/city_name/);
  assert.match(profile,/city_name.*value/);
  assert.match(await read('profile.html'), /<input[^>]*id="city_name"/);
  assert.doesNotMatch(profile,/browse_public_city_suggestions/);
  assert.match(discovery,/browse_public_companions_v3/);
  assert.match(discovery,/p_city:/);
  assert.match(discovery,/browse_public_city_suggestions/);
  assert.match(publish,/city_name/);
  assert.match(migration,/add column if not exists city_name text/);
  assert.match(migration,/browse_public_companions_v2/);
});

test('important schema migrations are tracked in GitHub', async()=>{
  const names=await readdir(path.join(root,'supabase','migrations'));
  for(const suffix of [
    'allow_builtin_profile_avatars.sql',
    'edge_function_rate_limits.sql',
    'expand_pan_india_district_coverage.sql',
    'exact_city_town_profile_discovery.sql',
    'allow_owner_photo_cleanup.sql',
  ]){
    assert.ok(names.some(name=>name.endsWith(suffix)),suffix+' is missing');
  }
});


test('public Edge Functions keep server-side abuse controls', async()=>{
  const visitor=await read('supabase/functions/track-site-visit/index.ts');
  assert.match(visitor,/site-visit-hour/);
  assert.match(visitor,/site-visit-day/);
  assert.match(visitor,/site-visitor-new-day/);
  assert.match(visitor,/p_limit:5/);
  assert.match(visitor,/originAllowed/);
  assert.match(visitor,/key\.startsWith\("sb_secret_"\)/);
  assert.match(visitor,/headers\.delete\("Authorization"\)/);
  assert.ok(visitor.indexOf('SUPABASE_SECRET_KEYS') < visitor.indexOf('SUPABASE_SERVICE_ROLE_KEY'),'track-site-visit must prefer modern secret keys over legacy service_role JWTs');

  const support=await read('supabase/functions/submit-support/index.ts');
  assert.match(support,/support-hour/);
  assert.match(support,/support-day/);
  assert.match(support,/website/);
  assert.match(support,/originAllowed/);
});


test('ad placements stay in safe test mode until real unit IDs are configured', async()=>{
  const config=await read('js/ads-config.js');
  assert.match(config,/testMode:true/);
  for(const slot of ['home-mid']){
    assert.match(config,new RegExp("'"+slot+"'"));
  }

  const ads=await read('js/ads.js');
  assert.match(ads,/MutationObserver/);
  assert.match(ads,/adsbygoogle/);

  const companions=await read('js/companions-page.js');
  assert.doesNotMatch(companions,/directory-inline/);
  assert.match(companions,/booked=1/);

  const bookings=await read('js/bookings-page.js');
  assert.doesNotMatch(bookings,/data-ad-slot=["']booking-confirm/); // Keep confirmation free of ad placements.
  assert.match(bookings,/Your booking request is sent/);
});


test('profile and chat photos are compressed before upload', async()=>{
  const compressor=await read('js/image-compress.js');
  assert.match(compressor,/maxBytes=480\*1024/);
  assert.match(compressor,/image\/webp/);
  assert.match(compressor,/MAX_SOURCE_PIXELS/);
  assert.match(compressor,/50\*1024\*1024/);

  const chat=await read('js/chat-page.js');
  assert.match(chat,/compressImageFile/);
  assert.match(chat,/maxBytes:480\*1024/);
  assert.doesNotMatch(chat,/Photo must be 5 MB or smaller/);

  const profile=await read('js/profile-page.js');
  assert.match(profile,/compressImageFile/);
  assert.match(profile,/maxBytes:220\*1024,maxDimension:800,minDimension:480/);
  assert.doesNotMatch(profile,/under 5 MB/);
});


test('favorites, sharing, discovery sorting and cancellation reasons are wired', async()=>{
  const companions=await read('js/companions-page.js');
  assert.match(companions,/companion_favorites/);
  assert.match(companions,/browse_public_companions/);
  assert.match(companions,/navigator\.share/);
  assert.match(companions,/saved-only/);
  assert.match(companions,/price_asc/);
  assert.match(companions,/rating/);

  const cancel=await read('js/booking-cancel.js');
  assert.match(cancel,/plan_changed/);
  assert.match(cancel,/safety_concern/);

  const bookings=await read('js/bookings-page.js');
  const requests=await read('js/requests-page.js');
  assert.match(bookings,/cancel_reason/);
  assert.match(requests,/Cancel Request/);

  const migration=await read('supabase/migrations/20261006182143_favorites_discovery_and_cancel_reasons.sql');
  assert.match(migration,/create table if not exists public\.companion_favorites/);
  assert.match(migration,/browse_public_companions/);
  assert.match(migration,/cancel_reason/);
});


test('sensitive Edge Functions never restore wildcard CORS', async()=>{
  const slugs=[
    'push-subscription',
    'send-booking-push',
    'open-view-once-photo',
    'mark-chat-read',
    'admin-dashboard-stats',
    'submit-support',
    'delete-my-account',
    'track-site-visit',
    'send-nearby-email',
    'send-nearby-push',
    'send-booking-email',
    'admin-users-list',
    'admin-maintenance',
  ];
  for(const slug of slugs){
    const source=await read('supabase/functions/'+slug+'/index.ts');
    assert.doesNotMatch(source,/Access-Control-Allow-Origin["']?\s*:\s*["']\*["']/,slug+' must not allow every browser origin');
    assert.match(source,/(?:(?:originAllowed|isAllowed|allowed)\(|(?:ORIGINS|origins)\.has\(origin\))/,slug+' must keep an explicit trusted-origin check');
  }
});

test('browser code never contains server-side Supabase secrets', async()=>{
  const entries=await readdir(path.join(root,'js'),{withFileTypes:true});
  for(const entry of entries){
    if(!entry.isFile()||!entry.name.endsWith('.js'))continue;
    const source=await read('js/'+entry.name);
    assert.doesNotMatch(source,/sb_secret_[A-Za-z0-9_-]+/,entry.name+' contains a Supabase secret key');
    assert.doesNotMatch(source,/SUPABASE_SERVICE_ROLE_KEY/,entry.name+' references a server-only service role key');
  }
});

test('saved-companion table keeps least-privilege grants', async()=>{
  const migration=await read('supabase/migrations/20261006183854_revoke_excess_companion_favorites_privileges.sql');
  assert.match(migration,/revoke\s+truncate,\s*trigger,\s*references/i);
  assert.match(migration,/companion_favorites/);
});


test('premium built-in avatars use optimized WebP assets', async()=>{
  const avatars=await read('js/avatar-utils.js');
  for(const id of ['male-1','male-2','male-3','female-1','female-2','female-3']){
    assert.match(avatars,new RegExp('assets/avatar-'+id+'\\.webp\\?v=20261007-1'));
  }
  assert.doesNotMatch(avatars,/avatar-(?:male|female)-[123]\.svg/);
});
