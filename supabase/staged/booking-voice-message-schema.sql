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

-- Service role is the only caller; identity is verified by Edge Auth before invoking.
-- Existing before-insert triggers still enforce sender restriction and age gate.
create function public.commit_booking_voice(p_actor uuid,p_booking uuid,p_id uuid,p_duration integer)
returns uuid language plpgsql security invoker set search_path='' as $$
declare b public.booking_requests%rowtype; existing public.booking_messages%rowtype; path text;
begin
 if p_actor is null or p_booking is null or p_id is null or p_duration is null or p_duration not between 1 and 60000 then
  raise exception 'Invalid voice request' using errcode='22023';
 end if;
 select * into b from public.booking_requests where id=p_booking for update;
 if not found or p_actor not in(b.customer_id,b.companion_id) then raise exception 'Messaging unavailable' using errcode='42501'; end if;
 select * into existing from public.booking_messages where id=p_id;
 if found then
  if existing.sender_id=p_actor and existing.booking_id=p_booking and existing.message_type='voice' and existing.deleted_for_everyone_at is null then return p_id; end if;
  raise exception 'Message ID unavailable' using errcode='23505';
 end if;
 if b.status is distinct from 'accepted' or exists(select 1 from public.user_blocks u where (u.blocker_id=b.customer_id and u.blocked_id=b.companion_id) or (u.blocker_id=b.companion_id and u.blocked_id=b.customer_id))
 or exists(select 1 from public.account_policy_warnings w where w.user_id=p_actor and w.acknowledged_at is null)
 or exists(select 1 from public.founder_member_restrictions r where r.restricted and r.user_id=p_actor)
 then raise exception 'Messaging unavailable' using errcode='42501'; end if;
 path=p_booking::text||'/'||p_actor::text||'/'||p_id::text||'.wav';
 if not exists(select 1 from storage.objects o where o.bucket_id='booking-chat-voice' and o.name=path and o.created_at>now()-interval '1 hour') then raise exception 'Audio unavailable' using errcode='22023'; end if;
 -- Explicit sender/booking guard above is mandatory because service role bypasses RLS.
 insert into public.booking_messages(id,booking_id,sender_id,message_type,body,voice_path,voice_duration_ms)
 values(p_id,p_booking,p_actor,'voice','Voice message — open Sathivo website to listen.',path,p_duration);
 return p_id;
end $$;
revoke all on function public.commit_booking_voice(uuid,uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.commit_booking_voice(uuid,uuid,uuid,integer) to service_role;

-- Only original participants can download attached, non-deleted audio; message RLS also honors hides.
create policy booking_voice_participant_read on storage.objects for select to authenticated
 using (bucket_id='booking-chat-voice' and exists(
  select 1 from public.booking_messages m join public.booking_requests b on b.id=m.booking_id
  where m.voice_path=objects.name and m.message_type='voice' and m.deleted_for_everyone_at is null
  and (select auth.uid()) in(b.customer_id,b.companion_id)));
commit;
