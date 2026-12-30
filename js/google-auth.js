import {createAuthFetch} from './auth-transport.js?v=20261228-session-1';

// Isolated Google PKCE flow. Never accept a session/token from the URL.
export const googleRedirect='https://sathivo.co/account.html';
const attemptKey='sathivo.google.attempt.v1';
const storageKey='sathivo.google.pkce.v1';
const verifierKey=storageKey+'-code-verifier';
const ttl=10*60*1000;

export function inspectGoogleReturn(href,storage,now=Date.now()){
 const url=new URL(href);
 const canonical=url.origin==='https://sathivo.co'&&url.pathname==='/account.html';
 const query=url.searchParams;
 const fragment=new URLSearchParams(url.hash.slice(1));
 const unsafe=['access_token','refresh_token','token_hash','id_token','provider_token','provider_refresh_token'].some(k=>query.has(k)||fragment.has(k));
 const callback=query.has('code')||query.has('error')||query.has('error_code')||fragment.has('error')||fragment.has('code')||unsafe;
 let started=0;
 try{started=Number(storage.getItem(attemptKey));}catch{}
 const pending=started>0&&now>=started&&now-started<ttl;
 const code=query.getAll('code');
 return {test:canonical&&query.get('google-test')==='1'&&!callback,callback,
  code:canonical&&pending&&!unsafe&&!query.has('error')&&!query.has('error_code')&&!fragment.has('error')&&!url.hash&&code.length===1&&/^[A-Za-z0-9_-]{16,256}$/.test(code[0])?code[0]:null};
}
export function createGooglePkceClient(sdk,config,storage){
 // Only the PKCE verifier survives navigation; temporary OAuth tokens stay in memory.
 const memory=new Map();
 const adapter={
  getItem:key=>key===verifierKey?storage.getItem(key):memory.get(key)??null,
  setItem:(key,value)=>{if(key===verifierKey)storage.setItem(key,value);else memory.set(key,value);},
  removeItem:key=>{if(key===verifierKey)storage.removeItem(key);else memory.delete(key);}
 };
 return sdk.createClient(config.supabaseUrl,config.publishableKey,{
  global:{fetch:createAuthFetch({supabaseUrl:config.supabaseUrl})},
  auth:{
  flowType:'pkce',persistSession:true,autoRefreshToken:false,detectSessionInUrl:false,storageKey,storage:adapter,
  experimental:{appendPkceFlowIdToRedirects:false}
 }});
}
export function clearGoogleAttempt(storage){
 try{storage.removeItem(attemptKey);storage.removeItem(verifierKey);}catch{}
}
export async function beginGoogle({client,mainAuth,storage,backendUrl,now=Date.now()}){
 const prior=await mainAuth.getSession();
 if(prior.error||prior.data?.session)throw Error('Sign out before using Google sign-in.');
 clearGoogleAttempt(storage);
 try{
  storage.setItem(attemptKey,String(now));
  const {data,error}=await client.auth.signInWithOAuth({provider:'google',options:{
   redirectTo:googleRedirect,scopes:'openid email profile',queryParams:{prompt:'select_account'},skipBrowserRedirect:true
  }});
  if(error||!data?.url||!storage.getItem(verifierKey))throw Error('Google sign-in could not start.');
  const target=new URL(data.url);
  if(target.origin!==new URL(backendUrl).origin||target.pathname!=='/auth/v1/authorize'||target.searchParams.get('code_challenge_method')!=='s256'||!target.searchParams.get('code_challenge'))throw Error('Unexpected Google authorization response.');
  return target.href;
 }catch{clearGoogleAttempt(storage);throw Error('Google sign-in could not start. Please try again or use email and password.');}
}
export async function finishGoogle({client,mainAuth,storage,code}){
 if(!code){clearGoogleAttempt(storage);throw Error('Google sign-in was cancelled or expired. Please try again.');}
 try{
  // Consume the local marker once; the SDK checks the verifier during exchange.
  storage.removeItem(attemptKey);
  const existing=await mainAuth.getSession();
  if(existing.error||existing.data?.session)throw Error('Another session is already signed in.');
  const result=await client.auth.exchangeCodeForSession(code);
  const session=result.data?.session;
  if(result.error||!session?.access_token||!session.refresh_token)throw Error('Code exchange failed.');
  const verified=await client.auth.getUser();
  const user=verified.data?.user;
  if(verified.error||!user?.id||!user.email_confirmed_at||!user.email||user.id!==session.user?.id||!user.identities?.some(i=>i.provider==='google'))throw Error('Google identity could not be verified.');
  const profile=await client.from('member_profiles').select('adult_confirmed,boundaries_accepted,setup_stage').eq('user_id',user.id).maybeSingle();
  if(profile.error)throw Error('Could not verify your profile.');
  const latest=await mainAuth.getSession();
  if(latest.error||latest.data?.session)throw Error('Another session is already signed in.');
  const adopted=await mainAuth.setSession({access_token:session.access_token,refresh_token:session.refresh_token});
  if(adopted.error||adopted.data?.user?.id!==user.id)throw Error('Session could not be restored.');
  return {user,needsSetup:!profile.data||profile.data.adult_confirmed!==true||profile.data.boundaries_accepted!==true||profile.data.setup_stage!=='complete'};
 }catch{throw Error('Google sign-in could not be completed. Please try again or use email and password.');}
 finally{clearGoogleAttempt(storage);}
}
