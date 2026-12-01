import { createClient } from "npm:@supabase/supabase-js@2.116.0";
const origins=new Set(["https://sathivo.co","https://www.sathivo.co","https://app.sathivo.co","https://milanmiliyan5.github.io"]);
const local=(o:string)=>/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);
function headers(req:Request){const origin=req.headers.get("origin")||"";return {"Access-Control-Allow-Origin":origins.has(origin)||local(origin)?origin:"https://sathivo.co","Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"authorization, apikey, x-client-info, content-type","Vary":"Origin","Cache-Control":"no-store"};}
function json(req:Request,body:Record<string,unknown>,status=200){return Response.json(body,{status,headers:headers(req)});}
function key(env:string,legacy:string){const v=Deno.env.get(legacy);if(v)return v;try{return JSON.parse(Deno.env.get(env)||"{}").default||"";}catch{return "";}}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
Deno.serve(async(req)=>{
 const origin=req.headers.get("origin")||"";
 if(origin&&!origins.has(origin)&&!local(origin))return json(req,{error:"Origin not allowed"},403);
 if(req.method==="OPTIONS")return new Response("ok",{headers:headers(req)});
 if(req.method!=="POST")return json(req,{error:"Method not allowed"},405);
 try{
  const body=await req.json();const url=Deno.env.get("SUPABASE_URL")||"";
  const serverKey=key("SUPABASE_SECRET_KEYS","SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!serverKey)throw Error("Configuration unavailable");
  const admin=createClient(url,serverKey,{auth:{persistSession:false,autoRefreshToken:false}});
  let messageId:string|null=null;
  if(body?.action==="sweep"){
   const token=req.headers.get("x-sathivo-scheduler")||"";
   if(token.length!==72)return json(req,{error:"Unauthorized"},401);
   const {data,error}=await admin.rpc("sathivo_view_once_scheduler_auth",{p_token:token});
   if(error||data!==true)return json(req,{error:"Unauthorized"},401);
  }else if(body?.action==="close"){
   if(typeof body.message_id!=="string"||!uuid.test(body.message_id))return json(req,{error:"Invalid message"},400);
   const auth=req.headers.get("authorization")||"";
   const token=auth.replace(/^Bearer\s+/i,"").trim();
   if(!token||token===auth)return json(req,{error:"Sign in required"},401);
   const caller=createClient(url,key("SUPABASE_PUBLISHABLE_KEYS","SUPABASE_ANON_KEY"),{global:{headers:{Authorization:auth}},auth:{persistSession:false,autoRefreshToken:false}});
   const {data:identity,error:identityError}=await caller.auth.getUser(token);
   if(identityError||!identity.user)return json(req,{error:"Invalid session"},401);
   const {data:closed,error}=await admin.rpc("sathivo_view_once_close",{p_message_id:body.message_id,p_receiver:identity.user.id});
   if(error)throw error;
   if(closed!==true)return json(req,{ok:true});
   messageId=body.message_id;
  }else{return json(req,{error:"Invalid action"},400);}
  const {data:rows,error:listError}=await admin.rpc("sathivo_view_once_cleanup_candidates",{p_limit:messageId?1:20,p_message_id:messageId});
  if(listError)throw listError;
  let removed=0,failed=0;
  for(const row of rows||[]){
   try{
    // Re-read eligibility immediately before each Storage API deletion.
    const {data:allowed,error:checkError}=await admin.rpc("sathivo_view_once_cleanup_candidates",{p_limit:1,p_message_id:row.message_id});
    if(checkError)throw checkError;
    if(!allowed?.some((x:{message_id:string,photo_path:string})=>x.message_id===row.message_id&&x.photo_path===row.photo_path))continue;
    const {error:removeError}=await admin.storage.from("booking-chat-photos").remove([row.photo_path]);
    if(removeError)throw removeError;
    const {error:resultError}=await admin.rpc("sathivo_view_once_record_result",{p_message_id:row.message_id,p_ok:true});
    if(resultError)throw resultError;
    removed++;
   }catch{
    failed++;
    await admin.rpc("sathivo_view_once_record_result",{p_message_id:row.message_id,p_ok:false,p_error:"Storage cleanup or verification failed"});
   }
  }
  return json(req,{ok:true,removed,failed});
 }catch{return json(req,{error:"Retention service unavailable"},503);}
});