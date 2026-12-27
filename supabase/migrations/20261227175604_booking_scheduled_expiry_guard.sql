create or replace function private.guard_booking_scheduled_expiry()
returns trigger language plpgsql set search_path='' as $$
begin
 if old.status='pending' and old.requested_for <= clock_timestamp()
    and new.status is distinct from old.status then
  raise exception 'This booking request has expired. Please send a new request.' using errcode='PT409';
 end if;
 return new;
end $$;
revoke all on function private.guard_booking_scheduled_expiry() from public,anon,authenticated;
create trigger booking_deadline_guard before update of status on public.booking_requests
 for each row execute function private.guard_booking_scheduled_expiry();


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
  where e.claimed_at is null and e.created_at>now()-interval '30 minutes' and b.status='pending' and b.requested_for>clock_timestamp()
   and b.companion_id=e.target_user_id and b.created_at>now()-interval '7 days'
   and not exists(select 1 from public.user_blocks x where (x.blocker_id=b.customer_id and x.blocked_id=b.companion_id) or (x.blocked_id=b.customer_id and x.blocker_id=b.companion_id))
  order by e.created_at limit 10 for update of e skip locked
 ), claimed as (
  update booking_reminder_internal.events e set claimed_at=now() from due d
  where e.booking_id=d.booking_id and e.stage=d.stage
  returning e.booking_id,e.stage,e.target_user_id,e.email_due
 ) select c.booking_id,c.stage,c.target_user_id,c.email_due from claimed c;
end $function$;

CREATE OR REPLACE FUNCTION booking_reminder_internal.enqueue()
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare b record; nid uuid; n integer:=0; need_email boolean;
begin
 for b in
  select r.id,r.companion_id,booking_reminder_internal.stage(now()-r.created_at) as stage
  from public.booking_requests r
  join auth.users u on u.id=r.companion_id
  where r.status='pending' and r.requested_for>clock_timestamp() and r.created_at>now()-interval '7 days'
    and r.created_at<=now()-interval '30 minutes'
    and (u.banned_until is null or u.banned_until<=now())
    and not exists(select 1 from public.user_blocks x where (x.blocker_id=r.customer_id and x.blocked_id=r.companion_id) or (x.blocked_id=r.customer_id and x.blocker_id=r.companion_id))
    and not exists(select 1 from booking_reminder_internal.events e where e.booking_id=r.id and (e.stage>=booking_reminder_internal.stage(now()-r.created_at) or e.created_at>now()-interval '30 minutes'))
  order by r.created_at limit 50 for update of r skip locked
 loop
  need_email:=b.stage>=4 and not exists(select 1 from booking_reminder_internal.events e where e.booking_id=b.id and e.email_due);
  insert into public.notifications(user_id,kind,title,body,link)
  values(b.companion_id,'booking','Pending booking reminder','You have a pending booking request. Please review and respond. Please respond before the scheduled time.','requests.html?id='||b.id::text)
  returning id into nid;
  insert into booking_reminder_internal.events(booking_id,stage,target_user_id,notification_id,email_due)
   values(b.id,b.stage,b.companion_id,nid,need_email);
  n:=n+1;
 end loop;
 return n;
end $function$;

CREATE OR REPLACE FUNCTION booking_reminder_internal.tick()
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare n integer;
begin
 n:=booking_reminder_internal.enqueue();
 if exists(select 1 from booking_reminder_internal.events e join public.booking_requests b on b.id=e.booking_id where e.claimed_at is null and e.created_at>now()-interval '30 minutes' and b.status='pending' and b.requested_for>clock_timestamp()) then
  begin
   perform net.http_post(url:='https://ujutlzjsgbqtlisecpnh.supabase.co/functions/v1/scheduled-booking-reminders',
    headers:=jsonb_build_object('Content-Type','application/json','x-sathivo-scheduler',(select decrypted_secret from vault.decrypted_secrets where name='sathivo_booking_reminder_scheduler_v1')),
    body:='{}'::jsonb,timeout_milliseconds:=30000);
  exception when others then raise warning 'Booking reminder external dispatch unavailable'; end;
 end if;
 return n;
end $function$;

CREATE OR REPLACE FUNCTION sathivo_rpc_internal.admin_visual_summary()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 today date:=(now() at time zone 'Asia/Kolkata')::date;
 start_day date:=today-29;
 payload jsonb;
begin
 if auth.uid() is null or not exists(select 1 from public.platform_admins where user_id=auth.uid()) then
   raise exception 'Admin access required' using errcode='42501';
 end if;
 with recent_activity as (
   select 'USER'::text as kind,coalesce(nullif(btrim(p.display_name),''),nullif(btrim(u.raw_user_meta_data->>'display_name'),''),nullif(btrim(u.raw_user_meta_data->>'full_name'),''),nullif(btrim(u.raw_user_meta_data->>'name'),''),'Unnamed member') as title,
    'Joined as '||coalesce(case when p.user_id is null then 'signup_only' else p.profile_kind::text end,'member') as detail,u.created_at as at
   from (select id,raw_user_meta_data,created_at from auth.users order by created_at desc,id limit 10) u
   left join public.member_profiles p on p.user_id=u.id
   union all
   select 'BOOK',coalesce(b.customer_display_name,'Customer')||' → '||coalesce(b.companion_display_name,'Companion'),coalesce(b.category,'Booking')||' · '||coalesce(b.status::text,'unknown'),b.created_at
   from (select customer_display_name,companion_display_name,category,status,created_at from public.booking_requests order by created_at desc,id limit 10) b
   union all
   select case when s.category='feedback' then 'FEED' else 'HELP' end,coalesce(s.subject,case when s.category='feedback' then 'Feedback' else 'Support request' end),
    case when s.category='feedback' then (case when coalesce(s.rating,0)>0 then s.rating::text||'/5 · ' else '' end)||coalesce(s.status::text,'open')
    else coalesce(s.category,'support')||' · '||coalesce(s.status::text,'unknown') end,s.created_at
   from (select category,subject,rating,status,created_at from public.support_requests order by created_at desc,id limit 10) s
   union all
   select 'SAFE','Report: '||coalesce(r.reason,'other'),coalesce(r.status::text,'open'),r.created_at
   from (select reason,status,created_at from public.user_reports order by created_at desc,id limit 10) r
 ),
 recent_top as (select kind,title,detail,at from recent_activity where at is not null order by at desc,kind,title limit 10),
 issue_counts as (
   select count(*) filter(where category='feedback' and status in ('open','reviewed')) as open_feedback,
    count(*) filter(where category='technical' or feedback_type='bug') as total_issues,
    count(*) filter(where (category='technical' or feedback_type='bug') and status in ('open','reviewed')) as open_issues
   from public.support_requests
 ),
 issue_preview as (
   select coalesce(subject,'Technical report') as subject,status::text as status,created_at
   from public.support_requests where (category='technical' or feedback_type='bug') and status in ('open','reviewed')
   order by created_at desc,id limit 10
 ),
 days as (select start_day+i as day from generate_series(0,29) i),
 visitors as (
   select visit_date as day,count(*) as n from public.site_daily_visitors where visit_date between start_day and today group by visit_date
 ),
 signups as (
   select (created_at at time zone 'Asia/Kolkata')::date as day,count(*) as n from auth.users
   where created_at>=start_day::timestamp at time zone 'Asia/Kolkata' and created_at<(today+1)::timestamp at time zone 'Asia/Kolkata' group by 1
 ),
 bookings as (
   select (created_at at time zone 'Asia/Kolkata')::date as day,count(*) as n from public.booking_requests
   where created_at>=start_day::timestamp at time zone 'Asia/Kolkata' and created_at<(today+1)::timestamp at time zone 'Asia/Kolkata' group by 1
 ),
 hours as (
   select generate_series(0,extract(hour from now() at time zone 'Asia/Kolkata')::integer) as hour
 ),
 hour_visitors as (
   select extract(hour from first_seen at time zone 'Asia/Kolkata')::integer as hour,count(*) as n
   from public.site_daily_visitors where visit_date=today and first_seen>=today::timestamp at time zone 'Asia/Kolkata' and first_seen<=now() group by 1
 ),
 hour_signups as (
   select extract(hour from created_at at time zone 'Asia/Kolkata')::integer as hour,count(*) as n
   from auth.users where created_at>=today::timestamp at time zone 'Asia/Kolkata' and created_at<=now() group by 1
 ),
 hour_bookings as (
   select extract(hour from created_at at time zone 'Asia/Kolkata')::integer as hour,count(*) as n
   from public.booking_requests where created_at>=today::timestamp at time zone 'Asia/Kolkata' and created_at<=now() group by 1
 ),
 cities as (
   select min(btrim(city_name)) as city,count(*) as n from public.companion_listings
   where published and moderation_status='active' and nullif(btrim(city_name),'') is not null
   group by lower(btrim(city_name)) order by n desc,city limit 8
 ),
 ranked as (
   select l.display_name,s.points,s.completed_count,s.public_id from top_companions_internal.snapshot s
   join public.companion_listings l on l.public_id=s.public_id join auth.users u on u.id=l.user_id
   where l.published and l.moderation_status='active' and l.adult_confirmed and l.boundaries_accepted
    and l.email_verified_at is not null and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<=now())
    and not exists(select 1 from top_companions_internal.opt_out o where o.user_id=l.user_id) and s.points>100
   order by s.points desc,s.public_id limit 5
 )
 select jsonb_build_object(
 'calculated_at',now(),
 'booking_states',(select jsonb_build_object(
 'pending_bookings',count(*) filter(where status='pending' and requested_for>now()),
 'expired_bookings',count(*) filter(where status='pending' and requested_for<=now()),
 'accepted_bookings',count(*) filter(where status='accepted'),
 'awaiting_completion',count(*) filter(where status='accepted' and requested_for+duration_minutes*interval '1 minute'<=now()),
 'completed_bookings',count(*) filter(where status='completed'),
 'cancelled_bookings',count(*) filter(where status='cancelled'),
 'declined_bookings',count(*) filter(where status='declined'),
 'total_bookings',count(*)) from public.booking_requests),
 'recent_activity',coalesce((select jsonb_agg(to_jsonb(t) order by t.at desc,t.kind,t.title) from recent_top t),'[]'::jsonb),
 'issue_counts',(select to_jsonb(i) from issue_counts i),
 'issue_preview',coalesce((select jsonb_agg(to_jsonb(i) order by i.created_at desc) from issue_preview i),'[]'::jsonb),
 'days',(select jsonb_agg(jsonb_build_object('day',d.day,'visitors',coalesce(v.n,0),'signups',coalesce(s.n,0),'bookings',coalesce(b.n,0)) order by d.day)
 from days d left join visitors v using(day) left join signups s using(day) left join bookings b using(day)),
 'hours',(select jsonb_agg(jsonb_build_object('hour',h.hour,'visitors',coalesce(v.n,0),'signups',coalesce(s.n,0),'bookings',coalesce(b.n,0)) order by h.hour) from hours h left join hour_visitors v using(hour) left join hour_signups s using(hour) left join hour_bookings b using(hour)),
 'cities',coalesce((select jsonb_agg(jsonb_build_object('city',city,'count',n) order by n desc,city) from cities),'[]'::jsonb),
 'top_companions',coalesce((select jsonb_agg(jsonb_build_object('name',display_name,'points',points,'completed',completed_count) order by points desc,public_id) from ranked),'[]'::jsonb)
 ) into payload;
 return payload;
end $function$;