import {createClient} from "npm:@supabase/supabase-js@2.116.0";
function json(status:number,body:Record<string,unknown>){return Response.json(body,{status,headers:{"Cache-Control":"no-store"}});}
async function equalSecret(a:string,b:string){
 const encoder=new TextEncoder();
 const [x,y]=await Promise.all([crypto.subtle.digest("SHA-256",encoder.encode(a)),crypto.subtle.digest("SHA-256",encoder.encode(b))]);
 const left=new Uint8Array(x),right=new Uint8Array(y);let diff=0;
 for(let i=0;i<left.length;i++)diff|=left[i]^right[i];
 return diff===0;
}
Deno.serve(async req=>{
 if(req.method!=="POST")return json(405,{error:"Method not allowed"});
 const configured=Deno.env.get("SATHIVO_VOICE_CLEANUP_SECRET")??"";
 const supplied=req.headers.get("x-sathivo-cleanup-secret")??"";
 if(configured.length<32||!supplied||!await equalSecret(configured,supplied))return json(403,{error:"Forbidden"});
 if(Deno.env.get("SATHIVO_VOICE_CLEANUP_ENABLED")!=="true")return json(503,{error:"Cleanup disabled"});
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!key)return json(503,{error:"Cleanup unavailable"});
 const admin=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 try{
  const {data,error}=await admin.rpc("booking_voice_cleanup_candidates",{p_limit:25});
  if(error)return json(503,{error:"Cleanup unavailable"});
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
