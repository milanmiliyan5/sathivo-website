import { hasFreshDeletionAuth } from "./fresh-auth.mjs";
import { createClient } from "npm:@supabase/supabase-js@2.116.0";

const allowedOrigins = new Set([
  "https://sathivo.co",
  "https://www.sathivo.co",
  "https://app.sathivo.co",
  "https://milanmiliyan5.github.io",
]);
function originAllowed(origin:string){
  return allowedOrigins.has(origin) || /^http:\/\/(?:localhost|127\\.0\\.0\\.1)(?::\\d+)?$/.test(origin);
}
function corsHeaders(req:Request){
  const origin=req.headers.get("origin")??"";
  return {
    "Access-Control-Allow-Origin": originAllowed(origin) ? origin : "https://sathivo.co",
    "Vary":"Origin",
    "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type, x-retry-count, traceparent, tracestate, baggage",
    "Access-Control-Allow-Methods":"POST, OPTIONS",
  };
}

function publishableKey() {
  const raw = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
  if (raw) {
    try { const parsed = JSON.parse(raw); if (parsed.default) return parsed.default; } catch {}
  }
  return Deno.env.get("SUPABASE_ANON_KEY") ?? "";
}

function serverKey() {
  const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (raw) {
    try { const parsed = JSON.parse(raw); if (parsed.default) return parsed.default; } catch {}
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
}

async function removePrefix(admin,bucketName,prefix) {
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(prefix))throw Error("Invalid cleanup prefix");
  const bucket=admin.storage.from(bucketName),paths=new Set(),folders=[prefix];
  while(folders.length){
    const folder=folders.pop();
    for(let offset=0;;offset+=100){
      const {data,error}=await bucket.list(folder,{limit:100,offset,sortBy:{column:"name",order:"asc"}});
      if(error)throw error;
      for(const item of data??[]){
        if(!item.name||item.name.includes("/")||item.name==="."||item.name==="..")throw Error("Unexpected storage name");
        const path=folder+"/"+item.name;
        if(item.id)paths.add(path);else folders.push(path);
      }
      if((data??[]).length<100)break;
    }
  }
  const files=[...paths];
  for(let i=0;i<files.length;i+=100){
    const {error}=await bucket.remove(files.slice(i,i+100));
    if(error)throw error;
  }
  return files.length;
}

// Only notify the authenticated account owner after a successful deletion.
async function sendDeletionConfirmation(email:string,userId:string):Promise<boolean>{
  try{
    const apiKey=Deno.env.get("RESEND_API_KEY");
    if(!apiKey){console.warn("account_deletion_email_not_configured");return false;}
    const from=Deno.env.get("SATHIVO_DELETION_EMAIL_FROM")||"Sathivo <no-reply@auth.sathivo.co>";
    const response=await fetch("https://api.resend.com/emails",{
      method:"POST",
      headers:{"Authorization":"Bearer "+apiKey,"Content-Type":"application/json","Idempotency-Key":"account-deletion/"+userId},
      body:JSON.stringify({from,to:[email],reply_to:"support@sathivo.co",subject:"Your Sathivo account has been deleted",text:"Hello,\n\nYour Sathivo account has been permanently deleted.\n\nIf you did not request this or need assistance, please contact support@sathivo.co.\n\nThank you,\nTeam Sathivo"}),
      signal:AbortSignal.timeout(8000),
    });
    if(!response.ok){console.warn("account_deletion_email_rejected",response.status);return false;}
    console.info("account_deletion_email_accepted");
    return true;
  }catch{console.warn("account_deletion_email_unavailable");return false;}
}

Deno.serve(async (req) => {
  const origin=req.headers.get("origin")??"";
  if(origin && !originAllowed(origin)){
    return Response.json({error:"Origin not allowed"},{status:403,headers:corsHeaders(req)});
  }
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405, headers: corsHeaders(req) });

  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token) return Response.json({ error: "Sign in required" }, { status: 401, headers: corsHeaders(req) });

    const url = Deno.env.get("SUPABASE_URL") ?? "";
    const userClient = createClient(url, publishableKey(), {
      global: { headers: { Authorization: authHeader } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userError } = await userClient.auth.getUser(token);
    const user = userData.user;
    if (userError || !user?.email) return Response.json({ error: "Invalid session" }, { status: 401, headers: corsHeaders(req) });

    // The existing getUser(token) check identifies the session owner.
    // getClaims also verifies the token before inspecting authentication timestamps.
    const {data: verified, error: claimsError} = await userClient.auth.getClaims(token);
    if (claimsError || !hasFreshDeletionAuth(verified?.claims,user.id,Math.floor(Date.now()/1000))) {
      return Response.json({error:"Verify your password or email code again before deleting your account."},{status:403,headers:corsHeaders(req)});
    }

    const body = await req.json();
    const confirmation = String(body?.confirmation ?? "").trim();
    if (confirmation !== "DELETE") return Response.json({ error: "Type DELETE to confirm" }, { status: 400, headers: corsHeaders(req) });

    const key = serverKey();
    if (!key) throw new Error("Server configuration unavailable");
    const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

    // Snapshot non-identifying analytics before deletion. Analytics failure must not block deletion.
    const allowedReasons = new Set(["no_companions","no_responses","not_interested","technical","privacy_safety","other","not_provided"]);
    const reason = typeof body?.reason === "string" && allowedReasons.has(body.reason) ? body.reason : "not_provided";
    let accountKind = "unknown";
    let feedback = typeof body?.feedback === "string" && reason !== "not_provided" ? body.feedback.trim().slice(0,500) : "";
    // Discard feedback that appears to contain contact information rather than retaining it.
    if (/@|https?:|www\.|(?:\+?\d[\d\s().-]{7,}\d)/i.test(feedback)) feedback = "";
    try {
      const {data: profile,error: profileError} = await admin.from("member_profiles").select("profile_kind,display_name").eq("user_id",user.id).maybeSingle();
      if (!profileError) accountKind = ["customer","companion","both"].includes(profile?.profile_kind) ? profile.profile_kind : "not_set";
      const knownNames = [profile?.display_name,user.user_metadata?.display_name,user.user_metadata?.name,user.user_metadata?.full_name];
      if(knownNames.some(n=>typeof n==="string"&&n.trim().length>=2&&feedback.toLowerCase().includes(n.trim().toLowerCase()))) feedback="";
    } catch { /* leave unknown; never block account deletion */ }
    const created = Date.parse(user.created_at);
    const ageDays = Number.isFinite(created) ? Math.max(0,Math.floor((Date.now()-created)/86400000)) : null;

    const bookingIds:string[]=[];
    for(let offset=0;;offset+=500){
      const {data:bookings,error:bookingError}=await admin.from("booking_requests").select("id").or("customer_id.eq."+user.id+",companion_id.eq."+user.id).order("id").range(offset,offset+499);
      if(bookingError)throw bookingError;
      bookingIds.push(...(bookings??[]).map(b=>b.id));
      if((bookings??[]).length<500)break;
    }
    for(const bookingId of bookingIds)await removePrefix(admin,"booking-chat-photos",bookingId);
    for(const bucketName of ["profile-photos","listing-photos"])await removePrefix(admin,bucketName,user.id);

    await admin.from("support_requests").delete().eq("user_id", user.id);
    await admin.from("support_requests").delete().eq("email", user.email.toLowerCase());

    const { error: deleteError } = await admin.auth.admin.deleteUser(user.id);
    if (deleteError) throw deleteError;

    // Only completed deletions are counted. No account ID or account details are written.
    try {
      const {error: analyticsError} = await admin.from("account_deletion_events").insert({
        account_kind: accountKind, account_age_days: ageDays, reason, feedback: feedback || null,
      });
      if(analyticsError) console.warn("account_deletion_analytics_failed");
    } catch { console.warn("account_deletion_analytics_failed"); }


    const confirmationEmailAccepted=await sendDeletionConfirmation(user.email,user.id);
    return Response.json({ ok: true, confirmationEmailAccepted }, { headers: { ...corsHeaders(req), "Content-Type": "application/json" } });
  } catch (error) {
    console.error("account_delete_failed");
    return Response.json({ error: "Could not delete the account. Please try again or contact support." }, { status: 500, headers: corsHeaders(req) });
  }
});
