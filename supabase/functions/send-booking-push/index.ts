import { createClient } from "npm:@supabase/supabase-js@2.116.0";
import webpush from "npm:web-push@3.6.7";
import { deliverAndroid } from "./fcm.ts";
import { retryDelay, retryOnce } from "./retry.mjs";

type Outcome = "sent"|"failed"|"unknown"|"invalid"|"skipped"|"no_device";
type RetryJob = {channel:"web"|"android";wait:number;run:()=>Promise<Outcome>};
type Tracker = {rows:{channel:string;phase:string;outcome:string}[];jobs:RetryJob[];allowRetry:boolean};
const observe=(t:Tracker|undefined,channel:string,outcome:Outcome)=>t?.rows.push({channel,phase:"initial",outcome});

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

let vapidReady = false;

async function ensureVapid(admin) {
  if (vapidReady) return;
  const { data, error } = await admin.rpc("get_vapid_config_server");
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  const publicKey = String(row?.public_key ?? "");
  const privateKey = String(row?.private_key ?? "");
  if (publicKey.length !== 87 || privateKey.length < 40) {
    throw new Error("Web Push configuration unavailable");
  }
  webpush.setVapidDetails("mailto:no-reply@auth.sathivo.co", publicKey, privateKey);
  vapidReady = true;
}

function publishableKey() {
  const raw = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed.default) return parsed.default;
    } catch {}
  }
  return Deno.env.get("SUPABASE_ANON_KEY") ?? "";
}

function serverKey() {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed.default) return parsed.default;
    } catch {}
  }
  return "";
}

function bookingMessage(event, b) {
  if (event === "request") return {
    target: b.companion_id,
    title: "New booking request",
    body: `${b.customer_display_name || "Someone"} sent you a ${b.category} request${b.offered_hourly_rate ? ` with an offer of ₹${Number(b.offered_hourly_rate).toLocaleString("en-IN")}/hour` : ""}.`,
    url: `requests.html?id=${b.id}`,
  };
  if (event === "accepted") return {
    target: b.customer_id,
    title: "Request accepted ✅",
    body: `${b.companion_display_name || "Your companion"} accepted your request${b.agreed_hourly_rate ? ` at ₹${Number(b.agreed_hourly_rate).toLocaleString("en-IN")}/hour` : ""}. Chat and photo sharing are now open.`,
    url: `chat.html?booking=${b.id}`,
  };
  if (event === "declined") return {
    target: b.customer_id,
    title: "Request declined",
    body: `${b.companion_display_name || "Your companion"} declined your request.`,
    url: `bookings.html?id=${b.id}`,
  };
  if (event === "cancelled") return {
    target: b.customer_id === b._caller ? b.companion_id : b.customer_id,
    title: "Booking cancelled",
    body: "A companionship request was cancelled.",
    url: `bookings.html?id=${b.id}`,
  };
  if (event === "completed") return {
    target: b.customer_id,
    title: "Booking completed",
    body: `${b.companion_display_name || "Your companion"} marked the booking completed.`,
    url: `bookings.html?id=${b.id}`,
  };
  return null;
}

function pushTtl(expiresAt?:string) {
  if(expiresAt===undefined)return 300;
  const remaining=Math.floor((Date.parse(expiresAt)-Date.now())/1000);
  return Number.isFinite(remaining)?Math.max(0,Math.min(35,remaining)):0;
}
async function deliver(admin, target, payload, tracker?:Tracker) {
  await ensureVapid(admin);
  const { data: subscriptions, error: subError } = await admin
    .from("push_subscriptions")
    .select("endpoint,p256dh,auth_key")
    .eq("user_id", target);
  if (subError) throw subError;

  let sent = 0;
  if(!subscriptions?.length)observe(tracker,"web","no_device");
  for (const sub of subscriptions ?? []) {
    const ttl=pushTtl(payload.expires_at);
    if(!ttl)break;
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth_key } },
        JSON.stringify(payload),
        { TTL: ttl, urgency: "high" },
      );
      sent++;observe(tracker,"web","sent");
    } catch (error) {
      const statusCode = Number(error?.statusCode ?? 0);
      if (statusCode === 404 || statusCode === 410) {
        observe(tracker,"web","invalid");
        await admin.from("push_subscriptions").delete().eq("endpoint", sub.endpoint).eq("user_id",target);
      } else {
        observe(tracker,"web",statusCode?"failed":"unknown");
        console.error("Push send failed", statusCode);
        const wait=tracker?.allowRetry?retryDelay(statusCode,error?.headers?.["retry-after"]):null;
        if(wait!==null&&tracker)tracker.jobs.push({channel:"web",wait,run:async()=>{
          const {data:current,error:lookup}=await admin.from("push_subscriptions").select("p256dh,auth_key").eq("endpoint",sub.endpoint).eq("user_id",target).maybeSingle();
          if(lookup)throw lookup;
          if(!current||current.p256dh!==sub.p256dh||current.auth_key!==sub.auth_key)return "skipped";
          try{
            await webpush.sendNotification({endpoint:sub.endpoint,keys:{p256dh:sub.p256dh,auth:sub.auth_key}},JSON.stringify(payload),{TTL:pushTtl(payload.expires_at),urgency:"high"});
            return "sent";
          }catch(retryError){
            const code=Number(retryError?.statusCode??0);
            if(code===404||code===410){await admin.from("push_subscriptions").delete().eq("endpoint",sub.endpoint).eq("user_id",target);return "invalid";}
            return code?"failed":"unknown";
          }
        }});
      }
    }
  }
  return sent;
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
    if (userError || !user) return Response.json({ error: "Invalid session" }, { status: 401, headers: corsHeaders(req) });

    const key = serverKey();
    if (!key) throw new Error("Server key unavailable");
    const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const body = await req.json();
    const event = String(body?.event ?? "");

    if (event === "test") {
      const sent = await deliver(admin, user.id, {
        title: "Sathivo notifications are working ✅",
        body: "You will receive booking and chat updates on this device.",
        url: "notifications.html",
        tag: "sathivo-test",
      });
      return Response.json({ ok: true, sent }, { headers: { ...corsHeaders(req), "Content-Type": "application/json" } });
    }

    const bookingId = String(body?.booking_id ?? "");
    const messageId = String(body?.message_id ?? "");
    const validEvents = ["request","accepted","declined","cancelled","completed","message","video_call"];
    if (!/^[0-9a-f-]{36}$/i.test(bookingId) || !validEvents.includes(event)) {
      return Response.json({ error: "Invalid request" }, { status: 400, headers: corsHeaders(req) });
    }

    const { data: booking, error: bookingError } = await userClient
      .from("booking_requests")
      .select("id,customer_id,companion_id,customer_display_name,companion_display_name,category,status,requested_for,offered_hourly_rate,agreed_hourly_rate")
      .eq("id", bookingId)
      .single();
    if (bookingError || !booking) return Response.json({ error: "Booking unavailable" }, { status: 404, headers: corsHeaders(req) });

    const callerIsCustomer = booking.customer_id === user.id;
    const callerIsCompanion = booking.companion_id === user.id;
    if (!callerIsCustomer && !callerIsCompanion) {
      return Response.json({ error: "Not a booking participant" }, { status: 403, headers: corsHeaders(req) });
    }

    let msg;
    let tagSuffix = event;

    let expiresAt:string|undefined;
    if(event==="video_call"){
      const callId=String(body?.call_id??"");
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(callId)||booking.status!=="accepted"){
        return Response.json({error:"Invalid video call"},{status:400,headers:corsHeaders(req)});
      }
      const {data:claim,error:claimError}=await admin.rpc("booking_video_claim_push",{p_booking:booking.id,p_call:callId,p_actor:user.id});
      if(claimError)throw Error("Video call verification unavailable");
      // Closed/expired/duplicate/blocked or receive-OFF calls do not send anything.
      if(!claim?.receiver_id||!claim.expires_at)return Response.json({ok:true,skipped:true,sent:0,android_sent:0},{headers:corsHeaders(req)});
      expiresAt=String(claim.expires_at);
      if(!pushTtl(expiresAt))return Response.json({ok:true,skipped:true,sent:0,android_sent:0},{headers:corsHeaders(req)});
      const senderName=String((callerIsCustomer?booking.customer_display_name:booking.companion_display_name)||"A Sathivo member").slice(0,80);
      msg={target:claim.receiver_id,title:"Incoming video call",body:senderName+" is calling you.",url:"chat.html?booking="+booking.id};
      tagSuffix="video-"+callId;
    } else if (event === "message") {
      if (!/^[0-9a-f-]{36}$/i.test(messageId) || booking.status !== "accepted") {
        return Response.json({ error: "Invalid message push" }, { status: 400, headers: corsHeaders(req) });
      }
      const { data: chatMessage, error: messageError } = await userClient
        .from("booking_messages")
        .select("id,booking_id,sender_id,message_type")
        .eq("id", messageId)
        .eq("booking_id", bookingId)
        .single();
      if (messageError || !chatMessage) return Response.json({ error: "Message unavailable" }, { status: 404, headers: corsHeaders(req) });
      if (chatMessage.sender_id !== user.id) return Response.json({ error: "Only the sender can trigger this push" }, { status: 403, headers: corsHeaders(req) });

      const target = callerIsCustomer ? booking.companion_id : booking.customer_id;
      const senderName = callerIsCustomer
        ? (booking.customer_display_name || "Your Sathivo connection")
        : (booking.companion_display_name || "Your Sathivo connection");
      const isPhoto = chatMessage.message_type === "image";
      msg = {
        target,
        title: isPhoto ? `New photo from ${senderName}` : `New message from ${senderName}`,
        body: isPhoto ? "A photo was shared in your accepted Sathivo chat." : "You have a new message in your Sathivo chat.",
        url: `chat.html?booking=${booking.id}`,
      };
      tagSuffix = `message-${messageId}`;

      const { error: deliveryError } = await admin.from("push_message_delivery_events").insert({
        message_id: messageId,
        booking_id: booking.id,
        target_user_id: target,
      });
      if (deliveryError?.code === "23505") {
        return Response.json({ ok: true, duplicate: true, sent: 0 }, { headers: { ...corsHeaders(req), "Content-Type": "application/json" } });
      }
      if (deliveryError) throw deliveryError;
    } else {
      const allowed =
        (event === "request" && callerIsCustomer && booking.status === "pending" && Date.parse(booking.requested_for)>Date.now()) ||
        (event === "accepted" && callerIsCompanion && booking.status === "accepted") ||
        (event === "declined" && callerIsCompanion && booking.status === "declined") ||
        (event === "cancelled" && booking.status === "cancelled") ||
        (event === "completed" && callerIsCompanion && booking.status === "completed");
      if (!allowed) return Response.json({ error: "Push event does not match booking state" }, { status: 403, headers: corsHeaders(req) });

      booking._caller = user.id;
      msg = bookingMessage(event, booking);
      if (!msg) return Response.json({ error: "Unsupported event" }, { status: 400, headers: corsHeaders(req) });

      const { error: deliveryError } = await admin.from("push_delivery_events").insert({
        booking_id: booking.id,
        event,
        target_user_id: msg.target,
      });
      if (deliveryError?.code === "23505") {
        return Response.json({ ok: true, duplicate: true, sent: 0 }, { headers: { ...corsHeaders(req), "Content-Type": "application/json" } });
      }
      if (deliveryError) throw deliveryError;
    }

    // A single existing database claim protects both channels from repeated client calls.
    // Channel failures are isolated; FCM does not depend on VAPID or web subscriptions.
    const tag = `sathivo-${booking.id}-${tagSuffix}`;
    const tracker:Tracker={rows:[],jobs:[],allowRetry:["request","accepted","declined","cancelled","completed"].includes(event)};
    const outcomes = await Promise.allSettled([
      deliver(admin, msg.target, {title:msg.title,body:msg.body,url:msg.url,tag,...(expiresAt?{expires_at:expiresAt}:{})},tracker),
      deliverAndroid(admin,msg.target,{event,bookingId:booking.id,url:msg.url,tag,expiresAt},tracker),
    ]);
    if(outcomes[0].status==="rejected")observe(tracker,"web","unknown");
    if(outcomes[1].status==="rejected")observe(tracker,"android","unknown");
    // One aggregated metrics write per dispatch; no identifiers, tokens or message text.
    const save=async(rows:Tracker["rows"])=>{
      if(!rows.length)return;
      const grouped=new Map<string,{channel:string;phase:string;outcome:string;n:number;event:string}>();
      for(const row of rows){const k=row.channel+":"+row.phase+":"+row.outcome;const existing=grouped.get(k);if(existing)existing.n++;else grouped.set(k,{...row,n:1,event});}
      try{const {error}=await admin.from("booking_push_delivery_metrics").insert([...grouped.values()]);if(error)console.error("Booking push metrics unavailable");}catch{console.error("Booking push metrics unavailable");}
    };
    const eligible=async()=>{
      const {data:current,error}=await admin.from("booking_requests").select("status,customer_id,companion_id,requested_for").eq("id",booking.id).maybeSingle();
      if(error||!current||(current.status==="pending"&&!(Date.parse(current.requested_for)>Date.now()))||current.status!==booking.status||current.customer_id!==booking.customer_id||current.companion_id!==booking.companion_id)return false;
      const {data:blocked,error:blockError}=await admin.from("user_blocks").select("blocker_id").or(`and(blocker_id.eq.${booking.customer_id},blocked_id.eq.${booking.companion_id}),and(blocker_id.eq.${booking.companion_id},blocked_id.eq.${booking.customer_id})`).limit(1);
      return !blockError&&!blocked?.length;
    };
    // Retry only the rejected device, never the entire booking or already accepted devices.
    // No retries for video calls, tests, chat messages or ambiguous transport failures.
    const runtime=(globalThis as any).EdgeRuntime;
    if(runtime?.waitUntil){
      runtime.waitUntil((async()=>{
        await save([...tracker.rows,...tracker.jobs.map(j=>({channel:j.channel,phase:"retry",outcome:"scheduled"}))]);
        const results=await Promise.all(tracker.jobs.map(async j=>({channel:j.channel,phase:"retry",outcome:await retryOnce(j,eligible)})));
        await save(results);
      })().catch(()=>console.error("Booking push background task unavailable")));
    }else{
      await save(tracker.rows);
    }
    const sent=outcomes[0].status==="fulfilled"?outcomes[0].value:0;
    const android_sent=outcomes[1].status==="fulfilled"?outcomes[1].value:0;
    if(outcomes.some(result=>result.status==="rejected"))console.error("One or more push channels unavailable");
    return Response.json({ ok: true, sent, android_sent }, { headers: { ...corsHeaders(req), "Content-Type": "application/json" } });
  } catch (error) {
    console.error(error);
    return Response.json({ error: error instanceof Error ? error.message : "Unexpected error" }, { status: 500, headers: corsHeaders(req) });
  }
});
