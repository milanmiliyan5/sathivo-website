-- Web preview only. No DOB or age is added to listings, auth metadata or public views.
create table private.web_age_preview (
  user_id uuid primary key references auth.users(id) on delete cascade,
  birth_date date not null check (isfinite(birth_date) and birth_date >= date '1900-01-01'),
  preview_enabled boolean not null default false
);
alter table private.web_age_preview enable row level security;
revoke all on private.web_age_preview from public, anon, authenticated, service_role;

create function private.web_age_preview_v1(p_birth_date date, p_enabled boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := auth.uid();
  today date := (now() at time zone 'Asia/Kolkata')::date;
  profile_id uuid;
  entry private.web_age_preview;
begin
  -- The client hint only saves requests. Authorization is always enforced here.
  if viewer is null or encode(sha256(convert_to('sathivo-age-pilot-v1:' || viewer::text,'UTF8')),'hex')
     <> '08186a14ffa82bfca54087661c8d898dce5e38b6b2692fcb686bc0a1c13e360c' then
    return null;
  end if;
  select l.public_id into profile_id
  from public.member_profiles m join public.companion_listings l on l.user_id=m.user_id
  where m.user_id=viewer and m.adult_confirmed and m.profile_kind in ('companion','both')
    and not exists (select 1 from private.sathivo_age_screenings s where s.user_id=viewer and not s.eligible);
  if not found then return null; end if;

  if p_birth_date is not null then
    if not isfinite(p_birth_date) or not private.sathivo_age_eligible(p_birth_date,today) then
      return jsonb_build_object('issue','invalid_date');
    end if;
    insert into private.web_age_preview(user_id,birth_date,preview_enabled)
    values(viewer,p_birth_date,coalesce(p_enabled,false))
    on conflict (user_id) do nothing;
    if not found then return jsonb_build_object('issue','locked'); end if;
  elsif p_enabled is not null then
    update private.web_age_preview set preview_enabled=p_enabled where user_id=viewer;
    if not found then return jsonb_build_object('issue','missing_date'); end if;
  end if;
  select * into entry from private.web_age_preview where user_id=viewer;
  return jsonb_build_object(
    'listing',profile_id, 'today',today,
    'years',extract(year from age(today,entry.birth_date))::int,
    'enabled',coalesce(entry.preview_enabled,false)
  );
end;
$$;
revoke all on function private.web_age_preview_v1(date,boolean) from public, anon, authenticated;
grant execute on function private.web_age_preview_v1(date,boolean) to authenticated;
create function public.web_age_preview_v1(p_birth_date date default null, p_enabled boolean default null)
returns jsonb language sql security invoker set search_path = ''
return private.web_age_preview_v1(p_birth_date,p_enabled);
revoke all on function public.web_age_preview_v1(date,boolean) from public, anon, authenticated;
grant execute on function public.web_age_preview_v1(date,boolean) to authenticated;
notify pgrst, 'reload schema';
