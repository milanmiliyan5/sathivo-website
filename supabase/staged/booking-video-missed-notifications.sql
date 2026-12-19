-- Add missed-ring alerts to the established private scheduled push queue.
-- No backfill: only new transitions from ringing to missed create an alert.
begin;
alter table extra_web_push_internal.events drop constraint events_kind_check;
alter table extra_web_push_internal.events add constraint events_kind_check
 check(kind in ('meeting','review','feature','publish','missed_video'));
create or replace function extra_web_push_internal.valid_event(e extra_web_push_internal.events) returns boolean
language sql stable set search_path='' as $$
 select e.expires_at>now() and exists(select 1 from auth.users u where u.id=e.target_user_id and (u.banned_until is null or u.banned_until<=now())) and
 case e.kind
 when 'meeting' then exists(select 1 from public.booking_requests b where b.id=e.subject_id and b.status='accepted' and b.requested_for=e.meeting_at and b.requested_for>now() and e.target_user_id in(b.customer_id,b.companion_id) and not exists(select 1 from public.user_blocks x where (x.blocker_id=b.customer_id and x.blocked_id=b.companion_id) or (x.blocker_id=b.companion_id and x.blocked_id=b.customer_id)))
 when 'review' then exists(select 1 from public.booking_reviews r join public.booking_requests b on b.id=r.booking_id where r.id=e.subject_id and r.companion_id=e.target_user_id and b.status='completed' and not exists(select 1 from public.user_blocks x where (x.blocker_id=r.reviewer_id and x.blocked_id=r.companion_id) or (x.blocker_id=r.companion_id and x.blocked_id=r.reviewer_id)))
 when 'publish' then exists(select 1 from public.companion_listings l where l.public_id=e.subject_id and l.user_id=e.target_user_id and l.published and l.moderation_status='active')
 when 'missed_video' then exists(
  select 1 from sathivo_video_internal.calls c
  where c.id=e.subject_id and c.receiver_id=e.target_user_id and c.status='missed'
   and sathivo_video_internal.eligible(c.booking_id,c.receiver_id)
   and coalesce((select receive from sathivo_video_internal.preferences p where p.booking_id=c.booking_id and p.user_id=c.receiver_id),true)
 )
 when 'feature' then true
 else false end
$$;
revoke all on function extra_web_push_internal.valid_event(extra_web_push_internal.events) from public,anon,authenticated;

create function sathivo_video_internal.on_missed_call() returns trigger
language plpgsql security definer set search_path='' as $$
declare caller_name text; message_body text; destination text;
begin
 if old.status<>'ringing' or new.status<>'missed'
  or new.expires_at>clock_timestamp() or new.expires_at<=clock_timestamp()-interval '1 hour'
  or new.started_at is not null
  or not sathivo_video_internal.eligible(new.booking_id,new.receiver_id)
  or not coalesce((select receive from sathivo_video_internal.preferences p where p.booking_id=new.booking_id and p.user_id=new.receiver_id),true)
 then return new; end if;
 select left(coalesce(nullif(btrim(m.display_name),''),'Sathivo member'),80) into caller_name
 from public.member_profiles m where m.user_id=new.caller_id;
 message_body:='You missed a video call from '||coalesce(caller_name,'Sathivo member')||'.';
 destination:='chat.html?booking='||new.booking_id;
 insert into extra_web_push_internal.events(kind,event_key,target_user_id,subject_id,title,body,url,expires_at)
 values('missed_video',new.id::text,new.receiver_id,new.id,'Missed video call',message_body,destination,new.expires_at+interval '1 hour')
 on conflict(kind,event_key,target_user_id) do nothing;
 if found then
  insert into public.notifications(id,user_id,kind,title,body,link)
  values(gen_random_uuid(),new.receiver_id,'system','Missed video call',message_body,destination);
 end if;
 return new;
exception when others then
 -- Notification infrastructure must never block the call status transition or cleanup.
 raise warning 'Optional missed video call notification could not be queued';
 return new;
end;
$$;
revoke all on function sathivo_video_internal.on_missed_call() from public,anon,authenticated,service_role;
create trigger video_call_missed_notification
 after update of status on sathivo_video_internal.calls
 for each row when(old.status='ringing' and new.status='missed')
 execute function sathivo_video_internal.on_missed_call();
commit;
