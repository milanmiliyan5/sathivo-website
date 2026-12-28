-- A published listing is a request to be visible, not authority to bypass account eligibility.
-- Preserve published flags, photos, existing bookings, moderation status and legacy null consent.
-- This internal helper returns only already-public eligible listing IDs, never account or restriction data.
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='20s';
CREATE FUNCTION sathivo_rpc_internal.visible_public_listing_ids()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $visibility$
  SELECT l.public_id FROM public.companion_listings l
  JOIN public.member_profiles p ON p.user_id=l.user_id
  JOIN auth.users u ON u.id=l.user_id
  WHERE l.published IS TRUE AND l.moderation_status='active'
    AND p.profile_kind IN ('companion','both') AND p.public_profile_requested IS DISTINCT FROM false
    AND p.adult_confirmed IS TRUE AND p.boundaries_accepted IS TRUE
    AND l.adult_confirmed IS TRUE AND l.boundaries_accepted IS TRUE
    AND u.email_confirmed_at IS NOT NULL AND l.email_verified_at IS NOT NULL
    AND (u.banned_until IS NULL OR u.banned_until<=now())
    AND NOT EXISTS (SELECT 1 FROM public.founder_member_restrictions r WHERE r.user_id=l.user_id AND r.restricted IS TRUE)
$visibility$;
REVOKE ALL ON FUNCTION sathivo_rpc_internal.visible_public_listing_ids() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION sathivo_rpc_internal.visible_public_listing_ids() TO anon,authenticated;
-- Only the public branch changes. Listing owners and moderators retain access for editing/review.
ALTER POLICY listings_public_read ON public.companion_listings USING (public_id IN (SELECT eligible.public_id FROM sathivo_rpc_internal.visible_public_listing_ids() AS eligible(public_id)));
ALTER POLICY listings_authenticated_read ON public.companion_listings USING (
 public_id IN (SELECT eligible.public_id FROM sathivo_rpc_internal.visible_public_listing_ids() AS eligible(public_id)) OR (SELECT auth.uid())=user_id
 OR EXISTS(SELECT 1 FROM public.platform_admins a WHERE a.user_id=(SELECT auth.uid()))
);
-- A hidden listing must not be bookable even by an authenticated moderator or direct API client.
CREATE POLICY bookings_require_visible_listing ON public.booking_requests AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK (companion_public_id IN (SELECT eligible.public_id FROM sathivo_rpc_internal.visible_public_listing_ids() AS eligible(public_id)));
-- Aggregate ratings follow the public profile, not a retained listing row.
ALTER POLICY companion_rating_public_read ON public.companion_rating_public USING (public_id IN (SELECT eligible.public_id FROM sathivo_rpc_internal.visible_public_listing_ids() AS eligible(public_id)));

CREATE OR REPLACE FUNCTION public.browse_public_companions(p_location_ids integer[] DEFAULT NULL::integer[], p_category text DEFAULT NULL::text, p_mode text DEFAULT NULL::text, p_sort text DEFAULT 'newest'::text, p_public_ids uuid[] DEFAULT NULL::uuid[], p_offset integer DEFAULT 0, p_limit integer DEFAULT 25)
 RETURNS TABLE(public_id uuid, display_name text, bio text, location_id integer, languages text, interests text, categories text[], meeting_mode text, availability text, hourly_rate integer, photo_path text, safety_id text, joined_at timestamp with time zone, email_verified_at timestamp with time zone, adult_confirmed boolean, boundaries_accepted boolean, review_count bigint, average_rating numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  select
    l.public_id,
    l.display_name,
    l.bio,
    l.location_id,
    l.languages,
    l.interests,
    l.categories,
    l.meeting_mode,
    l.availability,
    l.hourly_rate,
    l.photo_path,
    l.safety_id,
    l.joined_at,
    l.email_verified_at,
    l.adult_confirmed,
    l.boundaries_accepted,
    coalesce(r.review_count,0)::bigint,
    r.average_rating
  from public.companion_listings l
  left join public.companion_rating_public r on r.public_id=l.public_id
  where l.published
    and l.moderation_status='active' and l.public_id IN (SELECT eligible.public_id FROM sathivo_rpc_internal.visible_public_listing_ids() AS eligible(public_id))
    and (p_location_ids is null or l.location_id = any(p_location_ids))
    and (p_category is null or p_category = any(l.categories))
    and (p_mode is null or l.meeting_mode in (p_mode,'both'))
    and (p_public_ids is null or l.public_id = any(p_public_ids))
  order by
    case when p_sort='price_asc' then l.hourly_rate end asc nulls last,
    case when p_sort='price_desc' then l.hourly_rate end desc nulls last,
    case when p_sort='rating' then coalesce(r.average_rating,0) end desc nulls last,
    case when p_sort='rating' then coalesce(r.review_count,0) end desc,
    case when p_sort='newest' then l.joined_at end desc nulls last,
    l.public_id
  offset greatest(coalesce(p_offset,0),0)
  limit least(greatest(coalesce(p_limit,25),1),100);
$function$;

CREATE OR REPLACE FUNCTION public.browse_public_companions_v2(p_location_ids integer[] DEFAULT NULL::integer[], p_city text DEFAULT NULL::text, p_category text DEFAULT NULL::text, p_mode text DEFAULT NULL::text, p_sort text DEFAULT 'newest'::text, p_public_ids uuid[] DEFAULT NULL::uuid[], p_offset integer DEFAULT 0, p_limit integer DEFAULT 25)
 RETURNS TABLE(public_id uuid, display_name text, bio text, location_id integer, city_name text, languages text, interests text, categories text[], meeting_mode text, availability text, hourly_rate integer, photo_path text, safety_id text, joined_at timestamp with time zone, email_verified_at timestamp with time zone, adult_confirmed boolean, boundaries_accepted boolean, review_count bigint, average_rating numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  select
    l.public_id,
    l.display_name,
    l.bio,
    l.location_id,
    l.city_name,
    l.languages,
    l.interests,
    l.categories,
    l.meeting_mode,
    l.availability,
    l.hourly_rate,
    l.photo_path,
    l.safety_id,
    l.joined_at,
    l.email_verified_at,
    l.adult_confirmed,
    l.boundaries_accepted,
    coalesce(r.review_count,0)::bigint,
    r.average_rating
  from public.companion_listings l
  left join public.companion_rating_public r on r.public_id = l.public_id
  left join public.profile_locations pl on pl.id = l.location_id
  where l.published
    and l.moderation_status = 'active' and l.public_id IN (SELECT eligible.public_id FROM sathivo_rpc_internal.visible_public_listing_ids() AS eligible(public_id))
    and (p_location_ids is null or l.location_id = any(p_location_ids))
    -- A city search accepts exact names, partial typing and broader public
    -- districts/states where relevant, without exposing private profiles.
    -- Examples: "Delhi" finds "New Delhi" and "Delhi CP";
    -- "Bengaluru" and "Bangalore" are equivalent.
    and (
      p_city is null
      or nullif(btrim(p_city),'') is null
      or position(lower(btrim(p_city)) in lower(btrim(l.city_name))) > 0
      or position(lower(btrim(p_city)) in lower(btrim(pl.district))) > 0
      or lower(btrim(pl.state)) = lower(btrim(p_city))
      or (
        lower(btrim(p_city)) in ('bangalore','bengaluru')
        and (
          lower(btrim(l.city_name)) in ('bangalore','bengaluru')
          or lower(btrim(pl.district)) in
            ('bengaluru urban','bengaluru rural','bangalore urban','bangalore rural')
        )
      )
      or (
        lower(btrim(p_city)) in ('delhi','delhi ncr','nct of delhi')
        and lower(btrim(pl.state)) = 'delhi'
      )
    )
    and (p_category is null or p_category = any(l.categories))
    and (p_mode is null or l.meeting_mode in (p_mode,'both'))
    and (p_public_ids is null or l.public_id = any(p_public_ids))
  order by
    case when p_sort='price_asc' then l.hourly_rate end asc nulls last,
    case when p_sort='price_desc' then l.hourly_rate end desc nulls last,
    case when p_sort='rating' then coalesce(r.average_rating,0) end desc nulls last,
    case when p_sort='rating' then coalesce(r.review_count,0) end desc,
    case when p_sort='newest' then l.joined_at end desc nulls last,
    l.public_id
  offset greatest(coalesce(p_offset,0),0)
  limit least(greatest(coalesce(p_limit,25),1),100);
$function$;

CREATE OR REPLACE FUNCTION public.browse_public_companions_v3(p_location_ids integer[] DEFAULT NULL::integer[], p_city text DEFAULT NULL::text, p_category text DEFAULT NULL::text, p_mode text DEFAULT NULL::text, p_sort text DEFAULT 'newest'::text, p_public_ids uuid[] DEFAULT NULL::uuid[], p_offset integer DEFAULT 0, p_limit integer DEFAULT 25, p_gender text DEFAULT NULL::text)
 RETURNS TABLE(public_id uuid, display_name text, bio text, location_id integer, city_name text, languages text, interests text, categories text[], meeting_mode text, availability text, hourly_rate integer, photo_path text, safety_id text, joined_at timestamp with time zone, email_verified_at timestamp with time zone, adult_confirmed boolean, boundaries_accepted boolean, review_count bigint, average_rating numeric, public_gender text)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
BEGIN
 RETURN QUERY
  with eligible as (
  select
    l.public_id,
    l.display_name,
    l.bio,
    l.location_id,
    l.city_name,
    l.languages,
    l.interests,
    l.categories,
    l.meeting_mode,
    l.availability,
    l.hourly_rate,
    l.photo_path,
    l.safety_id,
    l.joined_at,
    l.email_verified_at,
    l.adult_confirmed,
    l.boundaries_accepted,
    coalesce(r.review_count,0)::bigint as review_count,
    r.average_rating,
    l.public_gender
  from public.companion_listings l
  left join public.companion_rating_public r on r.public_id = l.public_id
  left join public.profile_locations pl on pl.id = l.location_id
  where l.published
    and l.moderation_status = 'active' and l.public_id IN (SELECT eligible.public_id FROM sathivo_rpc_internal.visible_public_listing_ids() AS eligible(public_id))
    and (p_location_ids is null or l.location_id = any(p_location_ids))
    -- A city search accepts exact names, partial typing and broader public
    -- districts/states where relevant, without exposing private profiles.
    -- Examples: "Delhi" finds "New Delhi" and "Delhi CP";
    -- "Bengaluru" and "Bangalore" are equivalent.
    and (
      p_city is null
      or nullif(btrim(p_city),'') is null
      or position(lower(btrim(p_city)) in lower(btrim(l.city_name))) > 0
      or position(lower(btrim(p_city)) in lower(btrim(pl.district))) > 0
      or lower(btrim(pl.state)) = lower(btrim(p_city))
      or (
        lower(btrim(p_city)) in ('bangalore','bengaluru')
        and (
          lower(btrim(l.city_name)) in ('bangalore','bengaluru')
          or lower(btrim(pl.district)) in
            ('bengaluru urban','bengaluru rural','bangalore urban','bangalore rural')
        )
      )
      or (
        lower(btrim(p_city)) in ('delhi','delhi ncr','nct of delhi')
        and lower(btrim(pl.state)) = 'delhi'
      )
    )
    and (p_gender is null or l.public_gender = p_gender)
    and (p_category is null or p_category = any(l.categories))
    and (p_mode is null or l.meeting_mode in (p_mode,'both'))
    and (p_public_ids is null or l.public_id = any(p_public_ids))
  ), keyed as (
    select e.*, md5(split_part(p_sort, ':', 2) || ':' || e.public_id::text) || ':' || e.public_id::text as shuffle_key
    from eligible e
  ), featured as (
    select case
      when split_part(p_sort, ':', 1) = 'discover-first' and length(split_part(p_sort, ':', 2)) = 16 and p_gender is null and p_public_ids is null and split_part(p_sort, ':', 3) <> '' and split_part(p_sort, ':', 4) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then md5(split_part(p_sort, ':', 2) || ':' || split_part(p_sort, ':', 4)) || ':' || split_part(p_sort, ':', 4)
      else min(k.shuffle_key) filter (where k.public_gender='female')
    end as first_key
    from keyed k
    where split_part(p_sort, ':', 1) = 'discover-first'
      and length(split_part(p_sort, ':', 2)) = 16
      and p_gender is null and p_public_ids is null
  ), ordered as (
    select k.*, case when k.shuffle_key=f.first_key then '0:' else '1:' end || k.shuffle_key as discover_key,
      case when f.first_key=md5(split_part(p_sort, ':', 2) || ':' || split_part(p_sort, ':', 3)) || ':' || split_part(p_sort, ':', 3) then '0:' else '1:' end ||
      md5(split_part(p_sort, ':', 2) || ':' || split_part(p_sort, ':', 3)) || ':' || split_part(p_sort, ':', 3) as cursor_key
    from keyed k cross join featured f
  )
  select o.public_id,o.display_name,o.bio,o.location_id,o.city_name,o.languages,o.interests,o.categories,o.meeting_mode,o.availability,o.hourly_rate,o.photo_path,o.safety_id,o.joined_at,o.email_verified_at,o.adult_confirmed,o.boundaries_accepted,o.review_count,o.average_rating,o.public_gender
  from ordered o
  where not coalesce(split_part(p_sort, ':', 1) in ('discover','discover-first') and length(split_part(p_sort, ':', 2))=16,false)
     or split_part(p_sort, ':', 3)='' or o.discover_key > o.cursor_key
  order by
    case when split_part(p_sort, ':', 1) in ('discover','discover-first') and length(split_part(p_sort, ':', 2))=16 then o.discover_key end asc nulls last,
    case when p_sort='price_asc' then o.hourly_rate end asc nulls last,
    case when p_sort='price_desc' then o.hourly_rate end desc nulls last,
    case when p_sort='rating' then coalesce(o.average_rating,0) end desc nulls last,
    case when p_sort='rating' then o.review_count end desc,
    case when p_sort='newest' then o.joined_at end desc nulls last,
    o.public_id
  offset greatest(coalesce(p_offset,0),0)
  limit least(greatest(coalesce(p_limit,25),1),100);
END;
$function$;

CREATE OR REPLACE FUNCTION public.browse_public_city_suggestions(p_location_ids integer[] DEFAULT NULL::integer[])
 RETURNS TABLE(city_name text)
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  select
    case
      when min(lower(btrim(l.city_name))) in ('bangalore','bengaluru') then 'Bengaluru'
      else min(l.city_name)
    end as city_name
  from public.companion_listings l
  where l.published
    and l.moderation_status = 'active' and l.public_id IN (SELECT eligible.public_id FROM sathivo_rpc_internal.visible_public_listing_ids() AS eligible(public_id))
    and (p_location_ids is null or l.location_id = any(p_location_ids))
    and char_length(btrim(l.city_name)) between 2 and 80
  group by case
    when lower(btrim(l.city_name)) in ('bangalore','bengaluru') then 'bengaluru'
    else lower(btrim(l.city_name))
  end
  order by 1
  limit 500;
$function$;

CREATE OR REPLACE FUNCTION sathivo_rpc_internal.public_companion_completed_counts(p_public_ids uuid[])
 RETURNS TABLE(public_id uuid, completed_count bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select l.public_id, count(b.id)::bigint as completed_count
  from public.companion_listings as l
  left join public.booking_requests as b
    on b.companion_id = l.user_id and b.status = 'completed'
  where l.published is true
    and l.moderation_status = 'active' and l.public_id IN (SELECT eligible.public_id FROM sathivo_rpc_internal.visible_public_listing_ids() AS eligible(public_id))
    and coalesce(cardinality(p_public_ids), 0) between 1 and 100
    and l.public_id = any(p_public_ids)
  group by l.public_id
  limit 100;
$function$;

CREATE OR REPLACE FUNCTION sathivo_rpc_internal.public_companion_review_comments(p_public_id uuid, p_limit integer DEFAULT 15)
 RETURNS TABLE(rating smallint, comment text, created_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select r.rating, left(btrim(r.comment),600) as comment, r.created_at
 from public.companion_listings l
 join public.booking_reviews r on r.companion_id = l.user_id
 join public.booking_requests b on b.id = r.booking_id
 where l.public_id = p_public_id
   and l.published is true
   and l.moderation_status = 'active' and l.public_id IN (SELECT eligible.public_id FROM sathivo_rpc_internal.visible_public_listing_ids() AS eligible(public_id))
   and b.status = 'completed'
   and b.customer_id = r.reviewer_id
   and r.is_public_comment is true
   and btrim(r.comment) <> ''
 order by r.created_at desc
 limit greatest(0,least(coalesce(p_limit,15),30));
$function$;

CREATE OR REPLACE FUNCTION public.public_active_member_badges(p_public_ids uuid[])
 RETURNS TABLE(public_id uuid)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select distinct l.public_id
  from public.companion_listings l
  join public.active_member_badges a on a.user_id=l.user_id
  where l.public_id = any(p_public_ids)
   and l.published and l.moderation_status='active' and l.public_id IN (SELECT eligible.public_id FROM sathivo_rpc_internal.visible_public_listing_ids() AS eligible(public_id))
   and cardinality(p_public_ids) between 1 and 100;
 $function$;

CREATE OR REPLACE FUNCTION top_companions_internal.read_lifetime_points(p_public_id uuid)
 RETURNS bigint
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select (select sum(a.points) from top_companions_internal.lifetime_awards a where a.user_id=l.user_id)
      + coalesce((select sum(b.points) from top_companions_internal.safety_bonus_awards b where b.user_id=l.user_id),0)
 from public.companion_listings l join auth.users u on u.id=l.user_id
 where l.public_id=p_public_id and (auth.uid() is not null or auth.role()='anon')
 and l.published and l.moderation_status='active' and l.public_id IN (SELECT eligible.public_id FROM sathivo_rpc_internal.visible_public_listing_ids() AS eligible(public_id)) and l.adult_confirmed and l.boundaries_accepted
 and l.email_verified_at is not null and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())
 and not exists(select 1 from top_companions_internal.opt_out o where o.user_id=l.user_id)
 and not exists(select 1 from public.user_blocks b where (b.blocker_id=auth.uid() and b.blocked_id=l.user_id) or (b.blocked_id=auth.uid() and b.blocker_id=l.user_id))
$function$;

CREATE OR REPLACE FUNCTION top_companions_internal.read_rankings(p_category text)
 RETURNS TABLE(public_id uuid, display_name text, photo_path text, points integer, completed_count bigint, review_count bigint, average_rating numeric, calculated_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select s.public_id,l.display_name,l.photo_path,(s.points+coalesce(bonus.total,0)),s.completed_count,s.review_count,s.average_rating,s.calculated_at
 from top_companions_internal.snapshot s join public.companion_listings l on l.public_id=s.public_id join auth.users u on u.id=l.user_id left join lateral (select sum(a.points)::integer as total from top_companions_internal.safety_bonus_awards a where a.user_id=l.user_id) bonus on true
 where (auth.uid() is not null or auth.role()='anon') and l.published and l.moderation_status='active' and l.public_id IN (SELECT eligible.public_id FROM sathivo_rpc_internal.visible_public_listing_ids() AS eligible(public_id)) and l.adult_confirmed and l.boundaries_accepted and l.email_verified_at is not null and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())
 and not exists(select 1 from top_companions_internal.opt_out o where o.user_id=l.user_id)
 and not exists(select 1 from public.user_blocks b where (b.blocker_id=auth.uid() and b.blocked_id=l.user_id) or (b.blocked_id=auth.uid() and b.blocker_id=l.user_id))
 and case p_category when 'active' then (s.points+coalesce(bonus.total,0))>100 when 'booked' then s.completed_count>0 when 'rated' then s.review_count>=2 else false end
 order by case when p_category='active' then (s.points+coalesce(bonus.total,0)) end desc nulls last,case when p_category='booked' then s.completed_count end desc nulls last,case when p_category='rated' then s.average_rating end desc nulls last,case when p_category='rated' then s.review_count end desc nulls last,s.public_id limit 20
$function$;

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
    and public_id IN (SELECT eligible.public_id FROM sathivo_rpc_internal.visible_public_listing_ids() AS eligible(public_id))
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

CREATE OR REPLACE FUNCTION public.admin_dashboard_stats_server_v2()
 RETURNS TABLE(total_accounts bigint, bookings_today bigint, total_bookings bigint, male_users bigint, female_users bigint, gender_other_or_unset bigint, pending_bookings bigint, accepted_bookings bigint, declined_bookings bigint, cancelled_bookings bigint, completed_bookings bigint, published_companions bigint, open_reports bigint, open_support bigint)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with genders as (
    select
      u.id,
      coalesce(mp.gender, nullif(u.raw_user_meta_data ->> 'gender','')) as gender
    from auth.users u
    left join public.member_profiles mp on mp.user_id = u.id
  ),
  stats as (
    select
      (select count(*)::bigint from genders) as total_accounts,
      (select count(*)::bigint
         from public.booking_requests br
        where (br.created_at at time zone 'Asia/Kolkata')::date =
              (now() at time zone 'Asia/Kolkata')::date) as bookings_today,
      (select count(*)::bigint from public.booking_requests) as total_bookings,
      (select count(*)::bigint from genders g where g.gender = 'male') as male_users,
      (select count(*)::bigint from genders g where g.gender = 'female') as female_users,
      (select count(*)::bigint from public.booking_requests where status='pending') as pending_bookings,
      (select count(*)::bigint from public.booking_requests where status='accepted') as accepted_bookings,
      (select count(*)::bigint from public.booking_requests where status='declined') as declined_bookings,
      (select count(*)::bigint from public.booking_requests where status='cancelled') as cancelled_bookings,
      (select count(*)::bigint from public.booking_requests where status='completed') as completed_bookings,
      (select count(*)::bigint from public.companion_listings where published and moderation_status='active' and public_id IN (SELECT eligible.public_id FROM sathivo_rpc_internal.visible_public_listing_ids() AS eligible(public_id))) as published_companions,
      (select count(*)::bigint from public.user_reports where status='open') as open_reports,
      (select count(*)::bigint from public.support_requests where status in ('open','reviewed')) as open_support
  )
  select
    s.total_accounts,
    s.bookings_today,
    s.total_bookings,
    s.male_users,
    s.female_users,
    greatest(s.total_accounts-s.male_users-s.female_users,0::bigint),
    s.pending_bookings,
    s.accepted_bookings,
    s.declined_bookings,
    s.cancelled_bookings,
    s.completed_bookings,
    s.published_companions,
    s.open_reports,
    s.open_support
  from stats s;
$function$;

CREATE OR REPLACE FUNCTION public.admin_dashboard_stats_server_v3()
 RETURNS TABLE(total_accounts bigint, bookings_today bigint, total_bookings bigint, male_users bigint, female_users bigint, gender_other_or_unset bigint, pending_bookings bigint, accepted_bookings bigint, declined_bookings bigint, cancelled_bookings bigint, completed_bookings bigint, published_companions bigint, open_reports bigint, open_support bigint, visitors_today bigint, total_visitors bigint)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with genders as (
    select
      u.id,
      coalesce(mp.gender, nullif(u.raw_user_meta_data ->> 'gender','')) as gender
    from auth.users u
    left join public.member_profiles mp on mp.user_id = u.id
  ),
  stats as (
    select
      (select count(*)::bigint from genders) as total_accounts,
      (select count(*)::bigint
         from public.booking_requests br
        where (br.created_at at time zone 'Asia/Kolkata')::date =
              (now() at time zone 'Asia/Kolkata')::date) as bookings_today,
      (select count(*)::bigint from public.booking_requests) as total_bookings,
      (select count(*)::bigint from genders g where g.gender = 'male') as male_users,
      (select count(*)::bigint from genders g where g.gender = 'female') as female_users,
      (select count(*)::bigint from public.booking_requests where status='pending') as pending_bookings,
      (select count(*)::bigint from public.booking_requests where status='accepted') as accepted_bookings,
      (select count(*)::bigint from public.booking_requests where status='declined') as declined_bookings,
      (select count(*)::bigint from public.booking_requests where status='cancelled') as cancelled_bookings,
      (select count(*)::bigint from public.booking_requests where status='completed') as completed_bookings,
      (select count(*)::bigint from public.companion_listings where published and moderation_status='active' and public_id IN (SELECT eligible.public_id FROM sathivo_rpc_internal.visible_public_listing_ids() AS eligible(public_id))) as published_companions,
      (select count(*)::bigint from public.user_reports where status='open') as open_reports,
      (select count(*)::bigint from public.support_requests where status in ('open','reviewed')) as open_support,
      (select count(*)::bigint
         from public.site_daily_visitors
        where visit_date=(now() at time zone 'Asia/Kolkata')::date) as visitors_today,
      (select count(*)::bigint from public.site_visitors) as total_visitors
  )
  select
    s.total_accounts,
    s.bookings_today,
    s.total_bookings,
    s.male_users,
    s.female_users,
    greatest(s.total_accounts-s.male_users-s.female_users,0::bigint),
    s.pending_bookings,
    s.accepted_bookings,
    s.declined_bookings,
    s.cancelled_bookings,
    s.completed_bookings,
    s.published_companions,
    s.open_reports,
    s.open_support,
    s.visitors_today,
    s.total_visitors
  from stats s;
$function$;

CREATE OR REPLACE FUNCTION sathivo_rpc_internal.admin_visual_summary()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 today date:=(now() at time zone 'Asia/Kolkata')::date;
 start_day date:=today-29;
 payload jsonb;
begin
 if auth.uid() is null or not exists(select 1 from public.platform_admins where user_id=auth.uid()) then
   raise exception 'Admin access required' using errcode='42501';
 end if;
 with recent_activity as (
   select 'USER'::text as kind,coalesce(nullif(btrim(p.display_name),''),nullif(btrim(u.raw_user_meta_data->>'display_name'),''),nullif(btrim(u.raw_user_meta_data->>'full_name'),''),nullif(btrim(u.raw_user_meta_data->>'name'),''),'Unnamed member') as title,
    'Joined as '||coalesce(case when p.user_id is null then 'signup_only' else p.profile_kind::text end,'member') as detail,u.created_at as at
   from (select id,raw_user_meta_data,created_at from auth.users order by created_at desc,id limit 10) u
   left join public.member_profiles p on p.user_id=u.id
   union all
   select 'BOOK',coalesce(b.customer_display_name,'Customer')||' → '||coalesce(b.companion_display_name,'Companion'),coalesce(b.category,'Booking')||' · '||coalesce(b.status::text,'unknown'),b.created_at
   from (select customer_display_name,companion_display_name,category,status,created_at from public.booking_requests order by created_at desc,id limit 10) b
   union all
   select case when s.category='feedback' then 'FEED' else 'HELP' end,coalesce(s.subject,case when s.category='feedback' then 'Feedback' else 'Support request' end),
    case when s.category='feedback' then (case when coalesce(s.rating,0)>0 then s.rating::text||'/5 · ' else '' end)||coalesce(s.status::text,'open')
    else coalesce(s.category,'support')||' · '||coalesce(s.status::text,'unknown') end,s.created_at
   from (select category,subject,rating,status,created_at from public.support_requests order by created_at desc,id limit 10) s
   union all
   select 'SAFE','Report: '||coalesce(r.reason,'other'),coalesce(r.status::text,'open'),r.created_at
   from (select reason,status,created_at from public.user_reports order by created_at desc,id limit 10) r
 ),
 recent_top as (select kind,title,detail,at from recent_activity where at is not null order by at desc,kind,title limit 10),
 issue_counts as (
   select count(*) filter(where category='feedback' and status in ('open','reviewed')) as open_feedback,
    count(*) filter(where category='technical' or feedback_type='bug') as total_issues,
    count(*) filter(where (category='technical' or feedback_type='bug') and status in ('open','reviewed')) as open_issues
   from public.support_requests
 ),
 issue_preview as (
   select coalesce(subject,'Technical report') as subject,status::text as status,created_at
   from public.support_requests where (category='technical' or feedback_type='bug') and status in ('open','reviewed')
   order by created_at desc,id limit 10
 ),
 days as (select start_day+i as day from generate_series(0,29) i),
 visitors as (
   select visit_date as day,count(*) as n from public.site_daily_visitors where visit_date between start_day and today group by visit_date
 ),
 signups as (
   select (created_at at time zone 'Asia/Kolkata')::date as day,count(*) as n from auth.users
   where created_at>=start_day::timestamp at time zone 'Asia/Kolkata' and created_at<(today+1)::timestamp at time zone 'Asia/Kolkata' group by 1
 ),
 bookings as (
   select (created_at at time zone 'Asia/Kolkata')::date as day,count(*) as n from public.booking_requests
   where created_at>=start_day::timestamp at time zone 'Asia/Kolkata' and created_at<(today+1)::timestamp at time zone 'Asia/Kolkata' group by 1
 ),
 hours as (
   select generate_series(0,extract(hour from now() at time zone 'Asia/Kolkata')::integer) as hour
 ),
 hour_visitors as (
   select extract(hour from first_seen at time zone 'Asia/Kolkata')::integer as hour,count(*) as n
   from public.site_daily_visitors where visit_date=today and first_seen>=today::timestamp at time zone 'Asia/Kolkata' and first_seen<=now() group by 1
 ),
 hour_signups as (
   select extract(hour from created_at at time zone 'Asia/Kolkata')::integer as hour,count(*) as n
   from auth.users where created_at>=today::timestamp at time zone 'Asia/Kolkata' and created_at<=now() group by 1
 ),
 hour_bookings as (
   select extract(hour from created_at at time zone 'Asia/Kolkata')::integer as hour,count(*) as n
   from public.booking_requests where created_at>=today::timestamp at time zone 'Asia/Kolkata' and created_at<=now() group by 1
 ),
 cities as (
   select min(btrim(city_name)) as city,count(*) as n from public.companion_listings
   where published and moderation_status='active' and public_id IN (SELECT eligible.public_id FROM sathivo_rpc_internal.visible_public_listing_ids() AS eligible(public_id)) and nullif(btrim(city_name),'') is not null
   group by lower(btrim(city_name)) order by n desc,city limit 8
 ),
 ranked as (
   select l.display_name,s.points,s.completed_count,s.public_id from top_companions_internal.snapshot s
   join public.companion_listings l on l.public_id=s.public_id join auth.users u on u.id=l.user_id
   where l.published and l.moderation_status='active' and l.public_id IN (SELECT eligible.public_id FROM sathivo_rpc_internal.visible_public_listing_ids() AS eligible(public_id)) and l.adult_confirmed and l.boundaries_accepted
    and l.email_verified_at is not null and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())
    and not exists(select 1 from top_companions_internal.opt_out o where o.user_id=l.user_id) and s.points>100
   order by s.points desc,s.public_id limit 5
 )
 select jsonb_build_object(
 'calculated_at',now(),
 'booking_states',(select jsonb_build_object(
 'pending_bookings',count(*) filter(where status='pending' and requested_for>now()),
 'expired_bookings',count(*) filter(where status='pending' and requested_for<=now()),
 'accepted_bookings',count(*) filter(where status='accepted'),
 'awaiting_completion',count(*) filter(where status='accepted' and requested_for+duration_minutes*interval '1 minute'<=now()),
 'completed_bookings',count(*) filter(where status='completed'),
 'cancelled_bookings',count(*) filter(where status='cancelled'),
 'declined_bookings',count(*) filter(where status='declined'),
 'total_bookings',count(*)) from public.booking_requests),
 'recent_activity',coalesce((select jsonb_agg(to_jsonb(t) order by t.at desc,t.kind,t.title) from recent_top t),'[]'::jsonb),
 'issue_counts',(select to_jsonb(i) from issue_counts i),
 'issue_preview',coalesce((select jsonb_agg(to_jsonb(i) order by i.created_at desc) from issue_preview i),'[]'::jsonb),
 'days',(select jsonb_agg(jsonb_build_object('day',d.day,'visitors',coalesce(v.n,0),'signups',coalesce(s.n,0),'bookings',coalesce(b.n,0)) order by d.day)
 from days d left join visitors v using(day) left join signups s using(day) left join bookings b using(day)),
 'hours',(select jsonb_agg(jsonb_build_object('hour',h.hour,'visitors',coalesce(v.n,0),'signups',coalesce(s.n,0),'bookings',coalesce(b.n,0)) order by h.hour) from hours h left join hour_visitors v using(hour) left join hour_signups s using(hour) left join hour_bookings b using(hour)),
 'cities',coalesce((select jsonb_agg(jsonb_build_object('city',city,'count',n) order by n desc,city) from cities),'[]'::jsonb),
 'top_companions',coalesce((select jsonb_agg(jsonb_build_object('name',display_name,'points',points,'completed',completed_count) order by points desc,public_id) from ranked),'[]'::jsonb)
 ) into payload;
 return payload;
end $function$;
