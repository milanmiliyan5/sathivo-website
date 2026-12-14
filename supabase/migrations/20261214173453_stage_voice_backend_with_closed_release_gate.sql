begin;
set local lock_timeout='3s';
set local statement_timeout='30s';
-- REVIEW DRAFT ONLY. Apply together with voice report/delete lifecycle, not independently.
-- Existing text/image checks retained verbatim; the new type is gated to service-role writes.

alter table public.booking_messages
 add column voice_path text,
 add column voice_duration_ms integer;
alter table public.booking_messages drop constraint booking_messages_content_check,
 drop constraint booking_messages_message_type_check;
alter table public.booking_messages
 add constraint booking_messages_message_type_check check(message_type in ('text','image','voice')),
 add constraint booking_messages_content_check check(
  (message_type='text' and char_length(trim(body)) between 1 and 2000 and photo_path is null and voice_path is null and voice_duration_ms is null)
  or (message_type='image' and char_length(body)<=1000 and photo_path is not null and voice_path is null and voice_duration_ms is null)
  or (message_type='voice' and body='Voice message — open Sathivo website to listen.' and photo_path is null and not view_once
      and voice_path is not null and voice_path=booking_id::text||'/'||sender_id::text||'/'||id::text||'.wav'
      and voice_duration_ms is not null and voice_duration_ms between 1 and 60000 and deleted_for_everyone_at is null));
create unique index booking_messages_voice_path_unique on public.booking_messages(voice_path) where voice_path is not null;

-- Restrictive policy leaves all original text/photo INSERT rules intact. No direct client voice writes.
create policy booking_messages_no_direct_voice_insert on public.booking_messages
 as restrictive for insert to authenticated,anon with check (message_type<>'voice');

-- Narrow private service-only RPCs; existing service-role table grants remain unchanged.
create schema sathivo_voice_internal;
revoke all on schema sathivo_voice_internal from public,anon,authenticated;
grant usage on schema sathivo_voice_internal to service_role;
create table sathivo_voice_internal.release_gate (
 singleton boolean primary key default true check(singleton), enabled boolean not null default false
);
insert into sathivo_voice_internal.release_gate(singleton,enabled) values(true,false);
create table sathivo_voice_internal.upload_reservations (
 message_id uuid primary key, actor uuid not null, booking_id uuid not null,
 created_at timestamptz not null default now()
);
create index voice_reservation_actor_time on sathivo_voice_internal.upload_reservations(actor,created_at);
alter table sathivo_voice_internal.release_gate enable row level security;
alter table sathivo_voice_internal.upload_reservations enable row level security;
revoke all on sathivo_voice_internal.release_gate,sathivo_voice_internal.upload_reservations from public,anon,authenticated,service_role;

create function sathivo_voice_internal.check_send(p_actor uuid,p_booking uuid)
returns void language plpgsql security definer set search_path='' as $$
declare b public.booking_requests%rowtype;
begin
 if p_actor is null or p_booking is null or not exists(select 1 from sathivo_voice_internal.release_gate where singleton and enabled) then
  raise exception 'Voice messaging unavailable' using errcode='42501';
 end if;
 select * into b from public.booking_requests where id=p_booking for update;
 if not found or p_actor not in(b.customer_id,b.companion_id) or b.status is distinct from 'accepted'
 or exists(select 1 from public.user_blocks u where (u.blocker_id=b.customer_id and u.blocked_id=b.companion_id) or (u.blocker_id=b.companion_id and u.blocked_id=b.customer_id))
 or exists(select 1 from public.account_policy_warnings w where w.user_id=p_actor and w.acknowledged_at is null)
 or exists(select 1 from public.founder_member_restrictions r where r.restricted and r.user_id=p_actor)
 or exists(select 1 from private.sathivo_age_screenings s where s.user_id in(b.customer_id,b.companion_id) and not s.eligible)
 then raise exception 'Messaging unavailable' using errcode='42501'; end if;
end $$;
revoke all on function sathivo_voice_internal.check_send(uuid,uuid) from public,anon,authenticated,service_role;

create function sathivo_voice_internal.prepare_booking_voice(p_actor uuid,p_booking uuid,p_id uuid)
returns text language plpgsql security definer set search_path='' as $$
declare existing public.booking_messages%rowtype; reserved sathivo_voice_internal.upload_reservations%rowtype;
begin
 if p_id is null then raise exception 'Invalid voice request' using errcode='22023'; end if;
 perform sathivo_voice_internal.check_send(p_actor,p_booking);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('voice:'||p_actor::text,0));
 select * into existing from public.booking_messages where id=p_id;
 if found then
  if existing.sender_id=p_actor and existing.booking_id=p_booking and existing.message_type='voice' and existing.deleted_for_everyone_at is null then return 'existing'; end if;
  raise exception 'Message ID unavailable' using errcode='23505';
 end if;
 select * into reserved from sathivo_voice_internal.upload_reservations where message_id=p_id;
 if found then
  if reserved.actor=p_actor and reserved.booking_id=p_booking and reserved.created_at>now()-interval '15 minutes' then return 'ready'; end if;
  raise exception 'Voice request expired' using errcode='22023';
 end if;
 if (select count(*) from sathivo_voice_internal.upload_reservations where actor=p_actor and created_at>now()-interval '24 hours')>=20 then
  raise exception 'Voice daily limit reached' using errcode='P0001';
 end if;
 insert into sathivo_voice_internal.upload_reservations(message_id,actor,booking_id) values(p_id,p_actor,p_booking);
 return 'ready';
end $$;
revoke all on function sathivo_voice_internal.prepare_booking_voice(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function sathivo_voice_internal.prepare_booking_voice(uuid,uuid,uuid) to service_role;
create function public.prepare_booking_voice(p_actor uuid,p_booking uuid,p_id uuid)
returns text language sql security invoker set search_path='' as $$ select sathivo_voice_internal.prepare_booking_voice(p_actor,p_booking,p_id) $$;
revoke all on function public.prepare_booking_voice(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.prepare_booking_voice(uuid,uuid,uuid) to service_role;

create function sathivo_voice_internal.commit_booking_voice(p_actor uuid,p_booking uuid,p_id uuid,p_duration integer)
returns uuid language plpgsql security definer set search_path='' as $$
declare existing public.booking_messages%rowtype; path text;
begin
 if p_id is null or p_duration is null or p_duration not between 1 and 60000 then
  raise exception 'Invalid voice request' using errcode='22023';
 end if;
 perform sathivo_voice_internal.check_send(p_actor,p_booking);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('voice:'||p_actor::text,0));
 select * into existing from public.booking_messages where id=p_id;
 if found then
  if existing.sender_id=p_actor and existing.booking_id=p_booking and existing.message_type='voice' and existing.deleted_for_everyone_at is null then return p_id; end if;
  raise exception 'Message ID unavailable' using errcode='23505';
 end if;
 if not exists(select 1 from sathivo_voice_internal.upload_reservations r where r.message_id=p_id and r.actor=p_actor and r.booking_id=p_booking and r.created_at>now()-interval '15 minutes') then raise exception 'Voice request expired' using errcode='22023'; end if;
 path=p_booking::text||'/'||p_actor::text||'/'||p_id::text||'.wav';
 if not exists(select 1 from storage.objects o where o.bucket_id='booking-chat-voice' and o.name=path and o.created_at>now()-interval '1 hour') then raise exception 'Audio unavailable' using errcode='22023'; end if;
 insert into public.booking_messages(id,booking_id,sender_id,message_type,body,voice_path,voice_duration_ms)
 values(p_id,p_booking,p_actor,'voice','Voice message — open Sathivo website to listen.',path,p_duration);
 return p_id;
end $$;
revoke all on function sathivo_voice_internal.commit_booking_voice(uuid,uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function sathivo_voice_internal.commit_booking_voice(uuid,uuid,uuid,integer) to service_role;
create function public.commit_booking_voice(p_actor uuid,p_booking uuid,p_id uuid,p_duration integer)
returns uuid language sql security invoker set search_path='' as $$ select sathivo_voice_internal.commit_booking_voice(p_actor,p_booking,p_id,p_duration) $$;
revoke all on function public.commit_booking_voice(uuid,uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.commit_booking_voice(uuid,uuid,uuid,integer) to service_role;

-- Only original participants can download attached, non-deleted audio; message RLS also honors hides.
create policy booking_voice_participant_read on storage.objects for select to authenticated
 using (bucket_id='booking-chat-voice' and exists(
  select 1 from public.booking_messages m join public.booking_requests b on b.id=m.booking_id
  where m.voice_path=objects.name and m.message_type='voice' and m.deleted_for_everyone_at is null
  and (select auth.uid()) in(b.customer_id,b.companion_id)));

-- REVIEW DRAFT ONLY: apply after booking-voice-message-schema.sql in the same release.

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
