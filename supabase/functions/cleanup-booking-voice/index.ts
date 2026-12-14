import {createClient} from "npm:@supabase/supabase-js@2.116.0";
function json(status:number,body:Record<string,unknown>){return Response.json(body,{status,headers:{"Cache-Control":"no-store"}});}
Deno.serve(async req=>{
 if(req.method!=="POST")return json(405,{error:"Method not allowed"});
 const ticket=req.headers.get("x-sathivo-cleanup-ticket")??"";
 if(!/^[0-9a-f]{64}$/.test(ticket))return json(403,{error:"Forbidden"});
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!key)return json(503,{error:"Cleanup unavailable"});
 const admin=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 try{
  const {data:mode,error:authError}=await admin.rpc("consume_voice_cleanup_ticket",{p_token:ticket});
  if(authError||!["dry_run","cleanup"].includes(mode))return json(403,{error:"Forbidden"});
  const {data,error}=await admin.rpc("booking_voice_cleanup_candidates",{p_limit:25});
  if(error)return json(503,{error:"Cleanup unavailable"});
  if(mode==="dry_run")return json(200,{ok:true,dry_run:true,candidates:(data??[]).length});
  let removed=0,failed=0;
  const pathPattern=/^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.wav$/i;
  for(const row of data??[]){
   if(typeof row.voice_path!=="string"||!pathPattern.test(row.voice_path)){failed++;continue;}
   const {error:removeError}=await admin.storage.from("booking-chat-voice").remove([row.voice_path]);
   if(removeError){failed++;continue;}
   if(row.message_id){
    const {error:queueError}=await admin.from("booking_voice_cleanup_queue").delete().eq("message_id",row.message_id).eq("voice_path",row.voice_path);
    if(queueError){failed++;continue;}
   }
   removed++;
  }
  return json(200,{ok:failed===0,removed,failed});
 }catch{return json(503,{error:"Cleanup unavailable"});}
});
