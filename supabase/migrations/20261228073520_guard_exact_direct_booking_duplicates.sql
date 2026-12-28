-- Keep the existing retry RPC and protect legacy/direct inserts using the same pair lock.
-- Insertion guard only: do not constrain historical booking transitions or reopen actions.
set local lock_timeout = '2s';
set local statement_timeout = '15s';
create or replace function private.guard_exact_booking_duplicate()
returns trigger
language plpgsql volatile security invoker
set search_path = pg_catalog, public
as $function$
begin
  if new.status is distinct from 'pending' then return new; end if;
  -- Let existing RLS reject unauthorized inserts without probing another customer's bookings.
  if auth.uid() is not null and auth.uid() is distinct from new.customer_id then return new; end if;
  -- Same transaction-level lock as create_booking_request_with_offer.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.customer_id::text || ':' || new.companion_id::text, 81927));
  if exists (
    select 1 from public.booking_requests b
     where b.customer_id = new.customer_id and b.companion_id = new.companion_id
       and b.companion_public_id = new.companion_public_id
       and b.status in ('pending','accepted')
       and b.category = new.category and b.meeting_mode = new.meeting_mode
       and b.requested_for = new.requested_for and b.duration_minutes = new.duration_minutes
       and b.offered_hourly_rate is not distinct from new.offered_hourly_rate
       and coalesce(b.note,'') = coalesce(new.note,'')
  ) then
    raise exception 'This booking request already exists. Open Requests to view it.' using errcode = '23505';
  end if;
  return new;
end;
$function$;
revoke all on function private.guard_exact_booking_duplicate() from public, authenticated;
create trigger zz_booking_duplicate_guard before insert on public.booking_requests
for each row execute function private.guard_exact_booking_duplicate();
