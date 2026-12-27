-- Lifetime achievement ledger. Existing rolling rankings and their daily job remain unchanged.
-- Awards are earned once across retained history (not a sum of overlapping leaderboard snapshots).
create table top_companions_internal.lifetime_awards (
 user_id uuid not null references auth.users(id) on delete cascade,
 kind text not null,
 award_key text not null,
 points integer not null,
 awarded_at timestamptz not null default now(),
 primary key(user_id,kind,award_key),
 check ((kind='base' and points=100) or (kind='day' and points=5)
    or (kind='response' and points=10) or (kind='accepted' and points=15)
    or (kind='conversation' and points=10) or (kind='completion' and points=50)
    or (kind='review' and points=20))
);
alter table top_companions_internal.lifetime_awards enable row level security;
revoke all on top_companions_internal.lifetime_awards from public,anon,authenticated;

create function top_companions_internal.refresh_lifetime_points()
returns void language plpgsql set search_path='' as $$
begin
 -- Serialize scheduled and manual runs; retrying an award never adds it twice.
 perform pg_advisory_xact_lock(72619305);
 with eligible as (
 select l.user_id from public.companion_listings l join auth.users u on u.id=l.user_id
 where l.published and l.moderation_status='active' and l.adult_confirmed and l.boundaries_accepted
 and l.email_verified_at is not null and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())
), bookings as (
 select b.id,b.customer_id,b.companion_id,b.status,b.completed_at from public.booking_requests b
 where b.customer_id<>b.companion_id
), messages as (
 select m.booking_id,m.sender_id,m.created_at from public.booking_messages m join bookings b on b.id=m.booking_id
 where m.created_at<now() and m.deleted_for_everyone_at is null and m.sender_id in (b.customer_id,b.companion_id)
), two_way as (
 select booking_id from messages group by booking_id having count(distinct sender_id)=2
), conversations as (
 select distinct m.sender_id as uid,case when m.sender_id=b.customer_id then b.companion_id else b.customer_id end as peer
 from messages m join two_way t using(booking_id) join bookings b on b.id=m.booking_id
), responses as (
 select distinct b.companion_id as uid,b.customer_id as peer,(d.created_at at time zone 'Asia/Kolkata')::date as day,d.event
 from public.push_delivery_events d join bookings b on b.id=d.booking_id
 where d.created_at<now() and d.target_user_id=b.customer_id and ((d.event='accepted' and b.status in ('accepted','completed')) or (d.event='declined' and b.status='declined'))
), completions as (
 select companion_id as uid,customer_id as peer,completed_at from bookings where status='completed' and completed_at<now()
), active_days as (
 select m.sender_id as uid,(m.created_at at time zone 'Asia/Kolkata')::date as day from messages m join two_way t using(booking_id)
 union select uid,day from responses
 union select uid,(completed_at at time zone 'Asia/Kolkata')::date from completions
), completion_slots as (
 select c.uid,c.peer,generate_series(1,least(count(*),3)::integer) as slot from completions c group by c.uid,c.peer
), positive_reviews as (
 select distinct r.companion_id as uid,r.reviewer_id as peer from public.booking_reviews r
 join bookings b on b.id=r.booking_id and b.companion_id=r.companion_id and b.customer_id=r.reviewer_id and b.status='completed'
 where r.rating>=4 and r.created_at<now()
), awards as (
 select user_id as uid,'base'::text as kind,'base'::text as award_key,100 as points from eligible
 union all select uid,'day',day::text,5 from active_days
 union all select distinct uid,'response',encode(sha256(convert_to(peer::text,'UTF8')),'hex'),10 from responses
 union all select distinct uid,'accepted',encode(sha256(convert_to(peer::text,'UTF8')),'hex'),15 from responses where event='accepted'
 union all select uid,'conversation',encode(sha256(convert_to(peer::text,'UTF8')),'hex'),10 from conversations
 union all select uid,'completion',encode(sha256(convert_to(peer::text,'UTF8')),'hex')||':'||slot::text,50 from completion_slots
 union all select uid,'review',encode(sha256(convert_to(peer::text,'UTF8')),'hex'),20 from positive_reviews
), candidates as (
 select distinct a.uid,a.kind,a.award_key,a.points from awards a join eligible e on e.user_id=a.uid
)
 insert into top_companions_internal.lifetime_awards(user_id,kind,award_key,points)
 select uid,kind,award_key,points from candidates
 on conflict(user_id,kind,award_key) do nothing;
end
$$;
revoke all on function top_companions_internal.refresh_lifetime_points() from public,anon,authenticated;

-- Only a total for a currently eligible public profile; honor ranking opt-out and blocks.
-- No activity keys, IDs, or detailed history are returned.
create function top_companions_internal.read_lifetime_points(p_public_id uuid)
returns bigint language sql stable security definer set search_path='' as $$
 select (select sum(a.points) from top_companions_internal.lifetime_awards a where a.user_id=l.user_id)
      + coalesce((select sum(b.points) from top_companions_internal.safety_bonus_awards b where b.user_id=l.user_id),0)
 from public.companion_listings l join auth.users u on u.id=l.user_id
 where l.public_id=p_public_id and (auth.uid() is not null or auth.role()='anon')
 and l.published and l.moderation_status='active' and l.adult_confirmed and l.boundaries_accepted
 and l.email_verified_at is not null and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())
 and not exists(select 1 from top_companions_internal.opt_out o where o.user_id=l.user_id)
 and not exists(select 1 from public.user_blocks b where (b.blocker_id=auth.uid() and b.blocked_id=l.user_id) or (b.blocked_id=auth.uid() and b.blocker_id=l.user_id))
$$;
revoke all on function top_companions_internal.read_lifetime_points(uuid) from public,anon,authenticated;
grant execute on function top_companions_internal.read_lifetime_points(uuid) to anon,authenticated;
create function public.public_companion_lifetime_points(p_public_id uuid)
returns bigint language sql stable security invoker set search_path='' as $$
 select top_companions_internal.read_lifetime_points(p_public_id)
$$;
revoke all on function public.public_companion_lifetime_points(uuid) from public,anon,authenticated;
grant execute on function public.public_companion_lifetime_points(uuid) to anon,authenticated;

-- Backfill from currently retained verified activity, then refresh daily at 00:05 IST.
select top_companions_internal.refresh_lifetime_points();
select cron.schedule('sathivo-lifetime-points-daily','35 18 * * *','select top_companions_internal.refresh_lifetime_points();');
