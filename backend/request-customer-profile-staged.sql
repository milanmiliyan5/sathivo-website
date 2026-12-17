-- Request-scoped identity preview. No new public profile or direct member-profile grants.
create table sathivo_rpc_internal.request_profile_shares(
 booking_id uuid primary key references public.booking_requests(id) on delete cascade,
 updated_at timestamptz not null default now()
);
alter table sathivo_rpc_internal.request_profile_shares enable row level security;
revoke all on sathivo_rpc_internal.request_profile_shares from public, anon, authenticated;

create function sathivo_rpc_internal.request_profile_allowed(p_booking_id uuid,p_customer boolean)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(
  select 1 from public.booking_requests b
  join auth.users c on c.id=b.customer_id
  join auth.users v on v.id=b.companion_id
  where b.id=p_booking_id and b.status='pending'
   and auth.uid()=case when p_customer then b.customer_id else b.companion_id end
   and (c.banned_until is null or c.banned_until<=now())
   and (v.banned_until is null or v.banned_until<=now())
   and not exists(select 1 from public.user_blocks x where
    (x.blocker_id=b.customer_id and x.blocked_id=b.companion_id) or
    (x.blocker_id=b.companion_id and x.blocked_id=b.customer_id))
 );
$$;
revoke all on function sathivo_rpc_internal.request_profile_allowed(uuid,boolean) from public,anon,authenticated;

create function sathivo_rpc_internal.sathivo_request_profile_share(p_booking_id uuid,p_share boolean default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not sathivo_rpc_internal.request_profile_allowed(p_booking_id,true) then return jsonb_build_object('visible',false); end if;
 -- Serialize consent changes with the booking status and other concurrent edits.
 if p_share is not null then
  perform 1 from public.booking_requests b where b.id=p_booking_id and b.customer_id=auth.uid() and b.status='pending' for update;
  if not found or not sathivo_rpc_internal.request_profile_allowed(p_booking_id,true) then return jsonb_build_object('visible',false); end if;
  if p_share then insert into sathivo_rpc_internal.request_profile_shares(booking_id) values(p_booking_id) on conflict(booking_id) do update set updated_at=now();
  else delete from sathivo_rpc_internal.request_profile_shares where booking_id=p_booking_id; end if;
 end if;
 return jsonb_build_object('visible',true,'shared',exists(select 1 from sathivo_rpc_internal.request_profile_shares where booking_id=p_booking_id));
end;
$$;
create function public.sathivo_request_profile_share(p_booking_id uuid,p_share boolean default null)
returns jsonb language sql set search_path='' as $$ select sathivo_rpc_internal.sathivo_request_profile_share(p_booking_id,p_share) $$;
revoke all on function sathivo_rpc_internal.sathivo_request_profile_share(uuid,boolean),public.sathivo_request_profile_share(uuid,boolean) from public,anon,authenticated;
grant execute on function sathivo_rpc_internal.sathivo_request_profile_share(uuid,boolean),public.sathivo_request_profile_share(uuid,boolean) to authenticated;

create function sathivo_rpc_internal.sathivo_request_customer_profile(p_booking_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object(
  'display_name',coalesce(nullif(btrim(m.display_name),''),b.customer_display_name,'Sathivo member'),
  'safety_id',m.safety_id,
  'adult_declared',coalesce(m.adult_confirmed,false),
  'email_verified',u.email_confirmed_at is not null,
  'member_since',to_char(coalesce(m.joined_at,u.created_at) at time zone 'Asia/Kolkata','YYYY-MM'),
  'gender',case when s.booking_id is not null then m.gender else l.public_gender end,
  'city',loc.city,'district',loc.district,'state',loc.state,
  'photo_path',case when s.booking_id is not null then m.avatar_path else l.photo_path end,
  'photo_bucket',case when s.booking_id is not null then 'profile-photos' else 'listing-photos' end,
  'details_shared',s.booking_id is not null or l.user_id is not null
 )
 from public.booking_requests b
 join auth.users u on u.id=b.customer_id
 left join public.member_profiles m on m.user_id=b.customer_id
 left join sathivo_rpc_internal.request_profile_shares s on s.booking_id=b.id
 left join public.companion_listings l on l.user_id=b.customer_id and l.published and l.moderation_status='active'
 left join public.profile_locations loc on loc.id=case when s.booking_id is not null then m.location_id else l.location_id end
 where b.id=p_booking_id and sathivo_rpc_internal.request_profile_allowed(p_booking_id,false);
$$;
create function public.sathivo_request_customer_profile(p_booking_id uuid)
returns jsonb language sql stable set search_path='' as $$ select sathivo_rpc_internal.sathivo_request_customer_profile(p_booking_id) $$;
revoke all on function sathivo_rpc_internal.sathivo_request_customer_profile(uuid),public.sathivo_request_customer_profile(uuid) from public,anon,authenticated;
grant execute on function sathivo_rpc_internal.sathivo_request_customer_profile(uuid),public.sathivo_request_customer_profile(uuid) to authenticated;

-- A private uploaded avatar remains inaccessible unless the sender opted in for a pending request.
create function sathivo_rpc_internal.can_read_request_shared_avatar(p_path text)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(
  select 1 from public.member_profiles m
  join public.booking_requests b on b.customer_id=m.user_id and b.companion_id=auth.uid() and b.status='pending'
  join sathivo_rpc_internal.request_profile_shares s on s.booking_id=b.id
  where m.avatar_path=p_path and p_path=m.user_id::text||'/avatar.webp'
   and sathivo_rpc_internal.request_profile_allowed(b.id,false)
 );
$$;
revoke all on function sathivo_rpc_internal.can_read_request_shared_avatar(text) from public,anon,authenticated;
grant execute on function sathivo_rpc_internal.can_read_request_shared_avatar(text) to authenticated;
create policy request_shared_profile_photo_read on storage.objects for select to authenticated
 using (bucket_id='profile-photos' and sathivo_rpc_internal.can_read_request_shared_avatar(name));
