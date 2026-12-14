begin;
set local lock_timeout='3s';
create table sathivo_voice_internal.pilot_bookings (
 booking_id uuid primary key references public.booking_requests(id) on delete cascade,
 customer_id uuid not null,
 companion_id uuid not null,
 expires_at timestamptz not null,
 check(customer_id<>companion_id)
);
alter table sathivo_voice_internal.pilot_bookings enable row level security;
revoke all on sathivo_voice_internal.pilot_bookings from public,anon,authenticated,service_role;

create or replace function sathivo_voice_internal.check_send(p_actor uuid,p_booking uuid)
returns void language plpgsql security definer set search_path='' as $voice$
declare b public.booking_requests%rowtype;
begin
 if p_actor is null or p_booking is null then raise exception 'Voice messaging unavailable' using errcode='42501';end if;
 select * into b from public.booking_requests where id=p_booking for update;
 if not found or p_actor not in(b.customer_id,b.companion_id) or b.status is distinct from 'accepted'
 or not (exists(select 1 from sathivo_voice_internal.release_gate where singleton and enabled)
 or exists(select 1 from sathivo_voice_internal.pilot_bookings p where p.booking_id=b.id and p.customer_id=b.customer_id and p.companion_id=b.companion_id and p.expires_at>now()))
 or exists(select 1 from public.user_blocks u where (u.blocker_id=b.customer_id and u.blocked_id=b.companion_id) or (u.blocker_id=b.companion_id and u.blocked_id=b.customer_id))
 or exists(select 1 from public.account_policy_warnings w where w.user_id=p_actor and w.acknowledged_at is null)
 or exists(select 1 from public.founder_member_restrictions r where r.restricted and r.user_id=p_actor)
 or exists(select 1 from private.sathivo_age_screenings s where s.user_id in(b.customer_id,b.companion_id) and not s.eligible)
 then raise exception 'Messaging unavailable' using errcode='42501';end if;
end $voice$;
revoke all on function sathivo_voice_internal.check_send(uuid,uuid) from public,anon,authenticated,service_role;

create function sathivo_rpc_internal.booking_voice_available(p_booking uuid)
returns boolean language plpgsql stable security definer set search_path='' as $voice$
declare actor uuid:=auth.uid();
begin
 if actor is null then return false;end if;
 return exists(select 1 from public.booking_requests b where b.id=p_booking and actor in(b.customer_id,b.companion_id) and b.status='accepted'
 and (exists(select 1 from sathivo_voice_internal.release_gate where singleton and enabled)
 or exists(select 1 from sathivo_voice_internal.pilot_bookings p where p.booking_id=b.id and p.customer_id=b.customer_id and p.companion_id=b.companion_id and p.expires_at>now()))
 and not exists(select 1 from public.user_blocks u where (u.blocker_id=b.customer_id and u.blocked_id=b.companion_id) or (u.blocker_id=b.companion_id and u.blocked_id=b.customer_id))
 and not exists(select 1 from public.account_policy_warnings w where w.user_id=actor and w.acknowledged_at is null)
 and not exists(select 1 from public.founder_member_restrictions r where r.restricted and r.user_id=actor)
 and not exists(select 1 from private.sathivo_age_screenings s where s.user_id in(b.customer_id,b.companion_id) and not s.eligible));
end $voice$;
revoke all on function sathivo_rpc_internal.booking_voice_available(uuid) from public,anon,authenticated,service_role;
grant execute on function sathivo_rpc_internal.booking_voice_available(uuid) to authenticated;
create function public.booking_voice_available(p_booking uuid)
returns boolean language sql stable security invoker set search_path='' as $voice$
 select sathivo_rpc_internal.booking_voice_available(p_booking)
$voice$;
revoke all on function public.booking_voice_available(uuid) from public,anon,authenticated,service_role;
grant execute on function public.booking_voice_available(uuid) to authenticated;
commit;
