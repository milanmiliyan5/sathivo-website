-- Upgrade the empty, disabled pilot only. Never reprice existing obligations.
do $$ begin
 perform 1 from sathivo_referrals.campaign where id=1 for update;
 if not found or exists(select 1 from sathivo_referrals.campaign where enabled or launch_ready) or exists(select 1 from sathivo_referrals.entries) or exists(select 1 from sathivo_referrals.payouts) or exists(select 1 from sathivo_referrals.codes) or exists(select 1 from sathivo_referrals.signup_intents) then raise exception 'V2 requires empty disabled campaign; manual migration review required'; end if;
end $$;
CREATE OR REPLACE FUNCTION public.sathivo_referral_admin_review(p_id uuid, p_approve boolean, p_reason text DEFAULT ''::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
 declare e sathivo_referrals.entries%rowtype; c sathivo_referrals.campaign%rowtype;
 begin perform sathivo_referrals.owner_check(); select * into c from sathivo_referrals.campaign where id=1 for update;
 select * into e from sathivo_referrals.entries where id=p_id for update;
 if not found or e.status<>'pending' then raise exception 'Referral already reviewed or missing'; end if;
 if p_approve then
 if not c.launch_ready or not sathivo_referrals.eligible(e.referrer) or not sathivo_referrals.eligible(e.referred) or e.created_at>now()-interval '7 days' or (select count(*) from sathivo_referrals.activity where user_id=e.referred and day>=(e.created_at at time zone 'Asia/Kolkata')::date)<7 then raise exception 'Eligibility or activity requirements not met'; end if;
 elsif length(trim(p_reason))<3 then raise exception 'Rejection reason required'; end if;
 update sathivo_referrals.entries set status=case when p_approve then 'approved' else 'rejected' end,reviewed_at=now(),reviewed_by=auth.uid(),reason=nullif(left(trim(p_reason),250),'') where id=p_id;
 end $function$;

CREATE OR REPLACE FUNCTION sathivo_referrals.committed()
 RETURNS integer
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select coalesce(sum(n*25+case when n=3 then 25 else 0 end),0)::int
 from (select count(*)::int n from sathivo_referrals.entries where status in ('pending','approved') group by referrer) t
$function$;

CREATE OR REPLACE FUNCTION public.sathivo_referral_open()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce((select enabled and launch_ready and now()>=starts_at and now()<ends_at and sathivo_referrals.committed()+25<=budget from sathivo_referrals.campaign where id=1),false)
$function$;

CREATE OR REPLACE FUNCTION sathivo_referrals.earned(p_uid uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select (count(*)*25+case when count(*)=3 then 25 else 0 end)::int from sathivo_referrals.entries where referrer=p_uid and status='approved'
$function$;

CREATE OR REPLACE FUNCTION public.sathivo_referral_status()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
 declare uid uuid:=auth.uid(); c sathivo_referrals.campaign%rowtype; k text; n int; active boolean; access_ok boolean;
 begin
 if uid is null then raise exception 'Sign in required'; end if;

 if exists(select 1 from sathivo_referrals.preview_accounts p where p.user_id=uid and p.expires_at>now() and exists(select 1 from public.member_profiles m where m.user_id=uid and m.safety_id='STV-E5883C60' and m.gender='female' and m.adult_confirmed is true)) then
  return (select jsonb_build_object('visible',true,'active',false,'test_mode',true,'preview_version',2,'can_invite',p.approved<3,
    'code',p.code,'approved',p.approved,'earned',p.approved*25+(case when p.approved=3 then 25 else 0 end),
    'available',p.approved*25+(case when p.approved=3 then 25 else 0 end)-p.simulated_paid,'minimum',25,
    'referrals',coalesce((select jsonb_agg(jsonb_build_object('id',i,'status','approved','date',now(),'reason','SIMULATED TEST') order by i) from generate_series(1,p.approved) i),'[]'::jsonb),
    'payouts',case when p.simulated_paid>0 then jsonb_build_array(jsonb_build_object('amount',p.simulated_paid,'status','simulated','date',now(),'utr','TEST ONLY')) else '[]'::jsonb end)
  from sathivo_referrals.preview_accounts p where p.user_id=uid);
 end if;
 select * into c from sathivo_referrals.campaign where id=1;
 
 active:=c.enabled and c.launch_ready and now()>=c.starts_at and now()<c.ends_at;
 select code into k from sathivo_referrals.codes where user_id=uid;
 access_ok:=k is not null or (active and sathivo_referrals.eligible(uid));
 if not access_ok then return jsonb_build_object('visible',false); end if;
 if k is null then
 insert into sathivo_referrals.codes(user_id) values(uid) on conflict(user_id) do nothing;
 select code into k from sathivo_referrals.codes where user_id=uid;
 end if;
 select count(*) into n from sathivo_referrals.entries where referrer=uid and status='approved';
 return jsonb_build_object('visible',true,'active',coalesce(active,false),'can_invite',coalesce(active,false) and sathivo_referrals.eligible(uid) and sathivo_referrals.committed()+25+(case when (select count(*) from sathivo_referrals.entries where referrer=uid and status in ('pending','approved'))=2 then 25 else 0 end)<=c.budget and (select count(*) from sathivo_referrals.entries where referrer=uid)<3,
 'code',k,'approved',n,'earned',sathivo_referrals.earned(uid),'available',sathivo_referrals.available(uid),'minimum',25,
 'referrals',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'status',e.status,'date',e.created_at,'reason',e.reason) order by e.created_at) from sathivo_referrals.entries e where e.referrer=uid),'[]'::jsonb),
 'payouts',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'amount',p.amount,'status',p.status,'date',p.created_at,'utr',p.utr) order by p.created_at desc) from sathivo_referrals.payouts p where p.user_id=uid),'[]'::jsonb));
 end $function$;

CREATE OR REPLACE FUNCTION public.sathivo_referral_claim(p_code text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
 declare uid uuid:=auth.uid(); c sathivo_referrals.campaign%rowtype; k sathivo_referrals.codes%rowtype; n int; joined timestamptz;
 begin
 if uid is null then raise exception 'Sign in required'; end if;
 select * into c from sathivo_referrals.campaign where id=1 for update;
 if not c.enabled or not c.launch_ready or now()<c.starts_at or now()>=c.ends_at then return false; end if;
 select z.* into k from sathivo_referrals.codes z join sathivo_referrals.signup_intents i on i.code=z.code where i.user_id=uid and (p_code is null or z.code=upper(trim(p_code)));
 if not found or k.user_id=uid or not sathivo_referrals.eligible(k.user_id) then return false; end if;
 select created_at into joined from auth.users where id=uid and email_confirmed_at is not null;
 if joined is null or joined<greatest(k.created_at,c.starts_at) or joined<now()-interval '7 days' then return false; end if;
 if exists(select 1 from sathivo_referrals.entries where referred=uid) then return false; end if;
 select count(*) into n from sathivo_referrals.entries where referrer=k.user_id;
 if n>=3 or sathivo_referrals.committed()+25+(case when (select count(*) from sathivo_referrals.entries where referrer=k.user_id and status in ('pending','approved'))=2 then 25 else 0 end)>c.budget then return false; end if;
 insert into sathivo_referrals.entries(referrer,referred) values(k.user_id,uid);
 insert into sathivo_referrals.activity values(uid,(now() at time zone 'Asia/Kolkata')::date) on conflict do nothing;
 return true;
 end $function$;

CREATE OR REPLACE FUNCTION public.sathivo_referral_request_payout(p_name text, p_upi text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
 declare uid uuid:=auth.uid(); c sathivo_referrals.campaign%rowtype; n int; result uuid;
 begin
 if uid is null then raise exception 'Sign in required'; end if;
 select * into c from sathivo_referrals.campaign where id=1 for update;
 n:=sathivo_referrals.available(uid);
 if not c.launch_ready then raise exception 'Campaign not ready'; end if;
 if n<25 or n>100 then raise exception 'Minimum withdrawal not reached'; end if;
 if length(trim(p_name)) not between 2 and 100 or length(trim(p_upi))>120 or trim(p_upi)!~'^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+$' then raise exception 'Enter a valid account name and UPI ID'; end if;
 insert into sathivo_referrals.payouts(user_id,amount,account_name,upi_id) values(uid,n,trim(p_name),lower(trim(p_upi))) returning id into result;
 return result;
 end $function$;
-- Read-only evidence summary for manual founder review. Does not change eligibility, approval, payment or campaign state.
CREATE OR REPLACE FUNCTION public.sathivo_referral_admin_summary()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
 declare c sathivo_referrals.campaign%rowtype;
 begin perform sathivo_referrals.owner_check(); select * into c from sathivo_referrals.campaign where id=1;
 return jsonb_build_object('enabled',c.enabled,'launch_ready',c.launch_ready,'budget',c.budget,'committed',sathivo_referrals.committed(),'paid',coalesce((select sum(amount) from sathivo_referrals.payouts where status='paid'),0),
 'preview_accounts',coalesce((select jsonb_agg(jsonb_build_object('safety_id',m.safety_id,'display_name',m.display_name,'approved',p.approved,'simulated_paid',p.simulated_paid,'expires_at',p.expires_at,'active',p.expires_at>now(),'earned',p.approved*25+case when p.approved=3 then 25 else 0 end)) from sathivo_referrals.preview_accounts p join public.member_profiles m on m.user_id=p.user_id where m.safety_id='STV-E5883C60'),'[]'::jsonb),
 'entries',coalesce((select jsonb_agg(to_jsonb(t)) from (select e.*,a.display_name as referrer_name,b.display_name as referred_name,a.safety_id as referrer_safety_id,b.safety_id as referred_safety_id,b.gender as declared_gender,b.adult_confirmed as declared_adult,sathivo_referrals.eligible(e.referred) as eligible,(select count(*) from sathivo_referrals.activity d where d.user_id=e.referred and d.day>=(e.created_at at time zone 'Asia/Kolkata')::date) as active_days,(select max(d.day) from sathivo_referrals.activity d where d.user_id=e.referred and d.day>=(e.created_at at time zone 'Asia/Kolkata')::date) as last_recorded_day,(select count(*) from public.booking_requests q where q.customer_id=e.referred and q.created_at>=e.created_at) as requests_sent,(select count(*) from public.booking_requests q where (q.customer_id=e.referred or q.companion_id=e.referred) and q.created_at>=e.created_at and q.status='accepted') as requests_accepted,(select count(*) from public.booking_requests q where (q.customer_id=e.referred or q.companion_id=e.referred) and q.created_at>=e.created_at and q.status='completed') as requests_completed,(select count(*) from public.booking_requests q where (q.customer_id=e.referred or q.companion_id=e.referred) and q.created_at>=e.created_at and q.status='cancelled') as requests_cancelled,(select count(distinct case when q.customer_id=e.referred then q.companion_id else q.customer_id end) from public.booking_requests q where (q.customer_id=e.referred or q.companion_id=e.referred) and q.created_at>=e.created_at) as distinct_booking_members,(select count(*) from public.booking_requests q where q.companion_id=e.referred and q.created_at>=e.created_at) as requests_received,(select count(*) from public.booking_requests q where q.companion_id=e.referred and q.created_at>=e.created_at and q.status='pending') as requests_pending from sathivo_referrals.entries e left join public.member_profiles a on a.user_id=e.referrer left join public.member_profiles b on b.user_id=e.referred order by e.created_at desc limit 200)t),'[]'::jsonb),
 'payouts',coalesce((select jsonb_agg(to_jsonb(t)) from (select p.*,m.display_name from sathivo_referrals.payouts p left join public.member_profiles m on m.user_id=p.user_id order by p.created_at desc limit 200)t),'[]'::jsonb));
 end $function$;

