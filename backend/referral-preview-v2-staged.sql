-- Private simulation only. Real referral campaign remains disabled.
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
 return jsonb_build_object('visible',true,'active',coalesce(active,false),'can_invite',coalesce(active,false) and sathivo_referrals.eligible(uid) and sathivo_referrals.committed()<c.budget and (select count(*) from sathivo_referrals.entries where referrer=uid and status in ('pending','approved'))<3,
 'code',k,'approved',n,'earned',sathivo_referrals.earned(uid),'available',sathivo_referrals.available(uid),'minimum',case when c.ends_at is not null and now()>=c.ends_at then 1 else 70 end,
 'referrals',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'status',e.status,'date',e.created_at,'reason',e.reason) order by e.created_at) from sathivo_referrals.entries e where e.referrer=uid),'[]'::jsonb),
 'payouts',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'amount',p.amount,'status',p.status,'date',p.created_at,'utr',p.utr) order by p.created_at desc) from sathivo_referrals.payouts p where p.user_id=uid),'[]'::jsonb));
 end $function$;
CREATE OR REPLACE FUNCTION public.sathivo_referral_preview_action(p_action text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
 declare uid uuid:=auth.uid(); p sathivo_referrals.preview_accounts%rowtype; amount int;
 begin
 if uid is null then raise exception 'Sign in required'; end if;
 select * into p from sathivo_referrals.preview_accounts where user_id=uid and expires_at>now() and exists(select 1 from public.member_profiles m where m.user_id=uid and m.safety_id='STV-E5883C60' and m.gender='female' and m.adult_confirmed is true) for update;
 if not found then raise exception 'Private test access required'; end if;
 if p_action='advance' then
 update sathivo_referrals.preview_accounts set approved=least(approved+1,3) where user_id=uid;
 elsif p_action='reset' then
 update sathivo_referrals.preview_accounts set approved=0,simulated_paid=0 where user_id=uid;
 elsif p_action='payout' then
 amount:=p.approved*25+(case when p.approved=3 then 25 else 0 end)-p.simulated_paid;
 if amount<25 then raise exception 'Minimum test withdrawal not reached'; end if;
 update sathivo_referrals.preview_accounts set simulated_paid=simulated_paid+amount where user_id=uid;
 else raise exception 'Unknown test action'; end if;
 return true;
 end $function$;
-- Activate separately after the website serves V2. No real referral or payout records.
