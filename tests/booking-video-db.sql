\set ON_ERROR_STOP on
-- CI-only fixture; do not run against a live database.
-- Always switch away from the runner's starting database, even if the fixture is repeated.
SELECT 'sathivo_video_ci_'||replace(gen_random_uuid()::text,'-','') AS video_ci_db \gset
CREATE DATABASE :"video_ci_db";
\connect :video_ci_db
DO $$ BEGIN
 IF current_database() NOT LIKE 'sathivo_video_ci_%' THEN RAISE EXCEPTION 'Isolated video fixture requires a test database'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END $$;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth TO authenticated,anon;
CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE TABLE public.booking_requests(id uuid PRIMARY KEY, customer_id uuid,companion_id uuid,status text);
CREATE TABLE public.user_blocks(blocker_id uuid,blocked_id uuid);
CREATE TABLE public.founder_member_restrictions(user_id uuid,restricted boolean);
CREATE TABLE public.member_profiles(user_id uuid PRIMARY KEY,display_name text,adult_confirmed boolean,boundaries_accepted boolean);
CREATE TABLE public.platform_admins(user_id uuid,role text);
CREATE PUBLICATION supabase_realtime;
-- Stub only the scheduler registration; cleanup itself is called and tested below.
CREATE SCHEMA cron;
CREATE FUNCTION cron.schedule(text,text,text) RETURNS bigint LANGUAGE sql AS $$ SELECT 1::bigint $$;
\ir ../supabase/staged/booking-video-pilot.sql
\ir ../supabase/staged/booking-video-guardrails.sql
\ir ../supabase/staged/booking-video-notifications.sql
INSERT INTO auth.users VALUES
 ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002'),('00000000-0000-4000-8000-000000000003'),('00000000-0000-4000-8000-000000000004');
INSERT INTO public.member_profiles VALUES
 ('00000000-0000-4000-8000-000000000001','Customer',true,true),('00000000-0000-4000-8000-000000000002','Companion',true,true);
INSERT INTO public.platform_admins VALUES('00000000-0000-4000-8000-000000000004','owner');
INSERT INTO public.booking_requests VALUES
 ('00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','accepted'),
 ('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','pending');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
DO $$ BEGIN
 IF public.booking_video_available('00000000-0000-4000-8000-000000000010') THEN RAISE EXCEPTION 'Default must be closed'; END IF;
END $$;
RESET ROLE;
-- Replace the pilot check, then run the entire call lifecycle without enrollment.
CREATE SCHEMA IF NOT EXISTS private;
CREATE TABLE private.sathivo_age_screenings(user_id uuid PRIMARY KEY,eligible boolean);
\ir ../supabase/staged/booking-video-accepted.sql
DO $$
DECLARE b uuid:='00000000-0000-4000-8000-000000000010';
 a uuid:='00000000-0000-4000-8000-000000000001';
 r uuid:='00000000-0000-4000-8000-000000000002';
 fresh uuid:=gen_random_uuid();
BEGIN
 IF NOT sathivo_video_internal.eligible(b,a) OR NOT sathivo_video_internal.eligible(b,r)
    OR sathivo_video_internal.eligible(b,NULL) THEN RAISE EXCEPTION 'Existing booking eligibility'; END IF;
 INSERT INTO public.booking_requests VALUES(fresh,a,r,'pending');
 IF sathivo_video_internal.eligible(fresh,a) THEN RAISE EXCEPTION 'Pending booking'; END IF;
 UPDATE public.booking_requests SET status='accepted' WHERE id=fresh;
 IF NOT sathivo_video_internal.eligible(fresh,a) OR NOT sathivo_video_internal.eligible(fresh,r)
    THEN RAISE EXCEPTION 'Newly accepted booking'; END IF;
 UPDATE public.booking_requests SET status='completed' WHERE id=fresh;
 IF sathivo_video_internal.eligible(fresh,a) THEN RAISE EXCEPTION 'Completed booking'; END IF;
 DELETE FROM public.booking_requests WHERE id=fresh;
 INSERT INTO public.founder_member_restrictions VALUES(r,true);
 IF sathivo_video_internal.eligible(b,a) THEN RAISE EXCEPTION 'Restricted receiver'; END IF;
 DELETE FROM public.founder_member_restrictions WHERE user_id=r;
 INSERT INTO public.user_blocks VALUES(r,a);
 IF sathivo_video_internal.eligible(b,a) THEN RAISE EXCEPTION 'Reverse block'; END IF;
 DELETE FROM public.user_blocks WHERE blocker_id=r;
 INSERT INTO private.sathivo_age_screenings VALUES(a,false);
 IF sathivo_video_internal.eligible(b,r) THEN RAISE EXCEPTION 'Rejected age check'; END IF;
 DELETE FROM private.sathivo_age_screenings WHERE user_id=a;
 UPDATE public.member_profiles SET adult_confirmed=false WHERE user_id=a;
 IF sathivo_video_internal.eligible(b,r) THEN RAISE EXCEPTION 'Adult declaration missing'; END IF;
 UPDATE public.member_profiles SET adult_confirmed=true,boundaries_accepted=false WHERE user_id=a;
 IF sathivo_video_internal.eligible(b,r) THEN RAISE EXCEPTION 'Boundaries not accepted'; END IF;
 UPDATE public.member_profiles SET boundaries_accepted=true WHERE user_id=a;
END $$;
SET ROLE anon;
DO $$ BEGIN
 BEGIN PERFORM public.booking_video_available('00000000-0000-4000-8000-000000000010'); RAISE EXCEPTION 'Anon RPC accessible'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
DO $$ BEGIN
 IF public.booking_video_available('00000000-0000-4000-8000-000000000010') THEN RAISE EXCEPTION 'Unrelated member allowed'; END IF;
 IF public.booking_video_reserve_relay('00000000-0000-4000-8000-000000000010') THEN RAISE EXCEPTION 'Unrelated relay allowed'; END IF;
 IF (public.booking_video_action('00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000099')->>'available')::boolean THEN RAISE EXCEPTION 'Unrelated state accessible'; END IF;
 BEGIN PERFORM public.booking_video_admin_history(); RAISE EXCEPTION 'Non-owner history accessible'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Not authorized' THEN RAISE; END IF; END;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
DO $$
DECLARE b uuid:='00000000-0000-4000-8000-000000000010'; tab uuid:='00000000-0000-4000-8000-000000000021'; result jsonb;
BEGIN
 IF NOT public.booking_video_available(b) THEN RAISE EXCEPTION 'Accepted booking unavailable'; END IF;
 FOR i IN 1..4 LOOP IF NOT public.booking_video_reserve_relay(b) THEN RAISE EXCEPTION 'Relay reservation failed'; END IF; END LOOP;
 IF public.booking_video_reserve_relay(b) THEN RAISE EXCEPTION 'Relay rate limit failed'; END IF;
 IF public.booking_video_available('00000000-0000-4000-8000-000000000011') THEN RAISE EXCEPTION 'Pending booking available'; END IF;
 result:=public.booking_video_action(b,tab,'receive',null,false);
 IF (result->>'receive')::boolean OR NOT (result->>'peer_receive')::boolean THEN RAISE EXCEPTION 'Receive settings not independent'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
DO $$
DECLARE b uuid:='00000000-0000-4000-8000-000000000010'; tab uuid:='00000000-0000-4000-8000-000000000022'; result jsonb;
BEGIN
 result:=public.booking_video_action(b,tab);
 IF NOT (result->>'receive')::boolean OR (result->>'peer_receive')::boolean THEN RAISE EXCEPTION 'Peer OFF not visible'; END IF;
 BEGIN PERFORM public.booking_video_action(b,tab,'start',null,null,'v=0 fake'); RAISE EXCEPTION 'OFF receiver could be called'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Video calls are off' THEN RAISE; END IF; END;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
DO $$
DECLARE b uuid:='00000000-0000-4000-8000-000000000010'; tab uuid:='00000000-0000-4000-8000-000000000021'; result jsonb;
BEGIN
 PERFORM public.booking_video_action(b,tab,'receive',null,true);
 result:=public.booking_video_action(b,tab,'start',null,null,'v=0 fake offer');
 IF result#>>'{call,status}'<>'ringing' OR NOT (result#>>'{call,owned}')::boolean THEN RAISE EXCEPTION 'Ringing not created'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
DO $$
DECLARE b uuid:='00000000-0000-4000-8000-000000000010'; tab uuid:='00000000-0000-4000-8000-000000000022'; result jsonb; cid uuid;
BEGIN
 result:=public.booking_video_action(b,tab);
 cid:=(result#>>'{call,id}')::uuid;
 IF result#>>'{call,offer}'<>'v=0 fake offer' OR NOT (result#>>'{call,incoming}')::boolean THEN RAISE EXCEPTION 'Call offer absent'; END IF;
 result:=public.booking_video_action(b,tab,'answer',cid,null,'v=0 fake answer');
 IF result#>>'{call,status}'<>'connecting' THEN RAISE EXCEPTION 'Answer not accepted'; END IF;
 BEGIN PERFORM public.booking_video_action(b,'00000000-0000-4000-8000-000000000099','connected',cid); RAISE EXCEPTION 'Other tab connected'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Call unavailable' THEN RAISE; END IF; END;
 PERFORM public.booking_video_action(b,tab,'connected',cid);
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
DO $$
DECLARE b uuid:='00000000-0000-4000-8000-000000000010'; tab uuid:='00000000-0000-4000-8000-000000000021'; result jsonb; cid uuid;
BEGIN
 result:=public.booking_video_action(b,tab);
 cid:=(result#>>'{call,id}')::uuid;
 IF result#>>'{call,answer}'<>'v=0 fake answer' THEN RAISE EXCEPTION 'Answer missing'; END IF;
 result:=public.booking_video_action(b,tab,'connected',cid);
 IF result#>>'{call,status}'<>'active' OR extract(epoch FROM ((result#>>'{call,expires_at}')::timestamptz-(result#>>'{call,started_at}')::timestamptz))<>300 THEN RAISE EXCEPTION 'Five minute timeout incorrect'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM sathivo_video_internal.calls WHERE offer IS NOT NULL OR answer IS NOT NULL) THEN RAISE EXCEPTION 'Signal not removed'; END IF;
END $$;
UPDATE sathivo_video_internal.calls SET expires_at=clock_timestamp()-interval '1 second';
SELECT sathivo_video_internal.cleanup();
DO $$ BEGIN IF EXISTS(SELECT 1 FROM sathivo_video_internal.calls WHERE status<>'expired') THEN RAISE EXCEPTION 'Cleanup failed'; END IF; END $$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',false);
DO $$ DECLARE result jsonb; BEGIN result:=public.booking_video_admin_history(); IF jsonb_array_length(result)<>1 OR result#>>'{0,status}'<>'expired' OR result->0?'offer' THEN RAISE EXCEPTION 'Admin history invalid'; END IF; END $$;
RESET ROLE;
-- Fill all 20 test-only call slots, across synthetic booking rows, then reject an extra call.
INSERT INTO public.booking_requests(id,customer_id,companion_id,status)
 SELECT gen_random_uuid(),'00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','accepted' FROM generate_series(1,20);
INSERT INTO sathivo_video_internal.calls(booking_id,caller_id,receiver_id,caller_tab,status,expires_at)
 SELECT id,customer_id,companion_id,gen_random_uuid(),'ringing',clock_timestamp()+interval '1 minute'
 FROM public.booking_requests WHERE id NOT IN('00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000011');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
DO $$ BEGIN
 BEGIN
  PERFORM public.booking_video_action('00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000021','start',null,null,'v=0 fake offer');
  RAISE EXCEPTION 'Capacity cap failed';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Video call capacity reached. Please try again later.' THEN RAISE; END IF; END;
END $$;
RESET ROLE;
DELETE FROM public.booking_requests WHERE id NOT IN('00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000011');
INSERT INTO public.user_blocks VALUES('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
DO $$ BEGIN IF public.booking_video_available('00000000-0000-4000-8000-000000000010') THEN RAISE EXCEPTION 'Blocked booking available'; END IF; END $$;
RESET ROLE;
SELECT 'Booking video isolated fixture passed' AS result;

-- Push test: fixtures only; claims never send external notifications.
DELETE FROM public.user_blocks;
INSERT INTO sathivo_video_internal.calls(id,booking_id,caller_id,receiver_id,caller_tab,status,expires_at)
 VALUES('00000000-0000-4000-8000-000000000070','00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000021','ringing',clock_timestamp()+interval '35 seconds');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
DO $$ BEGIN
 IF public.booking_video_incoming() IS NOT NULL THEN RAISE EXCEPTION 'Unrelated receiver exposed'; END IF;
 IF has_function_privilege('public.booking_video_claim_push(uuid,uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'Client can claim pushes'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
DO $$ BEGIN IF public.booking_video_incoming() IS NOT NULL THEN RAISE EXCEPTION 'Caller sees incoming alert'; END IF; END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
DO $$ DECLARE r jsonb:=public.booking_video_incoming(); BEGIN
 IF r IS NULL OR r->>'call_id'<>'00000000-0000-4000-8000-000000000070' OR r?'offer' OR r?'answer' THEN RAISE EXCEPTION 'Receiver alert invalid'; END IF;
END $$;
RESET ROLE;
SET ROLE service_role;
DO $$ DECLARE b uuid:='00000000-0000-4000-8000-000000000010'; c uuid:='00000000-0000-4000-8000-000000000070'; a uuid:='00000000-0000-4000-8000-000000000001'; r jsonb; BEGIN
 IF public.booking_video_claim_push(b,c,'00000000-0000-4000-8000-000000000003') IS NOT NULL THEN RAISE EXCEPTION 'Wrong sender could claim'; END IF;
 r:=public.booking_video_claim_push(b,c,a);
 IF r IS NULL OR r->>'receiver_id'<>'00000000-0000-4000-8000-000000000002' THEN RAISE EXCEPTION 'Valid call claim failed'; END IF;
 IF public.booking_video_claim_push(b,c,a) IS NOT NULL THEN RAISE EXCEPTION 'Duplicate push allowed'; END IF;
END $$;
RESET ROLE;
UPDATE sathivo_video_internal.calls SET push_claimed_at=null WHERE id='00000000-0000-4000-8000-000000000070';
INSERT INTO sathivo_video_internal.preferences(booking_id,user_id,receive)
 VALUES('00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000002',false)
 ON CONFLICT(booking_id,user_id) DO UPDATE SET receive=false;
DO $$ BEGIN
 IF public.booking_video_claim_push('00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000070','00000000-0000-4000-8000-000000000001') IS NOT NULL THEN RAISE EXCEPTION 'OFF receiver push allowed'; END IF;
END $$;
UPDATE sathivo_video_internal.preferences SET receive=true;
INSERT INTO public.user_blocks VALUES('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002');
DO $$ BEGIN
 IF public.booking_video_claim_push('00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000070','00000000-0000-4000-8000-000000000001') IS NOT NULL THEN RAISE EXCEPTION 'Blocked push allowed'; END IF;
END $$;
DELETE FROM public.user_blocks;
UPDATE sathivo_video_internal.calls SET expires_at=clock_timestamp()-interval '1 second' WHERE id='00000000-0000-4000-8000-000000000070';
DO $$ BEGIN
 IF public.booking_video_claim_push('00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000070','00000000-0000-4000-8000-000000000001') IS NOT NULL THEN RAISE EXCEPTION 'Expired push allowed'; END IF;
END $$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
DO $$ BEGIN IF public.booking_video_incoming() IS NOT NULL THEN RAISE EXCEPTION 'Expired alert shown'; END IF; END $$;
RESET ROLE;
SELECT 'Booking video push isolated fixture passed' AS result;

-- Only synthetic records and queue metadata, never real pushes.
ALTER TABLE auth.users ADD COLUMN banned_until timestamptz;
ALTER TABLE public.booking_requests ADD COLUMN requested_for timestamptz;
CREATE TABLE public.booking_reviews(id uuid PRIMARY KEY,booking_id uuid,reviewer_id uuid,companion_id uuid);
CREATE TABLE public.companion_listings(public_id uuid PRIMARY KEY,user_id uuid,published boolean,moderation_status text);
CREATE TABLE public.notifications(id uuid PRIMARY KEY,user_id uuid,kind text,title text,body text,link text);
CREATE SCHEMA extra_web_push_internal;
CREATE TABLE extra_web_push_internal.events (
 id bigint generated always as identity primary key,
 kind text not null check(kind in ('meeting','review','feature','publish')),
 event_key text not null,target_user_id uuid not null,subject_id uuid,meeting_at timestamptz,title text not null,body text not null,url text not null,
 created_at timestamptz not null default now(),expires_at timestamptz not null default (now()+interval '1 day'),claimed_at timestamptz,finished_at timestamptz,sent integer,failed integer,
 unique(kind,event_key,target_user_id)
);
\ir ../supabase/staged/booking-video-missed-notifications.sql
-- Previous synthetic call is still ringing but expired; transition only after migration.
SELECT sathivo_video_internal.cleanup();
DO $$ BEGIN
 IF (SELECT count(*) FROM public.notifications WHERE title='Missed video call' AND user_id='00000000-0000-4000-8000-000000000002')<>1 THEN RAISE EXCEPTION 'Receiver bell notification missing'; END IF;
 IF (SELECT count(*) FROM extra_web_push_internal.events WHERE kind='missed_video')<>1 THEN RAISE EXCEPTION 'Missed push not queued'; END IF;
 IF NOT EXISTS(SELECT 1 FROM extra_web_push_internal.events e WHERE e.kind='missed_video' AND extra_web_push_internal.valid_event(e)) THEN RAISE EXCEPTION 'Valid missed push rejected'; END IF;
END $$;
-- Repeated updates do not create another notification.
UPDATE sathivo_video_internal.calls SET status='missed' WHERE id='00000000-0000-4000-8000-000000000070';
DO $$ BEGIN
 IF (SELECT count(*) FROM public.notifications)<>1 OR (SELECT count(*) FROM extra_web_push_internal.events)<>1 THEN RAISE EXCEPTION 'Duplicate missed call notification'; END IF;
END $$;
-- Blocking or turning Receive OFF before delivery suppresses queued push.
UPDATE sathivo_video_internal.preferences SET receive=false;
DO $$ BEGIN IF EXISTS(SELECT 1 FROM extra_web_push_internal.events e WHERE extra_web_push_internal.valid_event(e)) THEN RAISE EXCEPTION 'OFF queued missed push allowed'; END IF; END $$;
UPDATE sathivo_video_internal.preferences SET receive=true;
INSERT INTO public.user_blocks VALUES('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002');
DO $$ BEGIN IF EXISTS(SELECT 1 FROM extra_web_push_internal.events e WHERE extra_web_push_internal.valid_event(e)) THEN RAISE EXCEPTION 'Blocked queued missed push allowed'; END IF; END $$;
DELETE FROM public.user_blocks;
-- Declined, ended, failed, connecting/active expiry, and receive OFF must not create missed alerts.
DO $$
DECLARE
 b uuid:='00000000-0000-4000-8000-000000000010'; a uuid:='00000000-0000-4000-8000-000000000001'; r uuid:='00000000-0000-4000-8000-000000000002'; cid uuid; new_status text;
BEGIN
 FOREACH new_status IN ARRAY ARRAY['declined','ended','failed','expired'] LOOP
  INSERT INTO sathivo_video_internal.calls(booking_id,caller_id,receiver_id,caller_tab,status,expires_at)
   VALUES(b,a,r,gen_random_uuid(),'ringing',clock_timestamp()-interval '1 second') RETURNING id INTO cid;
  UPDATE sathivo_video_internal.calls SET status=new_status,ended_at=clock_timestamp() WHERE id=cid;
 END LOOP;
 INSERT INTO sathivo_video_internal.calls(booking_id,caller_id,receiver_id,caller_tab,status,expires_at)
   VALUES(b,a,r,gen_random_uuid(),'ringing',clock_timestamp()-interval '1 second') RETURNING id INTO cid;
 UPDATE sathivo_video_internal.preferences SET receive=false WHERE booking_id=b AND user_id=r;
 UPDATE sathivo_video_internal.calls SET status='missed',ended_at=clock_timestamp() WHERE id=cid;
 IF (SELECT count(*) FROM public.notifications)<>1 OR (SELECT count(*) FROM extra_web_push_internal.events)<>1 THEN RAISE EXCEPTION 'Non-missed or OFF call created a notification'; END IF;
END $$;
SELECT 'Missed video call notifications isolated fixture passed' AS result;
