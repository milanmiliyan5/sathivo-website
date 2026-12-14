import {createClient} from "npm:@supabase/supabase-js@2.116.0";
import {validateVoiceWav,VOICE_WAV_MAX_BYTES} from "../_shared/voice-wav-validation.mjs";
const origins=new Set(["https://sathivo.co","https://www.sathivo.co","https://app.sathivo.co"]);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bucket="booking-chat-voice";
function headers(req:Request){
 const origin=req.headers.get("origin")??"";
 return {"Access-Control-Allow-Origin":origins.has(origin)?origin:"https://sathivo.co","Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"authorization, apikey, x-client-info, content-type, x-booking-id, x-message-id","Vary":"Origin","Cache-Control":"no-store"};
}
function json(req:Request,status:number,value:Record<string,unknown>){return Response.json(value,{status,headers:headers(req)});}
async function readBounded(req:Request){
 const len=req.headers.get("content-length");
 if(len!==null&&(!/^\d+$/.test(len)||Number(len)>VOICE_WAV_MAX_BYTES))throw Error("size");
 if(!req.body)throw Error("empty");
 const reader=req.body.getReader(),buffer=new Uint8Array(VOICE_WAV_MAX_BYTES);
 let used=0;
 try{
  while(true){const {done,value}=await reader.read();if(done)break;
   if(used+value.length>buffer.length){await reader.cancel();throw Error("size");}
   buffer.set(value,used);used+=value.length;
  }
 }finally{reader.releaseLock();}
 return buffer.subarray(0,used);
}
Deno.serve(async req=>{
 const origin=req.headers.get("origin")??"";
 if(origin&&!origins.has(origin))return json(req,403,{error:"Origin not allowed"});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:headers(req)});
 if(req.method!=="POST")return json(req,405,{error:"Method not allowed"});
 // Keep OFF until database, moderation, deletion, quotas and end-to-end verification are complete.
 if(Deno.env.get("SATHIVO_VOICE_NOTES_ENABLED")!=="true")return json(req,503,{error:"Voice messages are not available"});
 const bearer=req.headers.get("authorization")??"";
 if(!/^Bearer\s+\S+$/i.test(bearer))return json(req,401,{error:"Sign in required"});
 const booking=req.headers.get("x-booking-id")??"",id=req.headers.get("x-message-id")??"";
 if(!uuid.test(booking)||!uuid.test(id))return json(req,400,{error:"Invalid booking or message"});
 if((req.headers.get("content-type")??"").split(";")[0].trim()!=="audio/wav")return json(req,415,{error:"Invalid audio format"});
 try{
  const url=Deno.env.get("SUPABASE_URL"),publicKey=Deno.env.get("SUPABASE_ANON_KEY"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!publicKey||!secret)return json(req,503,{error:"Voice service unavailable"});
  const config={auth:{persistSession:false,autoRefreshToken:false}};
  const caller=createClient(url,publicKey,{...config,global:{headers:{Authorization:bearer}}});
  const {data:identity,error:authError}=await caller.auth.getUser(bearer.replace(/^Bearer\s+/i,""));
  if(authError||!identity.user)return json(req,401,{error:"Sign in required"});
  const actor=identity.user.id,admin=createClient(url,secret,config);
  const {data:b,error:bookingError}=await caller.from("booking_requests").select("id,customer_id,companion_id,status").eq("id",booking).maybeSingle();
  if(bookingError||!b||![b.customer_id,b.companion_id].includes(actor))return json(req,403,{error:"Messaging unavailable"});
  const {data:existing,error:existingError}=await admin.from("booking_messages").select("id,sender_id,booking_id,message_type,deleted_for_everyone_at").eq("id",id).maybeSingle();
  if(existingError)return json(req,503,{error:"Could not confirm message"});
  if(existing){
   if(existing.sender_id===actor&&existing.booking_id===booking&&existing.message_type==="voice"&&!existing.deleted_for_everyone_at)return json(req,200,{ok:true,id});
   return json(req,409,{error:"Message unavailable"});
  }
  if(b.status!=="accepted")return json(req,403,{error:"Messaging unavailable"});
  const [blocks,warnings,restrictions]=await Promise.all([
   admin.from("user_blocks").select("blocker_id").or("and(blocker_id.eq."+b.customer_id+",blocked_id.eq."+b.companion_id+"),and(blocker_id.eq."+b.companion_id+",blocked_id.eq."+b.customer_id+")").limit(1),
   admin.from("account_policy_warnings").select("user_id").eq("user_id",actor).is("acknowledged_at",null).limit(1),
   admin.from("founder_member_restrictions").select("user_id").eq("user_id",actor).eq("restricted",true).limit(1)
  ]);
  if([blocks,warnings,restrictions].some(r=>r.error))return json(req,503,{error:"Could not check messaging access"});
  if([blocks,warnings,restrictions].some(r=>r.data?.length))return json(req,403,{error:"Messaging unavailable"});
  let bytes;try{bytes=await readBounded(req);}catch{return json(req,413,{error:"Audio too large or incomplete"});}
  const validated=validateVoiceWav(bytes);if(!validated)return json(req,400,{error:"Invalid audio or duration exceeds 60 seconds"});
  const path=booking+"/"+actor+"/"+id+".wav";
  const {error:uploadError}=await admin.storage.from(bucket).upload(path,bytes,{contentType:"audio/wav",upsert:false,cacheControl:"60"});
  // An existing object may belong to a concurrent attempt. Never overwrite or delete it here.
  if(uploadError)return json(req,409,{error:"Upload not confirmed; retry after refresh"});
  const {data:committed,error:commitError}=await admin.rpc("commit_booking_voice",{p_actor:actor,p_booking:booking,p_id:id,p_duration:validated.durationMs});
  if(commitError||committed!==id){
   // Keep private unattached audio inaccessible; a separate age-gated orphan cleanup job is a release prerequisite.
   return json(req,commitError?.code==="42501"?403:503,{error:"Message not confirmed"});
  }
  return json(req,200,{ok:true,id});
 }catch{return json(req,503,{error:"Voice service unavailable"});}
});
