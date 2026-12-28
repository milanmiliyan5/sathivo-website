-- Track actual pg_net results for existing booking reminder dispatches only.
-- No new scheduler, pushes, recipient identifiers, headers, bodies or error text.
set local lock_timeout='2s';
set local statement_timeout='15s';
create table booking_reminder_internal.dispatch_health(
 id bigint generated always as identity primary key,
 request_id bigint unique,
 requested_at timestamptz not null default clock_timestamp(),
 completed_at timestamptz,
 http_status integer,
 result text not null check(result in ('pending','ok','failed','no_response','dispatch_error'))
);
create index dispatch_health_requested_at_idx on booking_reminder_internal.dispatch_health(requested_at desc);
alter table booking_reminder_internal.dispatch_health enable row level security;
revoke all on table booking_reminder_internal.dispatch_health from public,anon,authenticated,service_role;
create function booking_reminder_internal.collect_dispatch_health()
returns void language plpgsql set search_path='' as $body$
declare v_now timestamptz:=clock_timestamp();
begin
 update booking_reminder_internal.dispatch_health d
 set completed_at=r.created,http_status=r.status_code,
 result=case when coalesce(r.timed_out,false) or r.error_msg is not null or r.status_code is null then 'no_response'
  when r.status_code between 200 and 299 then 'ok' else 'failed' end
 from net._http_response r where r.id=d.request_id and d.result='pending' and r.created>=d.requested_at;
 update booking_reminder_internal.dispatch_health set result='no_response',completed_at=v_now
 where result='pending' and requested_at<v_now-interval '10 minutes';
 delete from booking_reminder_internal.dispatch_health where requested_at<v_now-interval '14 days';
end $body$;
revoke all on function booking_reminder_internal.collect_dispatch_health() from public,anon,authenticated,service_role;

create function booking_reminder_internal.dispatch_health_summary(v_now timestamptz)
returns jsonb language sql stable set search_path='' as $body$
 select jsonb_build_object(
  'last',(select jsonb_build_object('result',result,'http_status',http_status,'requested_at',requested_at,'completed_at',completed_at)
   from booking_reminder_internal.dispatch_health where result<>'pending' order by requested_at desc,id desc limit 1),
  'http_pending',(select count(*) from booking_reminder_internal.dispatch_health where result='pending'),
  'http_24h',(select jsonb_build_object('ok',count(*) filter(where result='ok'),'failed',count(*) filter(where result in ('failed','no_response','dispatch_error')),'total',count(*))
   from booking_reminder_internal.dispatch_health where requested_at>=v_now-interval '24 hours'),
  'events',(select jsonb_build_object(
    'created',count(*),'processed',count(*) filter(where e.finished_at is not null),
    'waiting',count(*) filter(where e.claimed_at is null and e.created_at>v_now-interval '30 minutes'
       and b.companion_id=e.target_user_id
       and ((e.stage between 1 and 9 and b.status='pending' and b.requested_for>v_now and b.created_at>v_now-interval '7 days')
        or (e.stage=10 and b.status='accepted' and b.requested_for+make_interval(mins=>b.duration_minutes)>v_now-interval '24 hours' and b.requested_for+make_interval(mins=>b.duration_minutes)<=v_now-interval '30 minutes' and b.requested_for+make_interval(mins=>b.duration_minutes)>=(select c.completion_enabled_at from booking_reminder_internal.config c where c.id)))
       and not exists(select 1 from public.user_blocks x where (x.blocker_id=b.customer_id and x.blocked_id=b.companion_id) or (x.blocker_id=b.companion_id and x.blocked_id=b.customer_id))),
    'processing',count(*) filter(where e.finished_at is null and e.claimed_at>=v_now-interval '5 minutes'),
    'unfinished',count(*) filter(where e.finished_at is null and e.claimed_at<v_now-interval '5 minutes'),
    'aged_unclaimed',count(*) filter(where e.claimed_at is null and e.created_at<=v_now-interval '30 minutes'),
    'web_accepted',coalesce(sum(e.web_push_count),0),'android_accepted',coalesce(sum(e.android_push_count),0))
   from booking_reminder_internal.events e join public.booking_requests b on b.id=e.booking_id
   where e.created_at>=v_now-interval '24 hours')
 )
$body$;
revoke all on function booking_reminder_internal.dispatch_health_summary(timestamptz) from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION booking_reminder_internal.tick()
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare n integer; v_request bigint;
begin
 -- Telemetry failures must never interrupt reminders.
 begin perform booking_reminder_internal.collect_dispatch_health();
 exception when others then raise warning 'Reminder monitoring unavailable'; end;
 n:=booking_reminder_internal.enqueue()+booking_reminder_internal.enqueue_completion();
 if exists(select 1 from booking_reminder_internal.events e join public.booking_requests b on b.id=e.booking_id where e.claimed_at is null and e.created_at>now()-interval '30 minutes' and ((e.stage between 1 and 9 and b.status='pending' and b.requested_for>clock_timestamp()) or (e.stage=10 and b.status='accepted' and b.requested_for+make_interval(mins=>b.duration_minutes)>= (select c.completion_enabled_at from booking_reminder_internal.config c where c.id) and b.requested_for+make_interval(mins=>b.duration_minutes)<=clock_timestamp()-interval '30 minutes' and b.requested_for+make_interval(mins=>b.duration_minutes)>clock_timestamp()-interval '24 hours'))) then
  begin
   v_request:=net.http_post(url:='https://ujutlzjsgbqtlisecpnh.supabase.co/functions/v1/scheduled-booking-reminders',
    headers:=jsonb_build_object('Content-Type','application/json','x-sathivo-scheduler',(select decrypted_secret from vault.decrypted_secrets where name='sathivo_booking_reminder_scheduler_v1')),
    body:='{}'::jsonb,timeout_milliseconds:=30000);
  exception when others then raise warning 'Booking reminder external dispatch unavailable'; end;
  begin
   insert into booking_reminder_internal.dispatch_health(request_id,result,completed_at)
   values(v_request,case when v_request is null then 'dispatch_error' else 'pending' end,case when v_request is null then clock_timestamp() else null end);
  exception when others then raise warning 'Reminder monitoring write unavailable'; end;
 end if;
 return n;
end $function$
;
CREATE OR REPLACE FUNCTION sathivo_rpc_internal.owner_system_health()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_now timestamptz:=now();
begin
 if auth.uid() is null or not exists(select 1 from public.platform_admins where user_id=auth.uid() and role='owner')
 then raise exception 'Owner access required' using errcode='42501'; end if;
 return jsonb_build_object(
 'generated_at',v_now,
 'probes',(select jsonb_agg(jsonb_build_object(
  'probe',k.probe,
  'state',case when l.requested_at is null then 'pending' when l.requested_at<v_now-interval '25 minutes' then 'stale' else l.result end,
  'checked_at',l.completed_at,'http_status',l.http_status,'elapsed_ms',l.elapsed_ms,
  'samples',coalesce(a.samples,0),'failed',coalesce(a.failed,0),
  'p95_ms',case when a.ok_samples>=5 then round(a.p95_ms)::integer else null end
 ) order by k.probe)
 from (values ('website'),('auth'),('data_api')) k(probe)
 left join lateral(select p.* from sathivo_monitor_internal.probes p where p.probe=k.probe and p.result<>'pending' order by p.slot desc limit 1) l on true
 left join lateral(select count(*) filter(where result<>'pending') samples,
  count(*) filter(where result in ('failed','no_response')) failed,
  count(*) filter(where result='ok' and elapsed_ms is not null) ok_samples,
  percentile_cont(.95) within group(order by elapsed_ms) filter(where result='ok') p95_ms
  from sathivo_monitor_internal.probes p where p.probe=k.probe and p.slot>=v_now-interval '24 hours') a on true),
 'jobs',(select coalesce(jsonb_agg(jsonb_build_object('name',j.jobname,'active',j.active,'last_status',l.status,'last_run',l.start_time,
 'failed',coalesce(a.failed,0),'completed',coalesce(a.completed,0)) order by j.jobname),'[]'::jsonb)
 from cron.job j
 left join lateral(select r.status,r.start_time from cron.job_run_details r where r.jobid=j.jobid order by r.start_time desc nulls last limit 1) l on true
 left join lateral(select count(*) filter(where r.status='failed') failed,count(*) filter(where r.status in ('failed','succeeded')) completed from cron.job_run_details r where r.jobid=j.jobid and r.start_time>=v_now-interval '24 hours') a on true
 where j.jobname like 'sathivo-%'),
 'booking_push_outcomes',(select coalesce(jsonb_agg(jsonb_build_object('channel',channel,'phase',phase,'outcome',outcome,'n',n)),'[]'::jsonb) from (select channel,phase,outcome,sum(n) n from public.booking_push_delivery_metrics where created_at>=v_now-interval '24 hours' group by 1,2,3) m),
 'reminder_dispatch',booking_reminder_internal.dispatch_health_summary(v_now),
 'notifications',jsonb_build_object(
  'extra_web_push_sent',(select coalesce(sum(sent),0) from extra_web_push_internal.events where created_at>=v_now-interval '24 hours'),
  'extra_web_push_failed',(select coalesce(sum(failed),0) from extra_web_push_internal.events where created_at>=v_now-interval '24 hours'),
  'reminder_email_statuses',(select coalesce(jsonb_object_agg(coalesce(s.email_status,'unknown'),s.n),'{}'::jsonb) from (select email_status,count(*) n from booking_reminder_internal.events where created_at>=v_now-interval '24 hours' group by email_status) s),
  'booking_emails_recorded',(select count(*) from public.booking_email_delivery_events where created_at>=v_now-interval '24 hours'),
  'booking_emails_marked_sent',(select count(*) from public.booking_email_delivery_events where created_at>=v_now-interval '24 hours' and sent_at is not null)
 ),
 'bookings_recorded',(select count(*) from public.booking_requests where created_at>=v_now-interval '24 hours')
 );
end
$function$
;
