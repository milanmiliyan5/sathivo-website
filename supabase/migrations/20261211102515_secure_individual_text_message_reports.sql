alter table public.user_reports add column reported_message_id uuid references public.booking_messages(id) on delete set null;
create index user_reports_reported_message_idx on public.user_reports(reported_message_id) where reported_message_id is not null;
grant insert (reported_message_id) on public.user_reports to authenticated;
alter policy reports_create_own on public.user_reports with check (
 (select auth.uid())=reporter_id and reporter_id<>reported_user_id and status='open'
 and (exists(select 1 from public.booking_requests b where b.id=user_reports.booking_id and user_reports.reporter_id in(b.customer_id,b.companion_id) and user_reports.reported_user_id in(b.customer_id,b.companion_id))
 or (booking_id is null and exists(select 1 from public.companion_listings l where l.user_id=user_reports.reported_user_id and l.published)))
 and (reported_message_id is null or exists(
  select 1 from public.booking_messages m
  where m.id=user_reports.reported_message_id and m.booking_id=user_reports.booking_id
   and m.sender_id=user_reports.reported_user_id and m.sender_id<>(select auth.uid())
   and m.message_type='text' and m.deleted_for_everyone_at is null
 ))
);
create or replace function private.guard_recent_report_duplicate() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 new.details:=pg_catalog.btrim(new.details);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.reporter_id::text||':'||new.reported_user_id::text,0));
 if exists(select 1 from public.user_reports r
   where r.reporter_id=new.reporter_id and r.reported_user_id=new.reported_user_id
    and r.booking_id is not distinct from new.booking_id and r.reason=new.reason
    and r.reported_message_id is not distinct from new.reported_message_id
    and pg_catalog.btrim(r.details)=new.details
    and r.created_at >= pg_catalog.clock_timestamp()-interval '60 seconds') then
  raise exception 'Duplicate report submitted recently' using errcode='23505';
 end if;
 return new;
end $$;
revoke all on function private.guard_recent_report_duplicate() from public,anon,authenticated;
