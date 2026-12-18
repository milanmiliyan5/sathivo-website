import {createClient} from "npm:@supabase/supabase-js@2.116.0";
const origins=new Set(["https://sathivo.co","https://www.sathivo.co","https://app.sathivo.co"]);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
Deno.serve(async req=>{
 const origin=req.headers.get("origin")??"";
 const headers={"Access-Control-Allow-Origin":origins.has(origin)?origin:"https://sathivo.co","Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"authorization, apikey, x-client-info, content-type, x-booking-id","Vary":"Origin","Cache-Control":"no-store"};
 const json=(status:number,value:unknown)=>Response.json(value,{status,headers});
 if(origin&&!origins.has(origin))return json(403,{error:"Origin not allowed"});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return json(405,{error:"Method not allowed"});
 // Explicitly disabled until private TURN deployment is approved.
 if(Deno.env.get("SATHIVO_VIDEO_CALLS_ENABLED")!=="true")return json(503,{error:"Video calls unavailable"});
 const bearer=req.headers.get("authorization")??"",booking=req.headers.get("x-booking-id")??"";
 if(!/^Bearer\s+\S+$/i.test(bearer)||!uuid.test(booking))return json(401,{error:"Sign in required"});
 try{
  const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_ANON_KEY");
  const secret=Deno.env.get("SATHIVO_TURN_SHARED_SECRET");
  const urls=(Deno.env.get("SATHIVO_TURN_URLS")??"").split(",").map(x=>x.trim()).filter(Boolean);
  if(!url||!key||!secret||!urls.length||urls.some(x=>!/^turns?:[^\s]+$/i.test(x)))return json(503,{error:"Relay unavailable"});
  const caller=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:bearer}}});
  const {data,error}=await caller.auth.getUser(bearer.replace(/^Bearer\s+/i,""));
  if(error||!data.user)return json(401,{error:"Sign in required"});
  const available=await caller.rpc("booking_video_available",{p_booking:booking});
  if(available.error||available.data!==true)return json(403,{error:"Video calls unavailable"});
  // Coturn REST credentials are short-lived and tied to this authenticated member.
  const username=Math.floor(Date.now()/1000+420)+":"+data.user.id;
  const hmac=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-1"},false,["sign"]);
  const digest=new Uint8Array(await crypto.subtle.sign("HMAC",hmac,new TextEncoder().encode(username)));
  return json(200,{iceServers:[{urls,username,credential:btoa(String.fromCharCode(...digest))}]});
 }catch{return json(503,{error:"Relay unavailable"});}
});
