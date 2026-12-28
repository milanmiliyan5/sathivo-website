\set ON_ERROR_STOP on
-- Disposable isolated CI database only; no real web, FCM, users or bookings.
DO $$ BEGIN IF current_database()<>'sathivo_completion_ci' THEN RAISE EXCEPTION 'Wrong fixture database'; END IF; END $$;
BEGIN;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END $$;
CREATE SCHEMA auth;
CREATE SCHEMA booking_reminder_internal;
CREATE SCHEMA net;
CREATE SCHEMA vault;
CREATE SCHEMA sathivo_rpc_internal;
CREATE TABLE net._http_response(id bigint primary key,status_code integer,timed_out boolean,error_msg text,created timestamptz default clock_timestamp());
CREATE TABLE auth.users(id uuid primary key,banned_until timestamptz);
CREATE TABLE public.booking_requests(id uuid primary key,customer_id uuid,companion_id uuid,status text,requested_for timestamptz,duration_minutes int,created_at timestamptz default now());
CREATE TABLE public.user_blocks(blocker_id uuid,blocked_id uuid);
CREATE TABLE public.notifications(id uuid primary key default gen_random_uuid(),user_id uuid,kind text,title text,body text,link text);
CREATE TABLE booking_reminder_internal.config(id boolean primary key,token_hash text);
CREATE TABLE booking_reminder_internal.events(booking_id uuid references public.booking_requests(id),stage int check(stage between 1 and 9),target_user_id uuid,notification_id uuid,created_at timestamptz default now(),email_due boolean default false,claimed_at timestamptz,finished_at timestamptz,web_push_count int default 0,android_push_count int default 0,primary key(booking_id,stage));
CREATE TABLE vault.decrypted_secrets(name text,decrypted_secret text);
INSERT INTO vault.decrypted_secrets VALUES('sathivo_booking_reminder_scheduler_v1',repeat('a',72));
CREATE TABLE public.fixture_dispatch(id int);
CREATE FUNCTION net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds integer) RETURNS bigint LANGUAGE plpgsql AS $$ BEGIN INSERT INTO public.fixture_dispatch VALUES(1); RETURN 1; END $$;
CREATE FUNCTION booking_reminder_internal.enqueue() RETURNS integer LANGUAGE SQL AS $$ SELECT 0 $$;
INSERT INTO booking_reminder_internal.config VALUES(true,encode(sha256(convert_to(repeat('a',72),'UTF8')),'hex'));
\ir ../supabase/migrations/20261228074356_booking_completion_reminder.sql
-- Mirror production's column-level service grants; do not test the worker as the owner.
GRANT USAGE ON SCHEMA booking_reminder_internal TO service_role;
GRANT SELECT ON booking_reminder_internal.config TO service_role;
GRANT SELECT, UPDATE ON booking_reminder_internal.events TO service_role;
GRANT SELECT (id,customer_id,companion_id,status,created_at) ON public.booking_requests TO service_role;
GRANT SELECT (blocker_id,blocked_id) ON public.user_blocks TO service_role;
\ir ../supabase/migrations/20261228075106_restore_booking_reminder_service_schedule_columns.sql

\ir ../supabase/migrations/20261228075948_owner_notification_failure_monitor.sql

-- Simulated launch time only in fixture.
UPDATE booking_reminder_internal.config SET completion_enabled_at=now()-interval '3 hours';
INSERT INTO auth.users VALUES('00000000-0000-4000-8000-000000000001',null),('00000000-0000-4000-8000-000000000002',null),('00000000-0000-4000-8000-000000000003',now()+interval '1 day'),('00000000-0000-4000-8000-000000000004',null);
INSERT INTO public.user_blocks VALUES('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004');
INSERT INTO public.booking_requests(id,customer_id,companion_id,status,requested_for,duration_minutes)
SELECT ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'00000000-0000-4000-8000-000000000001'::uuid,('00000000-0000-4000-8000-'||lpad(peer::text,12,'0'))::uuid,status,now()+offset_time,60
FROM (VALUES (11,2,'accepted',interval '-100 minutes'),(12,2,'accepted',interval '-95 minutes'),(13,2,'accepted',interval '-70 minutes'),(14,2,'accepted',interval '-5 hours'),(15,2,'pending',interval '-100 minutes'),(16,2,'completed',interval '-100 minutes'),(17,3,'accepted',interval '-100 minutes'),(18,4,'accepted',interval '-100 minutes'),(19,2,'pending',interval '1 hour'),(20,2,'cancelled',interval '-100 minutes')) t(n,peer,status,offset_time);
-- Pending notification already queued; future pending stays eligible; expired pending does not.
INSERT INTO booking_reminder_internal.events(booking_id,stage,target_user_id,notification_id)
SELECT id,1,companion_id,gen_random_uuid() FROM public.booking_requests WHERE id IN ('00000000-0000-4000-8000-000000000015','00000000-0000-4000-8000-000000000019');
DO $$ BEGIN
 IF booking_reminder_internal.tick()<>2 THEN RAISE EXCEPTION 'Expected two eligible completion reminders'; END IF;
 IF (SELECT count(*) FROM fixture_dispatch)<>1 THEN RAISE EXCEPTION 'Scheduler did not dispatch'; END IF;
 IF booking_reminder_internal.enqueue_completion()<>0 THEN RAISE EXCEPTION 'Duplicate completion event'; END IF;
 IF (SELECT count(*) FROM public.notifications WHERE user_id='00000000-0000-4000-8000-000000000002' AND title='Booking completion reminder')<>2 THEN RAISE EXCEPTION 'Wrong notification target or count'; END IF;
 IF (SELECT count(*) FROM public.booking_requests WHERE status='accepted')<>6 THEN RAISE EXCEPTION 'Booking status was changed'; END IF;
 IF EXISTS(SELECT 1 FROM booking_reminder_internal.events WHERE stage=10 AND email_due) THEN RAISE EXCEPTION 'Email unexpectedly enabled'; END IF;
 BEGIN PERFORM public.claim_scheduled_booking_reminders(repeat('b',72)); RAISE EXCEPTION 'Invalid token accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
UPDATE public.booking_requests SET status='completed' WHERE id='00000000-0000-4000-8000-000000000012';
SET LOCAL ROLE service_role;
DO $$ DECLARE n int; BEGIN
 IF has_table_privilege('service_role','public.booking_requests','select') THEN RAISE EXCEPTION 'Overbroad service grant'; END IF;
 SELECT count(*) INTO n FROM public.claim_scheduled_booking_reminders(repeat('a',72)); 
 IF n<>2 THEN RAISE EXCEPTION 'Claim did not distinguish completed, expired and pending'; END IF;
 IF NOT EXISTS(SELECT 1 FROM booking_reminder_internal.events WHERE booking_id='00000000-0000-4000-8000-000000000011' AND stage=10 AND claimed_at IS NOT NULL) THEN RAISE EXCEPTION 'Completion not claimed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM booking_reminder_internal.events WHERE booking_id='00000000-0000-4000-8000-000000000019' AND stage=1 AND claimed_at IS NOT NULL) THEN RAISE EXCEPTION 'Pending path changed'; END IF;
 IF (SELECT count(*) FROM public.claim_scheduled_booking_reminders(repeat('a',72)))<>0 THEN RAISE EXCEPTION 'Duplicate claim'; END IF;
 IF has_function_privilege('authenticated','booking_reminder_internal.enqueue_completion()','execute') OR has_function_privilege('anon','public.claim_scheduled_booking_reminders(text)','execute') THEN RAISE EXCEPTION 'Private scheduler exposed'; END IF;
END $$;
RESET ROLE;
UPDATE booking_reminder_internal.config SET completion_enabled_at=NULL;
DO $$ BEGIN IF booking_reminder_internal.enqueue_completion()<>0 THEN RAISE EXCEPTION 'Disabled completion queue still ran'; END IF; END $$;
-- Simulated provider responses, not real network calls.
INSERT INTO net._http_response(id,status_code) VALUES(1,401);
INSERT INTO booking_reminder_internal.dispatch_health(request_id,requested_at,result)
VALUES(2,clock_timestamp()-interval '1 minute','pending'),
      (3,clock_timestamp()-interval '11 minutes','pending'),
      (4,clock_timestamp()-interval '1 minute','pending'),
      (5,clock_timestamp()-interval '15 days','pending');
INSERT INTO net._http_response(id,status_code) VALUES(2,200);
SELECT booking_reminder_internal.collect_dispatch_health();
DO $audit$
DECLARE s jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM booking_reminder_internal.dispatch_health WHERE request_id=1 AND result='failed' AND http_status=401) THEN RAISE EXCEPTION 'HTTP 401 masked'; END IF;
 IF NOT EXISTS(SELECT 1 FROM booking_reminder_internal.dispatch_health WHERE request_id=2 AND result='ok' AND http_status=200) THEN RAISE EXCEPTION 'HTTP 200 missing'; END IF;
 IF NOT EXISTS(SELECT 1 FROM booking_reminder_internal.dispatch_health WHERE request_id=3 AND result='no_response') THEN RAISE EXCEPTION 'Timeout not recorded'; END IF;
 IF EXISTS(SELECT 1 FROM booking_reminder_internal.dispatch_health WHERE request_id=5) THEN RAISE EXCEPTION 'Retention failed'; END IF;
 s:=booking_reminder_internal.dispatch_health_summary(clock_timestamp());
 IF (s#>>'{http_24h,failed}')::int<>2 OR (s#>>'{http_24h,ok}')::int<>1 OR (s->>'http_pending')::int<>1 THEN RAISE EXCEPTION 'Dispatch summary incorrect: %',s; END IF;
 IF has_table_privilege('authenticated','booking_reminder_internal.dispatch_health','select') OR has_function_privilege('anon','booking_reminder_internal.collect_dispatch_health()','execute') OR has_function_privilege('service_role','booking_reminder_internal.dispatch_health_summary(timestamptz)','execute') THEN RAISE EXCEPTION 'Telemetry exposed'; END IF;
 IF (SELECT count(*) FROM fixture_dispatch)<>1 THEN RAISE EXCEPTION 'Monitoring sent extra HTTP requests'; END IF;
END $audit$;

SELECT 'Completion reminder integration: launch cutoff, grace, one-time enqueue and claim, cancellation, blocks, bans and pending compatibility passed' AS result;
ROLLBACK;
