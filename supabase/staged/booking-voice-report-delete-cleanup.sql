-- REVIEW DRAFT ONLY: apply after booking-voice-message-schema.sql in the same release.
begin;
alter policy reports_create_own on public.user_reports with check (
 (select auth.uid())=reporter_id and reporter_id<>reported_user_id and status='open'
 and (exists(select 1 from public.booking_requests b where b.id=user_reports.booking_id and user_reports.reporter_id in(b.customer_id,b.companion_id) and user_reports.reported_user_id in(b.customer_id,b.companion_id))
 or (booking_id is null and exists(select 1 from public.companion_listings l where l.user_id=user_reports.reported_user_id and l.published)))
 and (reported_message_id is null or exists(
  select 1 from public.booking_messages m where m.id=user_reports.reported_message_id
   and m.booking_id=user_reports.booking_id and m.sender_id=user_reports.reported_user_id
   and m.sender_id<>(select auth.uid()) and m.deleted_for_everyone_at is null
   and (m.message_type='text' or (m.message_type='image' and m.photo_path is not null)
     or (m.message_type='voice' and m.voice_path is not null))
 ))
);

-- Private queue records the exact object before its message reference disappears.
create table public.booking_voice_cleanup_queue(
 message_id uuid primary key,
 voice_path text not null unique,
 queued_at timestamptz not null default now()
);
alter table public.booking_voice_cleanup_queue enable row level security;
revoke all on public.booking_voice_cleanup_queue from public,anon,authenticated;
grant select,delete on public.booking_voice_cleanup_queue to service_role;

-- Existing sender-only delete RPC redacts the row to text. This trigger clears
-- voice metadata atomically, without changing the existing photo cleanup.
create function private.queue_removed_booking_voice() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if old.message_type='voice' and old.voice_path is not null then
  if tg_op='DELETE' then
   insert into public.booking_voice_cleanup_queue(message_id,voice_path) values(old.id,old.voice_path) on conflict(message_id) do nothing;
  elsif new.deleted_for_everyone_at is not null and old.deleted_for_everyone_at is null and new.message_type='text' then
   insert into public.booking_voice_cleanup_queue(message_id,voice_path) values(old.id,old.voice_path) on conflict(message_id) do nothing;
   new.voice_path:=null;new.voice_duration_ms:=null;
  elsif new.voice_path is distinct from old.voice_path or new.message_type is distinct from old.message_type
     or new.voice_duration_ms is distinct from old.voice_duration_ms then
   raise exception 'Voice metadata is immutable' using errcode='42501';
  end if;
 end if;
 if tg_op='DELETE' then return old;end if;
 return new;
end $$;
revoke all on function private.queue_removed_booking_voice() from public,anon,authenticated;
create trigger queue_removed_booking_voice before update or delete on public.booking_messages
 for each row execute function private.queue_removed_booking_voice();

-- Serialize linked report submission with message redaction, so an accepted
-- report cannot lose its media between policy checking and deletion.
create function private.lock_reported_voice_message() returns trigger
language plpgsql security definer set search_path='' as $$
declare m public.booking_messages%rowtype; actor uuid:=auth.uid();
begin
 if new.reported_message_id is null then return new;end if;
 select * into m from public.booking_messages where id=new.reported_message_id for share;
 if not found then raise exception 'Message unavailable' using errcode='42501';end if;
 if m.message_type='voice' then
  if actor is null or actor<>new.reporter_id or m.sender_id<>new.reported_user_id
    or m.sender_id=actor or m.booking_id is distinct from new.booking_id
    or m.deleted_for_everyone_at is not null or not exists(
     select 1 from public.booking_requests b where b.id=m.booking_id
      and actor in(b.customer_id,b.companion_id) and m.sender_id in(b.customer_id,b.companion_id))
  then raise exception 'Message unavailable' using errcode='42501';end if;
 end if;
 return new;
end $$;
revoke all on function private.lock_reported_voice_message() from public,anon,authenticated;
create trigger lock_reported_voice_message before insert on public.user_reports
 for each row execute function private.lock_reported_voice_message();

-- Owner-only review of a specific linked report, including a retained redacted
-- voice message. Child-safety reports follow the existing escalation procedure.
create function sathivo_rpc_internal.authorize_reported_voice_review(p_report_id uuid)
returns text language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); path text;
begin
 if actor is null or not exists(select 1 from public.platform_admins where user_id=actor and role='owner') then
  raise exception 'Owner access required' using errcode='42501';
 end if;
 select coalesce(m.voice_path,q.voice_path) into path from public.user_reports r
 join public.booking_messages m on m.id=r.reported_message_id and m.booking_id=r.booking_id and m.sender_id=r.reported_user_id
 join public.booking_requests b on b.id=r.booking_id
 left join public.booking_voice_cleanup_queue q on q.message_id=m.id
 where r.id=p_report_id and r.status in('open','reviewed') and r.reason not in('child-safety','underage')
  and r.reporter_id<>r.reported_user_id and r.reporter_id in(b.customer_id,b.companion_id)
  and r.reported_user_id in(b.customer_id,b.companion_id)
  and (m.message_type='voice' or (m.deleted_for_everyone_at is not null and q.voice_path is not null))
  and coalesce(m.voice_path,q.voice_path)=m.booking_id::text||'/'||m.sender_id::text||'/'||m.id::text||'.wav'
  and exists(select 1 from storage.objects o where o.bucket_id='booking-chat-voice' and o.name=coalesce(m.voice_path,q.voice_path));
 if path is null then raise exception 'Reported voice unavailable or restricted' using errcode='42501';end if;
 insert into public.founder_audit(actor_id,action,target,before_value,after_value)
 values(actor,'reported_voice_review',p_report_id::text,null,'access_authorized');
 return path;
end $$;
revoke all on function sathivo_rpc_internal.authorize_reported_voice_review(uuid) from public,anon,authenticated,service_role;
grant execute on function sathivo_rpc_internal.authorize_reported_voice_review(uuid) to authenticated;
create function public.authorize_reported_voice_review(p_report_id uuid)
returns text language sql volatile security invoker set search_path='' as $$
 select sathivo_rpc_internal.authorize_reported_voice_review(p_report_id)
$$;
revoke all on function public.authorize_reported_voice_review(uuid) from public,anon,authenticated,service_role;
grant execute on function public.authorize_reported_voice_review(uuid) to authenticated;

-- Service-only candidate list. Never delete storage metadata directly in SQL.
-- 24h grace period for redacted/unattached files; all linked reports hold evidence until an approved retention policy is implemented.
-- Account/booking cascade deletion follows the existing report FK lifecycle.
create function sathivo_voice_internal.booking_voice_cleanup_candidates(p_limit integer)
returns table(voice_path text,message_id uuid) language sql security definer set search_path='' as $$
 select o.name,q.message_id
 from storage.objects o
 left join public.booking_voice_cleanup_queue q on q.voice_path=o.name
 where o.bucket_id='booking-chat-voice'
  and o.created_at<now()-interval '24 hours'
  and (q.message_id is null or q.queued_at<now()-interval '24 hours')
  and not exists(select 1 from public.booking_messages m where m.voice_path=o.name)
  and not exists(select 1 from public.user_reports r where r.reported_message_id=q.message_id)
 order by o.created_at limit greatest(1,least(coalesce(p_limit,25),100))
$$;
revoke all on function sathivo_voice_internal.booking_voice_cleanup_candidates(integer) from public,anon,authenticated,service_role;
grant execute on function sathivo_voice_internal.booking_voice_cleanup_candidates(integer) to service_role;
create function public.booking_voice_cleanup_candidates(p_limit integer default 25)
returns table(voice_path text,message_id uuid) language sql security invoker set search_path='' as $voice$
 select * from sathivo_voice_internal.booking_voice_cleanup_candidates(p_limit)
$voice$;
revoke all on function public.booking_voice_cleanup_candidates(integer) from public,anon,authenticated;
grant execute on function public.booking_voice_cleanup_candidates(integer) to service_role;
commit;
