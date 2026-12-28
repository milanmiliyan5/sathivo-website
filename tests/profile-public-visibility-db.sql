\set ON_ERROR_STOP on
-- Run in a separate disposable PostgreSQL database, never against production.
BEGIN;
DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
END $roles$;
CREATE SCHEMA auth;
CREATE SCHEMA sathivo_rpc_internal;
CREATE SCHEMA top_companions_internal;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_setting('request.jwt.claim.role',true) $$;
CREATE FUNCTION public.fixture_id(i integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT ('00000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid $$;
CREATE TABLE auth.users (id uuid PRIMARY KEY,email_confirmed_at timestamptz,banned_until timestamptz);
CREATE TABLE public.member_profiles (user_id uuid PRIMARY KEY,profile_kind text,public_profile_requested boolean,adult_confirmed boolean,boundaries_accepted boolean,display_name text);
CREATE TABLE public.founder_member_restrictions (user_id uuid PRIMARY KEY,restricted boolean);
CREATE TABLE public.platform_admins (user_id uuid PRIMARY KEY,role text);
CREATE TABLE public.companion_listings (
  user_id uuid PRIMARY KEY,public_id uuid UNIQUE,published boolean,moderation_status text,adult_confirmed boolean,boundaries_accepted boolean,email_verified_at timestamptz,
  display_name text,bio text,location_id integer,city_name text,languages text,interests text,categories text[],meeting_mode text,availability text,hourly_rate integer,
  photo_path text,safety_id text,joined_at timestamptz,public_gender text
);
CREATE TABLE public.companion_rating_public(public_id uuid PRIMARY KEY,review_count bigint,average_rating numeric);
CREATE TABLE public.profile_locations(id integer PRIMARY KEY,state text,district text,city text);
CREATE TABLE public.booking_requests(id uuid DEFAULT gen_random_uuid(),companion_public_id uuid,customer_id uuid,companion_id uuid,status text);
CREATE TABLE public.booking_reviews(booking_id uuid,companion_id uuid,reviewer_id uuid,rating smallint,comment text,created_at timestamptz,is_public_comment boolean);
CREATE TABLE public.active_member_badges(user_id uuid);
CREATE TABLE public.user_blocks(blocker_id uuid,blocked_id uuid);
CREATE TABLE top_companions_internal.lifetime_awards(user_id uuid,points integer);
CREATE TABLE top_companions_internal.safety_bonus_awards(user_id uuid,points integer);
CREATE TABLE top_companions_internal.opt_out(user_id uuid);
CREATE TABLE top_companions_internal.snapshot(public_id uuid,points integer,completed_count bigint,review_count bigint,average_rating numeric,calculated_at timestamptz);
GRANT USAGE ON SCHEMA public,auth,sathivo_rpc_internal,top_companions_internal TO anon,authenticated;
GRANT SELECT ON public.companion_listings,public.companion_rating_public,public.profile_locations,public.active_member_badges TO anon,authenticated;
GRANT SELECT ON public.platform_admins TO authenticated;
GRANT INSERT ON public.booking_requests TO authenticated;
ALTER TABLE public.companion_listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.companion_rating_public ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY listings_public_read ON public.companion_listings FOR SELECT TO anon USING (published AND moderation_status='active');
CREATE POLICY listings_authenticated_read ON public.companion_listings FOR SELECT TO authenticated USING (published OR user_id=auth.uid());
CREATE POLICY companion_rating_public_read ON public.companion_rating_public FOR SELECT TO anon,authenticated USING (true);
CREATE POLICY bookings_fixture_insert ON public.booking_requests FOR INSERT TO authenticated WITH CHECK (true);

-- Unrelated admin/RPC dependencies are deliberately omitted; every function exercised below
-- executes against real fixture tables. Production migration validation uses full live schema.
SET LOCAL check_function_bodies=off;
\ir ../supabase/migrations/20261228081631_enforce_public_profile_account_visibility.sql
SET LOCAL check_function_bodies=on;

-- Account 1 and 2 are visible (legacy null and explicit public consent).
-- Accounts 3 through 12 cover restricted, customer-only, private, banned, suspended,
-- unpublished, missing safety acceptance, unconfirmed email, missing auth, missing member.
INSERT INTO auth.users SELECT fixture_id(i),CASE WHEN i=10 THEN NULL ELSE now() END,CASE WHEN i=6 THEN now()+interval '1 day' END FROM generate_series(1,12) i WHERE i<>11;
INSERT INTO member_profiles SELECT fixture_id(i),CASE WHEN i=4 THEN 'customer' WHEN i=2 THEN 'both' ELSE 'companion' END,
  CASE WHEN i=1 THEN NULL WHEN i=5 THEN false ELSE true END,true,i<>9,'Fixture' FROM generate_series(1,12) i WHERE i<>12;
INSERT INTO founder_member_restrictions VALUES (fixture_id(3),true);
INSERT INTO platform_admins VALUES(fixture_id(99),'owner');
INSERT INTO companion_listings
  SELECT fixture_id(i),fixture_id(i+100),i<>8,CASE WHEN i=7 THEN 'suspended' ELSE 'active' END,true,true,now(),
  'Fixture '||i,'Fixture biography',1,'City '||i,'English','Coffee',ARRAY['Coffee'],'both','available',400,'builtin:fixture','fixture',now(),'female'
  FROM generate_series(1,12) i;
INSERT INTO companion_rating_public SELECT public_id,2,4.5 FROM companion_listings;
INSERT INTO active_member_badges SELECT user_id FROM companion_listings;
INSERT INTO top_companions_internal.lifetime_awards SELECT user_id,150 FROM companion_listings;
INSERT INTO top_companions_internal.snapshot SELECT public_id,150,1,2,4.5,now() FROM companion_listings;
INSERT INTO booking_requests(id,companion_public_id,customer_id,companion_id,status)
  SELECT fixture_id(i+200),fixture_id(i+100),fixture_id(99),fixture_id(i),'completed' FROM generate_series(1,12) i;
INSERT INTO booking_reviews SELECT fixture_id(i+200),fixture_id(i),fixture_id(99),5,'Fixture review',now(),true FROM generate_series(1,12) i;

SELECT set_config('request.jwt.claim.role','anon',true);
SET LOCAL ROLE anon;
DO $test$
DECLARE ids uuid[]:=ARRAY(SELECT fixture_id(i+100) FROM generate_series(1,12) i);
BEGIN
  IF (SELECT array_agg(public_id ORDER BY public_id) FROM companion_listings) IS DISTINCT FROM ids[1:2] THEN RAISE EXCEPTION 'Anonymous direct list mismatch'; END IF;
  IF (SELECT count(*) FROM browse_public_companions())<>2 OR (SELECT count(*) FROM browse_public_companions_v2())<>2 OR (SELECT count(*) FROM browse_public_companions_v3())<>2 THEN RAISE EXCEPTION 'Discovery visibility mismatch'; END IF;
  IF EXISTS(SELECT 1 FROM browse_public_companions_v3(p_public_ids=>ids[3:12])) THEN RAISE EXCEPTION 'Explicit public ID filter bypassed visibility'; END IF;
  IF (SELECT count(*) FROM browse_public_city_suggestions())<>2 OR (SELECT count(*) FROM companion_rating_public)<>2 THEN RAISE EXCEPTION 'City or rating disclosure'; END IF;
  IF (SELECT count(*) FROM sathivo_rpc_internal.public_companion_completed_counts(ids))<>2 OR (SELECT count(*) FROM public_active_member_badges(ids))<>2 THEN RAISE EXCEPTION 'Badge or count disclosure'; END IF;
  IF (SELECT count(*) FROM sathivo_rpc_internal.public_companion_review_comments(ids[1]))<>1 OR EXISTS(SELECT 1 FROM sathivo_rpc_internal.public_companion_review_comments(ids[3])) THEN RAISE EXCEPTION 'Review disclosure'; END IF;
  IF top_companions_internal.read_lifetime_points(ids[1])<>150 OR top_companions_internal.read_lifetime_points(ids[3]) IS NOT NULL OR (SELECT count(*) FROM top_companions_internal.read_rankings('active'))<>2 THEN RAISE EXCEPTION 'Ranking or points disclosure'; END IF;
  IF has_table_privilege('public.founder_member_restrictions','SELECT') OR has_table_privilege('public.member_profiles','SELECT') OR has_table_privilege('auth.users','SELECT') THEN RAISE EXCEPTION 'Eligibility helper exposed account data'; END IF;
END $test$;
RESET ROLE;
SELECT set_config('request.jwt.claim.role','authenticated',true),set_config('request.jwt.claim.sub',fixture_id(3)::text,true);
SET LOCAL ROLE authenticated;
DO $test$
BEGIN
  IF (SELECT count(*) FROM companion_listings)<>3 OR NOT EXISTS(SELECT 1 FROM companion_listings WHERE user_id=auth.uid()) THEN RAISE EXCEPTION 'Hidden owner lost access'; END IF;
  IF (SELECT count(*) FROM browse_public_companions_v3())<>2 THEN RAISE EXCEPTION 'Owner browse bypass'; END IF;
  BEGIN
    INSERT INTO booking_requests(companion_public_id,customer_id) VALUES(fixture_id(104),auth.uid());
    RAISE EXCEPTION 'Hidden direct booking unexpectedly allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM create_booking_request_with_offer(fixture_id(104),'Coffee','online',now()+interval '1 day',60);
    RAISE EXCEPTION 'Hidden RPC booking unexpectedly allowed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM<>'Companion is unavailable' THEN RAISE; END IF;
  END;
  INSERT INTO booking_requests(companion_public_id,customer_id) VALUES(fixture_id(101),auth.uid());
END $test$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub',fixture_id(99)::text,true);
SET LOCAL ROLE authenticated;
DO $test$
BEGIN
  IF (SELECT count(*) FROM companion_listings)<>12 OR (SELECT count(*) FROM browse_public_companions_v3())<>2 THEN RAISE EXCEPTION 'Admin direct review or public isolation failed'; END IF;
END $test$;
RESET ROLE;
UPDATE founder_member_restrictions SET restricted=false WHERE user_id=fixture_id(3);
DO $test$
BEGIN
  IF (SELECT count(*) FROM sathivo_rpc_internal.visible_public_listing_ids())<>3 THEN RAISE EXCEPTION 'Restriction release did not restore otherwise eligible profile'; END IF;
  IF (SELECT count(*) FROM companion_listings WHERE published)<>11 OR (SELECT min(hourly_rate) FROM companion_listings)<>400 THEN RAISE EXCEPTION 'Stored listing data altered'; END IF;
END $test$;
ROLLBACK;
\echo 'Profile public visibility regression passed'
