\set ON_ERROR_STOP on
-- Disposable CI database ONLY. No actual Supabase connection or user data.
DO $$ BEGIN
  IF current_database() <> 'sathivo_marketplace_ci' THEN
    RAISE EXCEPTION 'Marketplace fixture requires its dedicated CI database';
  END IF;
END $$;
BEGIN;
SET LOCAL statement_timeout = '20s';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END $$;
CREATE SCHEMA auth;
CREATE SCHEMA private;
CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.booking_requests(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,customer_id uuid NOT NULL REFERENCES auth.users(id),status text NOT NULL DEFAULT 'pending');
CREATE TABLE public.booking_messages(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,sender_id uuid NOT NULL REFERENCES auth.users(id),body text NOT NULL);
ALTER TABLE public.booking_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_messages ENABLE ROW LEVEL SECURITY;
-- Minimal fixture policies; not a substitute for production booking/chat RLS tests.
CREATE POLICY own_booking ON public.booking_requests TO authenticated USING (customer_id=auth.uid()) WITH CHECK (customer_id=auth.uid());
CREATE POLICY own_message ON public.booking_messages TO authenticated USING (sender_id=auth.uid()) WITH CHECK (sender_id=auth.uid());
CREATE POLICY server_message ON public.booking_messages TO service_role WITH CHECK (true);
GRANT USAGE ON SCHEMA auth TO authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.booking_requests,public.booking_messages TO authenticated;
GRANT INSERT ON public.booking_messages TO service_role;
\ir ../supabase/migrations/20261226111226_marketplace_write_rate_limits.sql

INSERT INTO auth.users VALUES ('00000000-0000-4000-8000-000000000001'),('00000000-0000-4000-8000-000000000002'),('00000000-0000-4000-8000-000000000003');
-- Seed future window boundaries solely in this fixture to avoid a clock-boundary
-- race during exact-limit assertions. Reset tests explicitly use expired windows.
INSERT INTO private.marketplace_write_limits(actor_id,scope,window_start,hits)
SELECT '00000000-0000-4000-8000-000000000001'::uuid,scope,clock_timestamp()+interval '1 day',hits
FROM (VALUES ('booking_hour',29),('booking_day',30),('message_minute',59),('message_hour',60)) AS v(scope,hits);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
DO $$ BEGIN
  INSERT INTO public.booking_requests(customer_id) VALUES(auth.uid());
  BEGIN
    INSERT INTO public.booking_requests(customer_id) VALUES(auth.uid());
    RAISE EXCEPTION '31st booking bypassed hourly limit';
  EXCEPTION WHEN SQLSTATE 'PT429' THEN NULL; END;
  INSERT INTO public.booking_messages(sender_id,body) VALUES(auth.uid(),'fixture');
  BEGIN
    INSERT INTO public.booking_messages(sender_id,body) VALUES(auth.uid(),'fixture');
    RAISE EXCEPTION '61st message bypassed minute limit';
  EXCEPTION WHEN SQLSTATE 'PT429' THEN NULL; END;
  UPDATE public.booking_requests SET status='accepted' WHERE customer_id=auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Existing booking transition blocked by rate limit'; END IF;
  BEGIN
    INSERT INTO public.booking_messages(sender_id,body) VALUES('00000000-0000-4000-8000-000000000003','forged');
    RAISE EXCEPTION 'Fixture RLS allowed a forged sender';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
INSERT INTO public.booking_requests(customer_id) VALUES(auth.uid());
INSERT INTO public.booking_messages(sender_id,body) VALUES(auth.uid(),'independent');
RESET ROLE;
DO $$ BEGIN
  IF (SELECT hits FROM private.marketplace_write_limits WHERE actor_id='00000000-0000-4000-8000-000000000001' AND scope='booking_hour') IS DISTINCT FROM 30 THEN RAISE EXCEPTION 'Hourly booking count incorrect'; END IF;
  IF (SELECT hits FROM private.marketplace_write_limits WHERE actor_id='00000000-0000-4000-8000-000000000001' AND scope='message_minute') IS DISTINCT FROM 60 THEN RAISE EXCEPTION 'Minute message count incorrect'; END IF;
  IF EXISTS(SELECT 1 FROM private.marketplace_write_limits WHERE actor_id='00000000-0000-4000-8000-000000000003') THEN RAISE EXCEPTION 'Rejected forged insert left rate counters'; END IF;
  IF (SELECT count(*) FROM public.booking_requests)<>2 OR (SELECT count(*) FROM public.booking_messages)<>2 THEN RAISE EXCEPTION 'Unexpected persisted write count'; END IF;
  IF EXISTS(SELECT 1 FROM (VALUES('anon'),('authenticated'),('service_role')) r(role_name) WHERE has_table_privilege(role_name,'private.marketplace_write_limits','SELECT,INSERT,UPDATE,DELETE') OR has_function_privilege(role_name,'private.consume_marketplace_write_limit(uuid,text)','EXECUTE') OR has_function_privilege(role_name,'private.guard_marketplace_write_rate()','EXECUTE')) THEN RAISE EXCEPTION 'Private rate internals exposed'; END IF;
END $$;

-- Long-window rejection must roll back the otherwise successful short-window increment.
UPDATE private.marketplace_write_limits SET hits=60 WHERE actor_id='00000000-0000-4000-8000-000000000001' AND scope='booking_day';
UPDATE private.marketplace_write_limits SET window_start=clock_timestamp()-interval '2 hours' WHERE actor_id='00000000-0000-4000-8000-000000000001' AND scope='booking_hour';
UPDATE private.marketplace_write_limits SET hits=600 WHERE actor_id='00000000-0000-4000-8000-000000000001' AND scope='message_hour';
UPDATE private.marketplace_write_limits SET window_start=clock_timestamp()-interval '2 minutes' WHERE actor_id='00000000-0000-4000-8000-000000000001' AND scope='message_minute';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
DO $$ BEGIN
  BEGIN INSERT INTO public.booking_requests(customer_id) VALUES(auth.uid()); RAISE EXCEPTION 'Daily limit bypass'; EXCEPTION WHEN SQLSTATE 'PT429' THEN NULL; END;
END $$;
RESET ROLE;
-- Server-verified writes (e.g. voice) are also subject to the actual message trigger.
SET LOCAL ROLE service_role;
DO $$ BEGIN
  BEGIN INSERT INTO public.booking_messages(sender_id,body) VALUES('00000000-0000-4000-8000-000000000001','server fixture'); RAISE EXCEPTION 'Server message hourly limit bypass'; EXCEPTION WHEN SQLSTATE 'PT429' THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
  IF (SELECT hits FROM private.marketplace_write_limits WHERE actor_id='00000000-0000-4000-8000-000000000001' AND scope='booking_hour') IS DISTINCT FROM 30 THEN RAISE EXCEPTION 'Rejected booking changed short-window count'; END IF;
  IF (SELECT hits FROM private.marketplace_write_limits WHERE actor_id='00000000-0000-4000-8000-000000000001' AND scope='message_minute') IS DISTINCT FROM 60 THEN RAISE EXCEPTION 'Rejected message changed short-window count'; END IF;
END $$;
UPDATE private.marketplace_write_limits SET window_start=clock_timestamp()-interval '2 days' WHERE actor_id='00000000-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;
INSERT INTO public.booking_requests(customer_id) VALUES(auth.uid());
INSERT INTO public.booking_messages(sender_id,body) VALUES(auth.uid(),'after expiry');
RESET ROLE;
DO $$ BEGIN
  IF (SELECT count(*) FROM private.marketplace_write_limits WHERE actor_id='00000000-0000-4000-8000-000000000001' AND hits=1)<>4 THEN RAISE EXCEPTION 'Expired windows did not reset'; END IF;
END $$;
-- Remove fixture records first as their minimal FK does not model the account-deletion RPC.
DELETE FROM public.booking_requests WHERE customer_id='00000000-0000-4000-8000-000000000001';
DELETE FROM public.booking_messages WHERE sender_id='00000000-0000-4000-8000-000000000001';
DELETE FROM auth.users WHERE id='00000000-0000-4000-8000-000000000001';
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM private.marketplace_write_limits WHERE actor_id='00000000-0000-4000-8000-000000000001') THEN RAISE EXCEPTION 'Deleted account rate counters survived'; END IF;
  IF (SELECT count(*) FROM private.marketplace_write_limits WHERE actor_id='00000000-0000-4000-8000-000000000002')<>4 THEN RAISE EXCEPTION 'Independent account counters disappeared'; END IF;
END $$;
SELECT 'Marketplace integration: limits, rollback, authenticated/server writes, expiry, private grants and account cascade passed' AS result;
ROLLBACK;
