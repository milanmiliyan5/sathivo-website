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
 // Database RPC is authoritative for public/pilot availability; explicit environment false is an emergency kill switch.
 if(Deno.env.get("SATHIVO_VOICE_NOTES_ENABLED")==="false")return json(req,503,{error:"Voice messages are not available"});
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
  const {data:prepared,error:prepareError}=await admin.rpc("prepare_booking_voice",{p_actor:actor,p_booking:booking,p_id:id});
  if(prepareError)return json(req,prepareError.code==="42501"?403:prepareError.code==="P0001"?429:409,{error:"Voice messaging unavailable or daily limit reached"});
  if(prepared==="existing")return json(req,200,{ok:true,id});
  if(prepared!=="ready")return json(req,503,{error:"Could not reserve voice message"});
  let bytes;try{bytes=await readBounded(req);}catch{return json(req,413,{error:"Audio too large or incomplete"});}
  const validated=validateVoiceWav(bytes);if(!validated)return json(req,400,{error:"Invalid audio or duration exceeds 60 seconds"});
  const path=booking+"/"+actor+"/"+id+".wav";
  const {error:uploadError}=await admin.storage.from(bucket).upload(path,bytes,{contentType:"audio/wav",upsert:false,cacheControl:"60"});
  // A retry may encounter an already uploaded object. Only attach identical bytes.
  if(uploadError){
   const {data:previous,error:readError}=await admin.storage.from(bucket).download(path);
   if(readError||!previous||previous.size!==bytes.length)return json(req,409,{error:"Upload not confirmed; retry after refresh"});
   const stored=new Uint8Array(await previous.arrayBuffer());
   if(!stored.every((value,index)=>value===bytes[index]))return json(req,409,{error:"Recording does not match reserved message"});
  }
  const {data:committed,error:commitError}=await admin.rpc("commit_booking_voice",{p_actor:actor,p_booking:booking,p_id:id,p_duration:validated.durationMs});
  if(commitError||committed!==id){
   // Keep private unattached audio inaccessible; a separate age-gated orphan cleanup job is a release prerequisite.
   return json(req,commitError?.code==="42501"?403:503,{error:"Message not confirmed"});
  }
  return json(req,200,{ok:true,id});
 }catch{return json(req,503,{error:"Voice service unavailable"});}
});
