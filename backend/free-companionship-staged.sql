-- Staged SQL only: do not apply until cross-client integration tests pass.
-- No changes to existing amounts or booking history.
BEGIN;
SET LOCAL lock_timeout = '3s';
ALTER TABLE public.member_profiles DROP CONSTRAINT member_profiles_hourly_rate_check, ADD CONSTRAINT member_profiles_hourly_rate_check CHECK (hourly_rate IS NULL OR hourly_rate BETWEEN 0 AND 100000);
ALTER TABLE public.companion_listings DROP CONSTRAINT companion_listings_hourly_rate_check, ADD CONSTRAINT companion_listings_hourly_rate_check CHECK (hourly_rate IS NULL OR hourly_rate BETWEEN 0 AND 100000);
ALTER TABLE public.booking_requests DROP CONSTRAINT booking_requests_listed_hourly_rate_check, ADD CONSTRAINT booking_requests_listed_hourly_rate_check CHECK (listed_hourly_rate IS NULL OR listed_hourly_rate BETWEEN 0 AND 100000);
ALTER TABLE public.booking_requests DROP CONSTRAINT booking_requests_offered_hourly_rate_check, ADD CONSTRAINT booking_requests_offered_hourly_rate_check CHECK (offered_hourly_rate IS NULL OR offered_hourly_rate BETWEEN 0 AND 100000);
ALTER TABLE public.booking_requests DROP CONSTRAINT booking_requests_agreed_hourly_rate_check, ADD CONSTRAINT booking_requests_agreed_hourly_rate_check CHECK (agreed_hourly_rate IS NULL OR agreed_hourly_rate BETWEEN 0 AND 100000);

CREATE OR REPLACE FUNCTION private.enforce_companion_listing_rate()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
begin
  if new.published and (new.hourly_rate is null or new.hourly_rate < 0 or new.hourly_rate > 100000) then
    raise exception 'Set an hourly companionship rate before publishing';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.sathivo_canonical_listing_hourly_rate()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_rate integer;
begin
  if new.published then
    select p.hourly_rate into v_rate from public.member_profiles p
    where p.user_id=new.user_id and p.profile_kind in ('companion','both')
      and p.hourly_rate between 0 and 100000;
    if v_rate is not null then new.hourly_rate:=v_rate; end if;
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION private.sathivo_sync_saved_hourly_rate()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if new.profile_kind in ('companion','both')
     and new.hourly_rate between 0 and 100000
     and (new.hourly_rate is distinct from old.hourly_rate or new.profile_kind is distinct from old.profile_kind) then
    update public.companion_listings l
      set hourly_rate=new.hourly_rate
      where l.user_id=new.user_id and l.published
        and l.hourly_rate is distinct from new.hourly_rate;
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.create_booking_request_with_offer(p_companion_public_id uuid, p_category text, p_meeting_mode text, p_requested_for timestamp with time zone, p_duration_minutes integer, p_note text DEFAULT ''::text, p_offer_hourly_rate integer DEFAULT NULL::integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  uid uuid := auth.uid();
  companion_row public.companion_listings%rowtype;
  customer_name text;
  new_id uuid;
  offer_rate integer;
begin
  if uid is null then raise exception 'Sign in required'; end if;
  if p_requested_for is null or p_requested_for <= now() then
    raise exception 'Choose a future date and time for your booking';
  end if;

  select * into companion_row
  from public.companion_listings
  where public_id = p_companion_public_id
    and published
    and moderation_status = 'active'
  limit 1;

  if not found then raise exception 'Companion is unavailable'; end if;
  if companion_row.user_id = uid then raise exception 'You cannot book your own profile'; end if;
  if companion_row.hourly_rate is null then raise exception 'This companion has not set a booking rate yet'; end if;

  select display_name into customer_name from public.member_profiles where user_id = uid;
  if customer_name is null then raise exception 'Create your profile before sending a booking request'; end if;

  if p_category is null or not (p_category = any(companion_row.categories)) then
    raise exception 'Choose an experience offered by this companion';
  end if;
  if p_meeting_mode not in ('online','in-person') then raise exception 'Choose a valid meeting type'; end if;
  if companion_row.meeting_mode <> 'both' and companion_row.meeting_mode <> p_meeting_mode then
    raise exception 'This companion does not offer that meeting type';
  end if;
  if p_duration_minutes < 30 or p_duration_minutes > 480 then
    raise exception 'Choose a valid booking duration';
  end if;

  offer_rate := coalesce(p_offer_hourly_rate, companion_row.hourly_rate);
  if (companion_row.hourly_rate = 0 and offer_rate <> 0) or (companion_row.hourly_rate > 0 and (offer_rate < 1 or offer_rate > 100000)) then
    raise exception 'Enter a valid hourly offer';
  end if;

  -- Serialize identical retries through this RPC, including requests from different tabs.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text || ':' || companion_row.user_id::text, 81927));
  select b.id into new_id
    from public.booking_requests b
   where b.customer_id = uid and b.companion_id = companion_row.user_id
     and b.companion_public_id = p_companion_public_id
     and b.status in ('pending','accepted')
     and b.category = p_category and b.meeting_mode = p_meeting_mode
     and b.requested_for = p_requested_for and b.duration_minutes = p_duration_minutes
     and b.offered_hourly_rate = offer_rate and coalesce(b.note,'') = coalesce(p_note,'')
   order by b.created_at desc, b.id limit 1;
  if found then return new_id; end if;

  insert into public.booking_requests(
    customer_id, companion_id, companion_public_id,
    customer_display_name, companion_display_name,
    category, meeting_mode, requested_for, duration_minutes, note,
    listed_hourly_rate, offered_hourly_rate, agreed_hourly_rate
  )
  values(
    uid, companion_row.user_id, companion_row.public_id,
    customer_name, companion_row.display_name,
    p_category, p_meeting_mode, p_requested_for, p_duration_minutes, coalesce(p_note,''),
    companion_row.hourly_rate, offer_rate, null
  )
  returning id into new_id;

  return new_id;
end;
$function$;

ALTER POLICY bookings_create_customer ON public.booking_requests WITH CHECK (((( SELECT auth.uid() AS uid) = customer_id) AND (status = 'pending'::text) AND (agreed_hourly_rate IS NULL) AND ((listed_hourly_rate >= 0) AND (listed_hourly_rate <= 100000)) AND ((offered_hourly_rate >= 0) AND (offered_hourly_rate <= 100000) AND ((listed_hourly_rate = 0 AND offered_hourly_rate = 0) OR (listed_hourly_rate > 0 AND offered_hourly_rate > 0))) AND (requested_for > now()) AND (EXISTS ( SELECT 1
   FROM companion_listings l
  WHERE ((l.public_id = booking_requests.companion_public_id) AND (l.user_id = booking_requests.companion_id) AND l.published AND (l.moderation_status = 'active'::text) AND (l.hourly_rate = booking_requests.listed_hourly_rate)))) AND (NOT (EXISTS ( SELECT 1
   FROM user_blocks b
  WHERE (((b.blocker_id = booking_requests.customer_id) AND (b.blocked_id = booking_requests.companion_id)) OR ((b.blocker_id = booking_requests.companion_id) AND (b.blocked_id = booking_requests.customer_id))))))));
COMMIT;
