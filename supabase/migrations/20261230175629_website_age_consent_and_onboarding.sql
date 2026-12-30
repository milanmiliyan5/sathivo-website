-- Website age rollout. Preserve a pilot DOB privately, never its display preference.
-- Cached pilot clients must not be able to write public consent.
create or replace function private.web_age_preview_v1(p_birth_date date,p_enabled boolean)
returns jsonb language sql set search_path = '' as $$ select null::jsonb $$;

alter table private.web_age_preview rename to web_profile_ages;
alter table private.web_profile_ages
  alter column birth_date drop not null,
  add column public_age_enabled boolean not null default false,
  add column opted_in_at timestamptz,
  add constraint web_age_requires_consent check (
    (not public_age_enabled and opted_in_at is null) or
    (public_age_enabled and opted_in_at is not null and birth_date is not null)
  );
alter table private.web_profile_ages enable row level security;
revoke all on private.web_profile_ages from public,anon,authenticated,service_role;
comment on column private.web_profile_ages.preview_enabled is 'Historical owner-only pilot value. Never a public opt-in.';
comment on column private.web_profile_ages.birth_date is 'Private. NULL records a dismissed prompt. An existing date is immutable through the website.';

-- Leave the existing onboarding RPC (including older web and native clients) intact.
-- Run the exact same screening and persist only an adult date in this transaction.
create function private.web_age_onboard_v1(p_birth_date date,p_enabled boolean)
returns text language plpgsql security definer set search_path='' as $$
declare viewer uuid:=auth.uid(); status text; consent boolean:=coalesce(p_enabled,false);
begin
  if viewer is null then raise exception using errcode='42501',message='Sign in required'; end if;
  status:=public.sathivo_age_screening(null);
  if status<>'required' or p_birth_date is null then return status; end if;
  status:=public.sathivo_age_screening(p_birth_date);
  if status='eligible' and isfinite(p_birth_date)
     and private.sathivo_age_eligible(p_birth_date,(now() at time zone 'Asia/Kolkata')::date) then
    insert into private.web_profile_ages(user_id,birth_date,public_age_enabled,opted_in_at)
    values(viewer,p_birth_date,consent,case when consent then now() end)
    on conflict(user_id) do nothing;
  end if;
  return status;
end $$;
create function public.web_age_onboard_v1(p_birth_date date,p_enabled boolean default false)
returns text language sql security invoker set search_path=''
return private.web_age_onboard_v1(p_birth_date,p_enabled);

create function private.my_web_age_v1(p_birth_date date,p_enabled boolean,p_defer boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  viewer uuid:=auth.uid();
  today date:=(now() at time zone 'Asia/Kolkata')::date;
  companion boolean;
  listing_id uuid;
  entry private.web_profile_ages;
  consent boolean:=coalesce(p_enabled,false);
begin
  if viewer is null or exists(select 1 from private.sathivo_age_screenings where user_id=viewer and eligible is false) then
    return null;
  end if;
  select m.profile_kind in ('companion','both') and m.adult_confirmed is true,
         case when l.published and l.moderation_status='active' then l.public_id end
    into companion,listing_id
    from public.member_profiles m left join public.companion_listings l on l.user_id=m.user_id
    where m.user_id=viewer;
  if not found then return null; end if;
  if not companion and not exists(select 1 from private.web_profile_ages where user_id=viewer and birth_date is not null) then
    return null;
  end if;
  if not companion and (consent or p_birth_date is not null) then return null; end if;
  if p_defer is true then
    insert into private.web_profile_ages(user_id) values(viewer) on conflict(user_id) do nothing;
  elsif p_birth_date is not null then
    if not isfinite(p_birth_date) or not private.sathivo_age_eligible(p_birth_date,today) then
      return jsonb_build_object('issue','invalid_date');
    end if;
    insert into private.web_profile_ages as a(user_id,birth_date,public_age_enabled,opted_in_at)
    values(viewer,p_birth_date,consent,case when consent then now() end)
    on conflict(user_id) do update
      set birth_date=excluded.birth_date,public_age_enabled=excluded.public_age_enabled, opted_in_at=excluded.opted_in_at
      where a.birth_date is null;
    if not found then return jsonb_build_object('issue','locked'); end if;
  elsif p_enabled is not null then
    update private.web_profile_ages set public_age_enabled=p_enabled,
      opted_in_at=case when p_enabled then coalesce(opted_in_at,now()) end
    where user_id=viewer and birth_date is not null;
    if not found then return jsonb_build_object('issue','missing_date'); end if;
  end if;
  select * into entry from private.web_profile_ages where user_id=viewer;
  return jsonb_build_object('listing',listing_id,'today',today,'companion',companion,
    'prompt',companion and entry.user_id is null,
    'years',extract(year from age(today,entry.birth_date))::int,
    'enabled',coalesce(entry.public_age_enabled,false));
end $$;
create function public.my_web_age_v1(p_birth_date date default null,p_enabled boolean default null,p_defer boolean default false)
returns jsonb language sql security invoker set search_path=''
return private.my_web_age_v1(p_birth_date,p_enabled,p_defer);

-- Callers may request a single visible page. No birthdays, user UUIDs or private rows.
create function private.public_listing_ages_v1(p_public_ids uuid[])
returns table(public_id uuid, years integer)
language sql stable security definer set search_path='' as $$
  select l.public_id,extract(year from age((now() at time zone 'Asia/Kolkata')::date,a.birth_date))::integer
  from public.companion_listings l join private.web_profile_ages a on a.user_id=l.user_id
  where cardinality(p_public_ids) between 1 and 100 and l.public_id=any(p_public_ids)
    and a.public_age_enabled and a.opted_in_at is not null and a.birth_date is not null
    and private.sathivo_age_eligible(a.birth_date,(now() at time zone 'Asia/Kolkata')::date)
    and not exists(select 1 from private.sathivo_age_screenings s where s.user_id=l.user_id and s.eligible is false)
    and l.public_id in (select * from sathivo_rpc_internal.visible_public_listing_ids())
  limit 100;
$$;
create function public.public_listing_ages_v1(p_public_ids uuid[])
returns table(public_id uuid,years integer)
language sql stable security invoker set search_path=''
begin atomic
  select * from private.public_listing_ages_v1(p_public_ids);
end;
revoke all on function private.web_age_onboard_v1(date,boolean),public.web_age_onboard_v1(date,boolean),
  private.my_web_age_v1(date,boolean,boolean),public.my_web_age_v1(date,boolean,boolean),
  private.public_listing_ages_v1(uuid[]),public.public_listing_ages_v1(uuid[]) from public,anon,authenticated;
grant execute on function private.web_age_onboard_v1(date,boolean),public.web_age_onboard_v1(date,boolean),
  private.my_web_age_v1(date,boolean,boolean),public.my_web_age_v1(date,boolean,boolean) to authenticated;
grant execute on function private.public_listing_ages_v1(uuid[]),public.public_listing_ages_v1(uuid[]) to anon,authenticated;
notify pgrst,'reload schema';
