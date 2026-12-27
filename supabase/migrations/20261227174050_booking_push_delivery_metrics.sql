create table public.booking_push_delivery_metrics (
 id bigint generated always as identity primary key,
 created_at timestamptz not null default now(),
 event text not null check (event in ('request','accepted','declined','cancelled','completed','message','video_call')),
 channel text not null check(channel in ('web','android')),
 phase text not null check(phase in ('initial','retry')),
 outcome text not null check(outcome in ('sent','failed','unknown','invalid','skipped','no_device','scheduled')),
 n integer not null check(n between 1 and 100000)
);
alter table public.booking_push_delivery_metrics enable row level security;
revoke all on public.booking_push_delivery_metrics from public,anon,authenticated,service_role;
grant insert on public.booking_push_delivery_metrics to service_role;
grant usage on sequence public.booking_push_delivery_metrics_id_seq to service_role;
create index booking_push_metrics_created_idx on public.booking_push_delivery_metrics(created_at);
select cron.schedule('sathivo-booking-push-metrics-retention','20 21 * * *',$$delete from public.booking_push_delivery_metrics where created_at<now()-interval '14 days'$$);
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
