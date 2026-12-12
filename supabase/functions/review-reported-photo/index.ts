import { createClient } from "npm:@supabase/supabase-js@2.116.0";
const origins=new Set(["https://sathivo.co","https://www.sathivo.co","https://app.sathivo.co","https://milanmiliyan5.github.io"]);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function headers(req:Request){
 const origin=req.headers.get("origin")||"";
 return {"Access-Control-Allow-Origin":origins.has(origin)?origin:"https://sathivo.co","Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"authorization, apikey, x-client-info, content-type","Vary":"Origin","Cache-Control":"no-store"};
}
function json(req:Request,body:Record<string,unknown>,status=200){return Response.json(body,{status,headers:headers(req)});}
function key(env:string,legacy:string){const value=Deno.env.get(legacy);if(value)return value;try{return JSON.parse(Deno.env.get(env)||"{}").default||"";}catch{return "";}}
Deno.serve(async(req)=>{
 const origin=req.headers.get("origin")||"";
 if(origin&&!origins.has(origin))return json(req,{error:"Origin not allowed"},403);
 if(req.method==="OPTIONS")return new Response("ok",{headers:headers(req)});
 if(req.method!=="POST")return json(req,{error:"Method not allowed"},405);
 try{
  const auth=req.headers.get("authorization")||"";
  const token=auth.replace(/^Bearer\s+/i,"").trim();
  if(!token||token===auth)return json(req,{error:"Sign in required"},401);
  const url=Deno.env.get("SUPABASE_URL")||"";
  const publishable=key("SUPABASE_PUBLISHABLE_KEYS","SUPABASE_ANON_KEY");
  const secret=key("SUPABASE_SECRET_KEYS","SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!publishable||!secret)throw Error("Configuration unavailable");
  const caller=createClient(url,publishable,{global:{headers:{Authorization:auth}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data:identity,error:identityError}=await caller.auth.getUser(token);
  if(identityError||!identity.user)return json(req,{error:"Invalid session"},401);
  const body=await req.json();
  if(typeof body?.report_id!=="string"||!uuid.test(body.report_id))return json(req,{error:"Invalid report"},400);
  // The RPC verifies owner, exact linked received message, report state, media type,
  // object existence and writes an audit record BEFORE authorizing a preview.
  const {data:path,error}=await caller.rpc("authorize_reported_photo_review",{p_report_id:body.report_id});
  if(error||typeof path!=="string"||!path)return json(req,{error:"Reported photo unavailable or restricted"},403);
  const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:signed,error:signError}=await admin.storage.from("booking-chat-photos").createSignedUrl(path,30);
  if(signError||!signed?.signedUrl)return json(req,{error:"Reported photo no longer available"},404);
  return json(req,{signed_url:signed.signedUrl,expires_in:30});
 }catch{return json(req,{error:"Photo review unavailable"},503);}
});