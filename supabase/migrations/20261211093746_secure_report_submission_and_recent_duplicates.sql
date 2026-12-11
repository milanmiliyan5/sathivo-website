-- Restrict authenticated clients to the report submission fields.
revoke insert on public.user_reports from authenticated;
grant insert (reporter_id,reported_user_id,booking_id,reason,details) on public.user_reports to authenticated;
alter policy reports_create_own on public.user_reports with check (
 (select auth.uid())=reporter_id and reporter_id<>reported_user_id and status='open'
 and (exists(select 1 from public.booking_requests b where b.id=user_reports.booking_id and user_reports.reporter_id in(b.customer_id,b.companion_id) and user_reports.reported_user_id in(b.customer_id,b.companion_id))
 or (booking_id is null and exists(select 1 from public.companion_listings l where l.user_id=user_reports.reported_user_id and l.published)))
);
create function private.guard_recent_report_duplicate() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 new.details:=pg_catalog.btrim(new.details);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.reporter_id::text||':'||new.reported_user_id::text,0));
 if exists(select 1 from public.user_reports r
   where r.reporter_id=new.reporter_id and r.reported_user_id=new.reported_user_id
    and r.booking_id is not distinct from new.booking_id and r.reason=new.reason
    and pg_catalog.btrim(r.details)=new.details
    and r.created_at >= pg_catalog.clock_timestamp()-interval '60 seconds') then
  raise exception 'Duplicate report submitted recently' using errcode='23505';
 end if;
 return new;
end $$;
revoke all on function private.guard_recent_report_duplicate() from public,anon,authenticated;
create trigger guard_recent_report_duplicate before insert on public.user_reports for each row execute function private.guard_recent_report_duplicate();
