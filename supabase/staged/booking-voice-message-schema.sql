-- REVIEW DRAFT ONLY. Apply together with voice report/delete lifecycle, not independently.
-- Existing text/image checks retained verbatim; the new type is gated to service-role writes.
begin;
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
commit;
