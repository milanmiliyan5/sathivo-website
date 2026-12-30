import { createClient } from "npm:@supabase/supabase-js@2.116.0";

const allowedOrigins = new Set([
  "https://sathivo.co",
  "https://www.sathivo.co",
  "https://app.sathivo.co",
  "https://milanmiliyan5.github.io",
]);
function originAllowed(origin:string){
  return allowedOrigins.has(origin) || /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(origin);
}
function corsHeaders(req:Request){
  const origin=req.headers.get("origin")??"";
  return {
    "Access-Control-Allow-Origin": originAllowed(origin) ? origin : "https://sathivo.co",
    "Vary":"Origin",
    "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods":"POST, OPTIONS",
  };
}
function serverKey() {
  // Prefer Supabase's modern secret key. Unlike the legacy service_role JWT,
  // sb_secret keys have no issued-at timestamp, so internal database calls
  // cannot fail because of transient clock skew ("JWT issued at future").
  const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      const secret = parsed?.default;
      if (typeof secret === "string" && secret.startsWith("sb_secret_")) return secret;
    } catch {}
  }
  // Compatibility fallback for projects that have not created secret keys yet.
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
}
function createAdminClient(url:string,key:string){
  const options:any={auth:{persistSession:false,autoRefreshToken:false}};
  options.global={fetch:async (input:RequestInfo|URL,init:RequestInit={})=>{
    const headers=new Headers(init.headers);
    // Secret keys only belong in apikey, not a Bearer JWT.
    if(key.startsWith("sb_secret_")&&headers.get("Authorization")===`Bearer ${key}`)headers.delete("Authorization");
    const request={...init,headers};
    const response=await fetch(input,request);
    // Only PostgREST's explicit pre-execution clock rejection is safe to
    // replay. Never retry ambiguous write failures or a consumed stream.
    if(response.status!==401||init.signal?.aborted||input instanceof Request||
       (init.body!=null&&typeof init.body!=="string"))return response;
    const target=new URL(input);
    if(target.origin!==new URL(url).origin||!target.pathname.startsWith("/rest/v1/"))return response;
    const reason=await response.clone().json().catch(()=>null);
    if(reason?.code!=="PGRST303"||reason.message!=="JWT issued at future")return response;
    await new Promise(resolve=>setTimeout(resolve,1100));
    if(init.signal?.aborted)return response;
    await response.body?.cancel().catch(()=>{});
    return fetch(input,request);
  }};
  return createClient(url,key,options);
}
function indiaDate() {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit" }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map(p => [p.type,p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}
async function sha256(value:string) {
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,"0")).join("");
}
async function requestFingerprint(req:Request,key:string){
  const ip=(req.headers.get("x-forwarded-for")??req.headers.get("cf-connecting-ip")??req.headers.get("x-real-ip")??"unknown").split(",")[0].trim().slice(0,96);
  const ua=(req.headers.get("user-agent")??"unknown").slice(0,300);
  const lang=(req.headers.get("accept-language")??"").slice(0,120);
  const material=new TextEncoder().encode(ip+"|"+ua+"|"+lang);
  const cryptoKey=await crypto.subtle.importKey("raw",new TextEncoder().encode(key),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const sig=await crypto.subtle.sign("HMAC",cryptoKey,material);
  return [...new Uint8Array(sig)].map(b=>b.toString(16).padStart(2,"0")).join("");
}
async function withinLimits(admin:any,keyHash:string){
  const [hour,day]=await Promise.all([
    admin.rpc("consume_edge_rate_limit_server",{p_scope:"site-visit-hour",p_key_hash:keyHash,p_window_seconds:3600,p_limit:200}),
    admin.rpc("consume_edge_rate_limit_server",{p_scope:"site-visit-day",p_key_hash:keyHash,p_window_seconds:86400,p_limit:2000}),
  ]);
  if(hour.error)throw hour.error;if(day.error)throw day.error;
  return hour.data===true&&day.data===true;
}

Deno.serve(async req=>{
  const headers=corsHeaders(req);
  if(req.method==="OPTIONS")return new Response("ok",{headers});
  if(req.method!=="POST")return Response.json({error:"Method not allowed"},{status:405,headers});
  const origin=req.headers.get("origin")??"";
  if(origin&&!originAllowed(origin))return Response.json({error:"Origin not allowed"},{status:403,headers});
  try{
    const body=await req.json();
    const visitorId=String(body?.visitor_id??"").trim();
    let page=String(body?.page??"").trim().slice(0,120);
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(visitorId))
      return Response.json({error:"Invalid visitor id"},{status:400,headers});
    if(!page||!/^[a-z0-9._\/-]+$/i.test(page))page="unknown";

    const url=Deno.env.get("SUPABASE_URL")??"",key=serverKey();
    if(!url||!key)throw new Error("Server configuration unavailable");
    const admin=createAdminClient(url,key);
    const fingerprint=await requestFingerprint(req,key);
    if(!await withinLimits(admin,fingerprint)){
      return Response.json({ok:true,throttled:true},{headers:{...headers,"Content-Type":"application/json","Cache-Control":"no-store"}});
    }

    const visitorHash=await sha256(visitorId),now=new Date().toISOString(),date=indiaDate();

    // A client-generated UUID is useful for browser uniqueness, but it must not let one
    // device manufacture unlimited "new visitors". Existing visitors can refresh freely
    // within the normal request limits; brand-new visitor IDs are capped per fingerprint.
    const existing=await admin.from("site_visitors").select("visitor_hash").eq("visitor_hash",visitorHash).maybeSingle();
    if(existing.error)throw existing.error;
    if(!existing.data){
      const fresh=await admin.rpc("consume_edge_rate_limit_server",{
        p_scope:"site-visitor-new-day",p_key_hash:fingerprint,p_window_seconds:86400,p_limit:5
      });
      if(fresh.error)throw fresh.error;
      if(fresh.data!==true){
        return Response.json({ok:true,throttled:true},{headers:{...headers,"Content-Type":"application/json","Cache-Control":"no-store"}});
      }
    }

    const [allTime,daily]=await Promise.all([
      admin.from("site_visitors").upsert({visitor_hash:visitorHash,last_seen:now,last_page:page},{onConflict:"visitor_hash"}),
      admin.from("site_daily_visitors").upsert({visit_date:date,visitor_hash:visitorHash,last_seen:now,last_page:page},{onConflict:"visit_date,visitor_hash"})
    ]);
    if(allTime.error)throw allTime.error;if(daily.error)throw daily.error;
    return Response.json({ok:true},{headers:{...headers,"Content-Type":"application/json","Cache-Control":"no-store"}});
  }catch(error){
    console.error(error instanceof Error?error.message:JSON.stringify(error));
    return Response.json({error:"Could not record visit"},{status:500,headers});
  }
});
