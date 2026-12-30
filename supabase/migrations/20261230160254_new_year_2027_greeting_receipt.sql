-- One receipt per signed-in member. No change to notifications or read state.
create table private.new_year_2027_greetings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  claimed_at timestamptz not null default now()
);
alter table private.new_year_2027_greetings enable row level security;
revoke all on private.new_year_2027_greetings from public, anon, authenticated;

create function private.claim_new_year_2027() returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := auth.uid();
begin
  if viewer is null or now() < timestamptz '2027-01-01 00:00:00+05:30'
     or now() >= timestamptz '2027-01-02 00:00:00+05:30' then
    return null;
  end if;
  insert into private.new_year_2027_greetings(user_id) values(viewer)
  on conflict (user_id) do nothing;
  return found;
end
$$;
revoke all on function private.claim_new_year_2027() from public, anon, authenticated;
grant execute on function private.claim_new_year_2027() to authenticated;

create function public.claim_new_year_2027() returns boolean
language sql security invoker set search_path = ''
return private.claim_new_year_2027();
revoke all on function public.claim_new_year_2027() from public, anon, authenticated;
grant execute on function public.claim_new_year_2027() to authenticated;
notify pgrst, 'reload schema';
