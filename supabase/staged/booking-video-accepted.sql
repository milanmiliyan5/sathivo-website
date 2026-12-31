-- Apply after the booking video guardrails and private age screening are installed.
-- Keep the existing function owner, private ACL and signature. No enrollment job.
create or replace function sathivo_video_internal.eligible(p_booking uuid, p_actor uuid)
returns boolean
language sql stable security invoker
set search_path = ''
as $$
 select exists (
  select 1
  from public.booking_requests b
  where b.id=p_booking and b.status='accepted'
    and p_actor in (b.customer_id,b.companion_id)
    and b.customer_id<>b.companion_id
    and not exists (
      select 1 from public.user_blocks x
      where (x.blocker_id=b.customer_id and x.blocked_id=b.companion_id)
         or (x.blocker_id=b.companion_id and x.blocked_id=b.customer_id)
    )
    and not exists (
      select 1 from public.founder_member_restrictions r
      where r.restricted and r.user_id in (b.customer_id,b.companion_id)
    )
    and 2=(
      select count(*) from public.member_profiles m
      where m.user_id in (b.customer_id,b.companion_id)
        and m.adult_confirmed and m.boundaries_accepted
    )
    and not exists (
      select 1 from private.sathivo_age_screenings s
      where s.user_id in (b.customer_id,b.companion_id) and s.eligible is false
    )
 );
$$;
revoke all on function sathivo_video_internal.eligible(uuid,uuid) from public,anon,authenticated;
