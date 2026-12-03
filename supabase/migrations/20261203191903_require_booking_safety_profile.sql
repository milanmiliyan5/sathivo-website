create or replace function private.sathivo_require_booking_safety_profile()
returns trigger language plpgsql set search_path = '' as $$
begin
 if auth.uid() is not null and not exists (
   select 1 from public.member_profiles p
   where p.user_id=new.customer_id and p.adult_confirmed is true and p.boundaries_accepted is true
 ) then
   raise exception 'Complete your profile and confirm the 18+ and platonic companionship declarations before booking.' using errcode='42501';
 end if;
 return new;
end;
$$;
revoke all on function private.sathivo_require_booking_safety_profile() from public, anon, authenticated;
create trigger sathivo_require_booking_safety_profile before insert on public.booking_requests
for each row execute function private.sathivo_require_booking_safety_profile();
