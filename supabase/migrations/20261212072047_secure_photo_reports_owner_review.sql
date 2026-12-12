alter policy reports_create_own on public.user_reports with check (
 (select auth.uid())=reporter_id and reporter_id<>reported_user_id and status='open'
 and (exists(select 1 from public.booking_requests b where b.id=user_reports.booking_id and user_reports.reporter_id in(b.customer_id,b.companion_id) and user_reports.reported_user_id in(b.customer_id,b.companion_id))
 or (booking_id is null and exists(select 1 from public.companion_listings l where l.user_id=user_reports.reported_user_id and l.published)))
 and (reported_message_id is null or exists(
  select 1 from public.booking_messages m where m.id=user_reports.reported_message_id
   and m.booking_id=user_reports.booking_id and m.sender_id=user_reports.reported_user_id
   and m.sender_id<>(select auth.uid()) and m.deleted_for_everyone_at is null
   and (m.message_type='text' or (m.message_type='image' and m.photo_path is not null))
 ))
);
revoke update on public.user_reports from authenticated;
grant update(status) on public.user_reports to authenticated;
create function sathivo_rpc_internal.authorize_reported_photo_review(p_report_id uuid)
returns text language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); path text;
begin
 if actor is null or not exists(select 1 from public.platform_admins where user_id=actor and role='owner') then
  raise exception 'Owner access required' using errcode='42501';
 end if;
 select m.photo_path into path from public.user_reports r
 join public.booking_messages m on m.id=r.reported_message_id and m.booking_id=r.booking_id and m.sender_id=r.reported_user_id
 join public.booking_requests b on b.id=r.booking_id
 where r.id=p_report_id and r.status in ('open','reviewed')
 and r.reason not in ('child-safety','underage')
 and r.reporter_id<>r.reported_user_id and r.reporter_id in (b.customer_id,b.companion_id)
 and r.reported_user_id in (b.customer_id,b.companion_id)
 and m.message_type='image' and not m.view_once and m.deleted_for_everyone_at is null
 and m.photo_path like m.booking_id::text||'/'||m.sender_id::text||'/%'
 and exists(select 1 from storage.objects o where o.bucket_id='booking-chat-photos' and o.name=m.photo_path);
 if path is null then raise exception 'Reported photo unavailable or restricted' using errcode='42501'; end if;
 insert into public.founder_audit(actor_id,action,target,before_value,after_value)
 values(actor,'reported_photo_review',p_report_id::text,null,'access_authorized');
 return path;
end $$;
revoke all on function sathivo_rpc_internal.authorize_reported_photo_review(uuid) from public,anon,authenticated,service_role;
grant execute on function sathivo_rpc_internal.authorize_reported_photo_review(uuid) to authenticated;
create function public.authorize_reported_photo_review(p_report_id uuid)
returns text language sql volatile security invoker set search_path='' as $$
 select sathivo_rpc_internal.authorize_reported_photo_review(p_report_id)
$$;
revoke all on function public.authorize_reported_photo_review(uuid) from public,anon,authenticated,service_role;
grant execute on function public.authorize_reported_photo_review(uuid) to authenticated;
