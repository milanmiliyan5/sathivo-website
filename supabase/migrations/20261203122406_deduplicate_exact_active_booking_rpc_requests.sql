set local lock_timeout = '2s';
set local statement_timeout = '15s';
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
  if offer_rate < 1 or offer_rate > 100000 then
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
