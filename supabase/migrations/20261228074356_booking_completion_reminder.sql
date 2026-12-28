-- Completion reminder: stage 10 is independent of pending stages 1-9.
-- Existing accepted bookings that ended before activation are never backfilled.
set local lock_timeout = '2s';
set local statement_timeout = '15s';
alter table booking_reminder_internal.config add column completion_enabled_at timestamptz;
alter table booking_reminder_internal.events drop constraint events_stage_check,
 add constraint events_stage_check check(stage between 1 and 10);

create function booking_reminder_internal.enqueue_completion()
returns integer language plpgsql set search_path='' as $function$
declare rec record; nid uuid; n integer:=0;
begin
 for rec in
  select b.id,b.companion_id from public.booking_requests b
  join auth.users u on u.id=b.companion_id
  where b.status='accepted' and b.requested_for+make_interval(mins=>b.duration_minutes)>= (select c.completion_enabled_at from booking_reminder_internal.config c where c.id) and b.requested_for+make_interval(mins=>b.duration_minutes)<=clock_timestamp()-interval '30 minutes' and b.requested_for+make_interval(mins=>b.duration_minutes)>clock_timestamp()-interval '24 hours'
    and (u.banned_until is null or u.banned_until<=clock_timestamp())
    and not exists(select 1 from public.user_blocks x where (x.blocker_id=b.customer_id and x.blocked_id=b.companion_id) or (x.blocked_id=b.customer_id and x.blocker_id=b.companion_id))
    and not exists(select 1 from booking_reminder_internal.events e where e.booking_id=b.id and e.stage=10)
  order by b.requested_for limit 10 for update of b skip locked
 loop
  insert into public.notifications(user_id,kind,title,body,link)
  values(rec.companion_id,'booking','Booking completion reminder','Has your booked session ended? Please mark it complete only if it actually took place.','requests.html?id='||rec.id::text)
  returning id into nid;
  insert into booking_reminder_internal.events(booking_id,stage,target_user_id,notification_id,email_due)
   values(rec.id,10,rec.companion_id,nid,false);
  n:=n+1;
 end loop;
 return n;
end $function$;
revoke all on function booking_reminder_internal.enqueue_completion() from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION booking_reminder_internal.tick()
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare n integer;
begin
 n:=booking_reminder_internal.enqueue()+booking_reminder_internal.enqueue_completion();
 if exists(select 1 from booking_reminder_internal.events e join public.booking_requests b on b.id=e.booking_id where e.claimed_at is null and e.created_at>now()-interval '30 minutes' and ((e.stage between 1 and 9 and b.status='pending' and b.requested_for>clock_timestamp()) or (e.stage=10 and b.status='accepted' and b.requested_for+make_interval(mins=>b.duration_minutes)>= (select c.completion_enabled_at from booking_reminder_internal.config c where c.id) and b.requested_for+make_interval(mins=>b.duration_minutes)<=clock_timestamp()-interval '30 minutes' and b.requested_for+make_interval(mins=>b.duration_minutes)>clock_timestamp()-interval '24 hours'))) then
  begin
   perform net.http_post(url:='https://ujutlzjsgbqtlisecpnh.supabase.co/functions/v1/scheduled-booking-reminders',
    headers:=jsonb_build_object('Content-Type','application/json','x-sathivo-scheduler',(select decrypted_secret from vault.decrypted_secrets where name='sathivo_booking_reminder_scheduler_v1')),
    body:='{}'::jsonb,timeout_milliseconds:=30000);
  exception when others then raise warning 'Booking reminder external dispatch unavailable'; end;
 end if;
 return n;
end $function$;

revoke all on function booking_reminder_internal.tick() from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.claim_scheduled_booking_reminders(p_token text)
 RETURNS TABLE(booking_id uuid, stage integer, target_user_id uuid, email_due boolean)
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if p_token is null or length(p_token)<>72 or not exists(select 1 from booking_reminder_internal.config c where c.token_hash=encode(sha256(convert_to(p_token,'UTF8')),'hex')) then
  raise exception 'Unauthorized' using errcode='42501';
 end if;
 return query with due as (
  select e.booking_id,e.stage from booking_reminder_internal.events e
  join public.booking_requests b on b.id=e.booking_id
  where e.claimed_at is null and e.created_at>now()-interval '30 minutes' and ((e.stage between 1 and 9 and b.status='pending' and b.requested_for>clock_timestamp() and b.created_at>now()-interval '7 days') or (e.stage=10 and b.status='accepted' and b.requested_for+make_interval(mins=>b.duration_minutes)>= (select c.completion_enabled_at from booking_reminder_internal.config c where c.id) and b.requested_for+make_interval(mins=>b.duration_minutes)<=clock_timestamp()-interval '30 minutes' and b.requested_for+make_interval(mins=>b.duration_minutes)>clock_timestamp()-interval '24 hours'))
   and b.companion_id=e.target_user_id
   and not exists(select 1 from public.user_blocks x where (x.blocker_id=b.customer_id and x.blocked_id=b.companion_id) or (x.blocked_id=b.customer_id and x.blocker_id=b.companion_id))
  order by e.created_at limit 10 for update of e skip locked
 ), claimed as (
  update booking_reminder_internal.events e set claimed_at=now() from due d
  where e.booking_id=d.booking_id and e.stage=d.stage
  returning e.booking_id,e.stage,e.target_user_id,e.email_due
 ) select c.booking_id,c.stage,c.target_user_id,c.email_due from claimed c;
end $function$;

revoke all on function public.claim_scheduled_booking_reminders(text) from public,anon,authenticated;
grant execute on function public.claim_scheduled_booking_reminders(text) to service_role;
update booking_reminder_internal.config set completion_enabled_at=clock_timestamp() where id;
