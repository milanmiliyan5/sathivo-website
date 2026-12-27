-- Private, bounded synthetic health monitoring. No real user actions or sensitive payloads.
create schema if not exists sathivo_monitor_internal;
revoke all on schema sathivo_monitor_internal from public,anon,authenticated;

create table sathivo_monitor_internal.probes(
 slot timestamptz not null,
 probe text not null check (probe in ('website','auth','data_api')),
 request_id bigint not null unique,
 requested_at timestamptz not null default clock_timestamp(),
 completed_at timestamptz,
 http_status integer,
 elapsed_ms integer check(elapsed_ms>=0),
 result text not null default 'pending' check(result in ('pending','ok','failed','no_response')),
 primary key(slot,probe)
);
alter table sathivo_monitor_internal.probes enable row level security;
revoke all on sathivo_monitor_internal.probes from public,anon,authenticated;

create function sathivo_monitor_internal.tick()
returns void language plpgsql set search_path='' as $$
declare
 v_now timestamptz:=clock_timestamp();
 v_slot timestamptz:=date_bin(interval '15 minutes',v_now,'2000-01-01 00:00+00'::timestamptz);
 v_headers jsonb:=jsonb_build_object('apikey','sb_publishable_WxQDyzYxO4fJxT4TrKffpQ_5QMJ8QT-','Content-Type','application/json');
begin
 if not pg_try_advisory_xact_lock(72619306) then return; end if;
 -- Only fixed monitored endpoint IDs; never retain response bodies or error messages.
 update sathivo_monitor_internal.probes p set
  completed_at=r.created,
  http_status=r.status_code,
  elapsed_ms=greatest(0,round(extract(epoch from (r.created-p.requested_at))*1000)::integer),
  result=case when not coalesce(r.timed_out,false) and r.error_msg is null and r.status_code between 200 and 299
    and case p.probe
      when 'website' then coalesce(r.content_type,'') ilike '%text/html%' and position('Sathivo' in coalesce(r.content,''))>0
      when 'auth' then coalesce(r.content_type,'') ilike '%json%'
      when 'data_api' then btrim(coalesce(r.content,'')) in ('true','false')
      else false end
    then 'ok' else 'failed' end
 from net._http_response r where p.request_id=r.id and p.result='pending';
 update sathivo_monitor_internal.probes set result='no_response',completed_at=v_now
 where result='pending' and requested_at<v_now-interval '2 minutes';

 if not exists(select 1 from sathivo_monitor_internal.probes where slot=v_slot) then
  insert into sathivo_monitor_internal.probes(slot,probe,request_id)
  values (v_slot,'website',net.http_get(url:='https://sathivo.co/',timeout_milliseconds:=10000)),
         (v_slot,'auth',net.http_get(url:='https://ujutlzjsgbqtlisecpnh.supabase.co/auth/v1/health',headers:=v_headers,timeout_milliseconds:=10000)),
         (v_slot,'data_api',net.http_post(url:='https://ujutlzjsgbqtlisecpnh.supabase.co/rest/v1/rpc/sathivo_referral_open',body:='{}'::jsonb,headers:=v_headers,timeout_milliseconds:=10000));
 end if;
 -- Only this new telemetry table is retained for 14 days.
 delete from sathivo_monitor_internal.probes where slot<v_now-interval '14 days';
end
$$;
revoke all on function sathivo_monitor_internal.tick() from public,anon,authenticated;

create function sathivo_rpc_internal.owner_system_health()
returns jsonb language plpgsql stable security definer set search_path='' as $$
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
$$;
revoke all on function sathivo_rpc_internal.owner_system_health() from public,anon,authenticated;
grant execute on function sathivo_rpc_internal.owner_system_health() to authenticated;
create function public.owner_system_health() returns jsonb language sql stable security invoker set search_path='' as $$
 select sathivo_rpc_internal.owner_system_health()
$$;
revoke all on function public.owner_system_health() from public,anon,authenticated;
grant execute on function public.owner_system_health() to authenticated;

select sathivo_monitor_internal.tick();
select cron.schedule('sathivo-system-health','*/5 * * * *','select sathivo_monitor_internal.tick();');
