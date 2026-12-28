\set ON_ERROR_STOP on
-- Minimal isolated fixture. Never run against production.
CREATE SCHEMA auth;
CREATE SCHEMA private;
CREATE ROLE authenticated NOLOGIN;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE TABLE public.platform_admins(user_id uuid);
CREATE TABLE public.user_blocks(blocker_id uuid,blocked_id uuid);
CREATE TABLE public.member_profiles(user_id uuid PRIMARY KEY, display_name text,profile_kind text,hourly_rate integer CHECK(hourly_rate BETWEEN 1 AND 100000));
CREATE TABLE public.companion_listings(public_id uuid PRIMARY KEY,user_id uuid,display_name text,published boolean,moderation_status text,hourly_rate integer CHECK(hourly_rate BETWEEN 1 AND 100000),categories text[],meeting_mode text);
CREATE TABLE public.booking_requests(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),customer_id uuid,companion_id uuid,companion_public_id uuid,customer_display_name text,companion_display_name text,category text,meeting_mode text,requested_for timestamptz,duration_minutes integer,note text,status text DEFAULT 'pending',listed_hourly_rate integer CHECK(listed_hourly_rate BETWEEN 1 AND 100000),offered_hourly_rate integer CHECK(offered_hourly_rate BETWEEN 1 AND 100000),agreed_hourly_rate integer CHECK(agreed_hourly_rate BETWEEN 1 AND 100000),created_at timestamptz DEFAULT now(),updated_at timestamptz,cancel_reason text,cancel_note text,cancelled_by uuid,cancelled_at timestamptz);
ALTER TABLE public.booking_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY bookings_create_customer ON public.booking_requests FOR INSERT TO authenticated WITH CHECK (false);
CREATE POLICY read_fixture ON public.booking_requests FOR SELECT TO authenticated USING (auth.uid() IN (customer_id,companion_id));
CREATE POLICY update_fixture ON public.booking_requests FOR UPDATE TO authenticated USING (auth.uid() IN (customer_id,companion_id)) WITH CHECK (auth.uid() IN (customer_id,companion_id));
GRANT USAGE ON SCHEMA auth,private TO authenticated;
GRANT SELECT ON public.companion_listings,public.member_profiles,public.user_blocks,public.platform_admins TO authenticated;
GRANT SELECT,INSERT,UPDATE ON public.booking_requests TO authenticated;
CREATE OR REPLACE FUNCTION private.enforce_booking_transition()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  uid uuid := auth.uid();
  is_admin boolean;
  cancelling boolean := old.status in ('pending','accepted') and new.status = 'cancelled' and new.status is distinct from old.status;
begin
  select exists(select 1 from public.platform_admins a where a.user_id=uid) into is_admin;

  if new.customer_id is distinct from old.customer_id
     or new.companion_id is distinct from old.companion_id
     or new.companion_public_id is distinct from old.companion_public_id
     or new.category is distinct from old.category
     or new.meeting_mode is distinct from old.meeting_mode
     or new.requested_for is distinct from old.requested_for
     or new.duration_minutes is distinct from old.duration_minutes
     or new.note is distinct from old.note
     or new.created_at is distinct from old.created_at
     or new.listed_hourly_rate is distinct from old.listed_hourly_rate
     or new.offered_hourly_rate is distinct from old.offered_hourly_rate then
    raise exception 'Booking details cannot be changed after the request is sent';
  end if;

  if new.agreed_hourly_rate is distinct from old.agreed_hourly_rate then
    raise exception 'The agreed rate is set automatically when a request is accepted';
  end if;

  if not cancelling and (
    new.cancel_reason is distinct from old.cancel_reason
    or new.cancel_note is distinct from old.cancel_note
    or new.cancelled_by is distinct from old.cancelled_by
    or new.cancelled_at is distinct from old.cancelled_at
  ) then
    raise exception 'Cancellation details can only be set while cancelling a booking';
  end if;

  if not is_admin and not (current_user = 'postgres' and old.status = 'completed' and new.status in ('accepted','completed')) then
    if uid = old.customer_id then
      if not (old.status in ('pending','accepted') and new.status='cancelled') then
        raise exception 'Customers can only cancel pending or accepted requests';
      end if;
    elsif uid = old.companion_id then
      if not (
        (old.status='pending' and new.status in ('accepted','declined'))
        or (old.status='accepted' and new.status in ('completed','cancelled'))
      ) then
        raise exception 'This booking status change is not allowed';
      end if;
    else
      raise exception 'Not allowed to change this booking';
    end if;

    if cancelling then
      if coalesce(new.cancel_reason,'') not in ('plan_changed','time_issue','safety_concern','other') then
        raise exception 'Choose a cancellation reason';
      end if;
      if new.cancel_reason='other' and char_length(trim(coalesce(new.cancel_note,''))) < 3 then
        raise exception 'Add a short note for Other';
      end if;
      new.cancelled_by := uid;
      new.cancelled_at := now();
    end if;
  elsif cancelling then
    new.cancelled_by := coalesce(new.cancelled_by,uid);
    new.cancelled_at := coalesce(new.cancelled_at,now());
  end if;

  if old.status='pending' and new.status='accepted' then
    new.agreed_hourly_rate := old.offered_hourly_rate;
  end if;

  new.updated_at := now();
  return new;
end;
$function$;
CREATE TRIGGER booking_transition_guard BEFORE UPDATE ON public.booking_requests FOR EACH ROW EXECUTE FUNCTION private.enforce_booking_transition();
\ir ../backend/free-companionship-staged.sql
\ir ../supabase/migrations/20261228073520_guard_exact_direct_booking_duplicates.sql
CREATE TRIGGER a_sathivo_canonical_listing_hourly_rate BEFORE INSERT OR UPDATE OF hourly_rate,published ON public.companion_listings FOR EACH ROW EXECUTE FUNCTION private.sathivo_canonical_listing_hourly_rate();
CREATE TRIGGER companion_listing_rate_guard BEFORE INSERT OR UPDATE OF published,hourly_rate ON public.companion_listings FOR EACH ROW EXECUTE FUNCTION private.enforce_companion_listing_rate();
CREATE TRIGGER sathivo_saved_hourly_rate_member_sync AFTER UPDATE OF hourly_rate,profile_kind ON public.member_profiles FOR EACH ROW EXECUTE FUNCTION private.sathivo_sync_saved_hourly_rate();
INSERT INTO public.member_profiles VALUES ('00000000-0000-4000-8000-000000000001','Customer','customer',NULL),('00000000-0000-4000-8000-000000000002','Companion','companion',0);
INSERT INTO public.companion_listings VALUES ('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000002','Companion',true,'active',200,ARRAY['Coffee'],'both');
DO $$ BEGIN
 IF (SELECT hourly_rate FROM public.companion_listings) IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'Free rate not canonical'; END IF;
END $$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
DO $$
DECLARE first_id uuid; second_id uuid; future_time timestamptz:=now()+interval '2 days';
BEGIN
 first_id:=public.create_booking_request_with_offer('00000000-0000-4000-8000-000000000003','Coffee','online',future_time,60,'free test',0);
 second_id:=public.create_booking_request_with_offer('00000000-0000-4000-8000-000000000003','Coffee','online',future_time,60,'free test',NULL);
 IF first_id IS DISTINCT FROM second_id THEN RAISE EXCEPTION 'Retry not deduplicated'; END IF;
 -- Legacy direct insert cannot bypass the retry RPC. Test the real trigger, not a mock.
 BEGIN
  INSERT INTO public.booking_requests(customer_id,companion_id,companion_public_id,category,meeting_mode,requested_for,duration_minutes,note,listed_hourly_rate,offered_hourly_rate)
  SELECT customer_id,companion_id,companion_public_id,category,meeting_mode,requested_for,duration_minutes,note,listed_hourly_rate,offered_hourly_rate FROM public.booking_requests WHERE id=first_id;
  RAISE EXCEPTION 'Direct duplicate unexpectedly accepted';
 EXCEPTION WHEN unique_violation THEN IF SQLERRM NOT LIKE 'This booking request already exists.%' THEN RAISE; END IF; END;
 IF (SELECT count(*) FROM public.booking_requests WHERE requested_for=future_time) <> 1 THEN RAISE EXCEPTION 'Duplicate record created'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.booking_requests WHERE id=first_id AND listed_hourly_rate=0 AND offered_hourly_rate=0 AND agreed_hourly_rate IS NULL) THEN RAISE EXCEPTION 'Incorrect free snapshot'; END IF;
 BEGIN
  PERFORM public.create_booking_request_with_offer('00000000-0000-4000-8000-000000000003','Coffee','online',future_time,60,'invalid',100);
  RAISE EXCEPTION 'Positive free offer unexpectedly accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Enter a valid hourly offer' THEN RAISE; END IF; END;
 BEGIN
  INSERT INTO public.booking_requests(customer_id,companion_id,companion_public_id,requested_for,listed_hourly_rate,offered_hourly_rate) VALUES ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003',future_time,0,10);
  RAISE EXCEPTION 'RLS unexpectedly accepted invalid free offer';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
UPDATE public.booking_requests SET status='accepted' WHERE status='pending';
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM public.booking_requests WHERE status='accepted' AND agreed_hourly_rate=0) THEN RAISE EXCEPTION 'Free acceptance failed'; END IF; END $$;
RESET ROLE;
UPDATE public.member_profiles SET hourly_rate=200 WHERE profile_kind='companion';
DO $$ BEGIN
 IF (SELECT hourly_rate FROM public.companion_listings) IS DISTINCT FROM 200 THEN RAISE EXCEPTION 'Paid sync failed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.booking_requests WHERE agreed_hourly_rate=0 AND listed_hourly_rate=0) THEN RAISE EXCEPTION 'History changed'; END IF;
END $$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
DO $$
DECLARE booking_id uuid; future_time timestamptz:=now()+interval '3 days';
BEGIN
 booking_id:=public.create_booking_request_with_offer('00000000-0000-4000-8000-000000000003','Coffee','online',future_time,60,'paid test',150);
 IF NOT EXISTS(SELECT 1 FROM public.booking_requests WHERE id=booking_id AND listed_hourly_rate=200 AND offered_hourly_rate=150) THEN RAISE EXCEPTION 'Paid booking changed'; END IF;
 -- Direct-first insertion, a different time, and retry through RPC.
 DECLARE direct_id uuid; retry_id uuid;
 BEGIN
  INSERT INTO public.booking_requests(customer_id,companion_id,companion_public_id,category,meeting_mode,requested_for,duration_minutes,note,listed_hourly_rate,offered_hourly_rate)
  SELECT customer_id,companion_id,companion_public_id,category,meeting_mode,requested_for+interval '1 hour',duration_minutes,note,listed_hourly_rate,offered_hourly_rate FROM public.booking_requests WHERE id=booking_id RETURNING id INTO direct_id;
  retry_id:=public.create_booking_request_with_offer('00000000-0000-4000-8000-000000000003','Coffee','online',future_time+interval '1 hour',60,'paid test',150);
  IF direct_id IS DISTINCT FROM retry_id THEN RAISE EXCEPTION 'Direct-first retry created duplicate'; END IF;
 END;
 BEGIN
  PERFORM public.create_booking_request_with_offer('00000000-0000-4000-8000-000000000003','Coffee','online',future_time,60,'invalid',0);
  RAISE EXCEPTION 'Zero paid offer unexpectedly accepted';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Enter a valid hourly offer' THEN RAISE; END IF; END;
END $$;
RESET ROLE;
SELECT 'Free and paid rate integration fixture passed' AS result;


-- Also exercise the staged video pilot in a separate empty CI database.
\ir booking-video-db.sql
