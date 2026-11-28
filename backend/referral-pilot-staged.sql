-- Disabled referral pilot. No payments are initiated by this schema.
-- Launch readiness is deliberately database-controlled, not a client toggle.
begin;
create schema if not exists sathivo_referrals;
revoke all on schema sathivo_referrals from public, anon, authenticated;
create table sathivo_referrals.campaign (
 id int primary key check(id=1), enabled boolean not null default false,
 launch_ready boolean not null default false, budget int not null default 1500 check(budget>=0),
 starts_at timestamptz, ends_at timestamptz,
 check(not enabled or (launch_ready and starts_at is not null and ends_at>starts_at))
);
insert into sathivo_referrals.campaign(id) values(1);
create table sathivo_referrals.codes (
 user_id uuid primary key, code text unique not null default upper(replace(gen_random_uuid()::text,'-','')),
 created_at timestamptz not null default now()
);
-- Immutable signup attribution.
create table sathivo_referrals.signup_intents (
 user_id uuid primary key, code text not null references sathivo_referrals.codes(code),
 captured_at timestamptz not null default now()
);
create table sathivo_referrals.entries (
 id uuid primary key default gen_random_uuid(), referrer uuid not null,
 referred uuid unique not null, created_at timestamptz not null default now(),
 status text not null default 'pending' check(status in ('pending','approved','rejected')),
 reason text, reviewed_at timestamptz, reviewed_by uuid,
 check(referrer<>referred)
);
create index on sathivo_referrals.entries(referrer,status);
create table sathivo_referrals.activity (
 user_id uuid not null, day date not null, primary key(user_id,day)
);
create table sathivo_referrals.payouts (
 id uuid primary key default gen_random_uuid(), user_id uuid not null,
 amount int not null check(amount>0 and amount<=150),
 account_name text not null, upi_id text not null, status text not null default 'pending' check(status in ('pending','processing','paid','rejected')),
 utr text unique, created_at timestamptz not null default now(), paid_at timestamptz,
 reviewer uuid, reason text, check(status<>'paid' or (utr is not null and paid_at is not null))
);
create index on sathivo_referrals.payouts(user_id,status);
create unique index referral_single_open_payout on sathivo_referrals.payouts(user_id) where status in ('pending','processing');
alter table sathivo_referrals.campaign enable row level security;
alter table sathivo_referrals.codes enable row level security;
alter table sathivo_referrals.signup_intents enable row level security;
alter table sathivo_referrals.entries enable row level security;
alter table sathivo_referrals.activity enable row level security;
alter table sathivo_referrals.payouts enable row level security;
revoke all on all tables in schema sathivo_referrals from public,anon,authenticated;
create function sathivo_referrals.eligible(p_uid uuid) returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from public.member_profiles m join auth.users u on u.id=m.user_id join public.companion_listings l on l.user_id=m.user_id
 where m.user_id=p_uid and u.email_confirmed_at is not null and m.gender='female' and m.profile_kind in ('companion','both')
 and m.adult_confirmed and m.boundaries_accepted and length(trim(m.bio))>=20
 and m.avatar_path is not null and m.location_id is not null and length(trim(m.city_name))>=2
 and cardinality(m.categories)>0 and m.hourly_rate between 1 and 100000 and l.published and l.moderation_status='active')
$$;
create function sathivo_referrals.committed() returns int language sql stable set search_path='' as $$
 select coalesce(sum(n*35+case when n=3 then 45 else 0 end),0)::int
 from (select count(*)::int n from sathivo_referrals.entries where status in ('pending','approved') group by referrer) t
$$;
create function sathivo_referrals.earned(p_uid uuid) returns int language sql stable set search_path='' as $$
 select (count(*)*35+case when count(*)=3 then 45 else 0 end)::int from sathivo_referrals.entries where referrer=p_uid and status='approved'
$$;
create function sathivo_referrals.available(p_uid uuid) returns int language sql stable set search_path='' as $$
 select sathivo_referrals.earned(p_uid)-coalesce((select sum(amount)::int from sathivo_referrals.payouts where user_id=p_uid and status in ('pending','processing','paid')),0)
$$;
create function sathivo_referrals.owner_check() returns void language plpgsql stable set search_path='' as $$
 begin if auth.uid() is null or not exists(select 1 from public.platform_admins where user_id=auth.uid() and role='owner') then raise exception 'Owner access required'; end if; end
$$;
-- Ordinary signups and disabled campaigns are unaffected.
create function sathivo_referrals.capture_signup() returns trigger language plpgsql security definer set search_path='' as $$
 declare c sathivo_referrals.campaign%rowtype; k text;
 begin
 select * into c from sathivo_referrals.campaign where id=1;
 if not c.enabled or not c.launch_ready or now()<c.starts_at or now()>=c.ends_at then return new; end if;
 if new.raw_user_meta_data->>'gender' is distinct from 'female' then return new; end if;
 k:=upper(trim(new.raw_user_meta_data->>'referral_code'));
 if k~'^[A-F0-9]{32}$' and exists(select 1 from sathivo_referrals.codes where code=k and created_at<=new.created_at) then
  insert into sathivo_referrals.signup_intents(user_id,code) values(new.id,k) on conflict(user_id) do nothing;
 end if;
 return new;
 exception when others then
  raise warning 'Sathivo referral signup capture failed: %',sqlstate;
  return new;
 end $$;
create trigger sathivo_capture_referral_signup after insert on auth.users for each row
 when (new.raw_user_meta_data ? 'referral_code') execute function sathivo_referrals.capture_signup();
create function public.sathivo_referral_open() returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select enabled and launch_ready and now()>=starts_at and now()<ends_at and sathivo_referrals.committed()+35<=budget from sathivo_referrals.campaign where id=1),false)
$$;
revoke all on function public.sathivo_referral_open() from public,anon,authenticated;
grant execute on function public.sathivo_referral_open() to anon,authenticated;
-- Authenticated functions authorize their caller.
create function public.sathivo_referral_status() returns jsonb language plpgsql security definer set search_path='' as $$
 declare uid uuid:=auth.uid(); c sathivo_referrals.campaign%rowtype; k text; n int; active boolean; access_ok boolean;
 begin
 if uid is null then raise exception 'Sign in required'; end if;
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
 end $$;
create function public.sathivo_referral_claim(p_code text) returns boolean language plpgsql security definer set search_path='' as $$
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
 select count(*) into n from sathivo_referrals.entries where referrer=k.user_id and status in ('pending','approved');
 if n>=3 or sathivo_referrals.committed()+35+(case when n=2 then 45 else 0 end)>c.budget then return false; end if;
 insert into sathivo_referrals.entries(referrer,referred) values(k.user_id,uid);
 insert into sathivo_referrals.activity values(uid,(now() at time zone 'Asia/Kolkata')::date) on conflict do nothing;
 return true;
 end $$;
create function public.sathivo_referral_activity() returns void language plpgsql security definer set search_path='' as $$
 begin
 if auth.uid() is null then raise exception 'Sign in required'; end if;
 if exists(select 1 from sathivo_referrals.signup_intents where user_id=auth.uid()) and not exists(select 1 from sathivo_referrals.entries where referred=auth.uid()) then perform public.sathivo_referral_claim(null); end if;
 if exists(select 1 from sathivo_referrals.entries where referred=auth.uid() and status='pending') then
 insert into sathivo_referrals.activity values(auth.uid(),(now() at time zone 'Asia/Kolkata')::date) on conflict do nothing;
 end if;
 end $$;
create function public.sathivo_referral_request_payout(p_name text,p_upi text) returns uuid language plpgsql security definer set search_path='' as $$
 declare uid uuid:=auth.uid(); c sathivo_referrals.campaign%rowtype; n int; result uuid;
 begin
 if uid is null then raise exception 'Sign in required'; end if;
 select * into c from sathivo_referrals.campaign where id=1 for update;
 n:=sathivo_referrals.available(uid);
 if n<(case when c.ends_at is not null and now()>=c.ends_at then 1 else 70 end) then raise exception 'Minimum withdrawal not reached'; end if;
 if length(trim(p_name)) not between 2 and 100 or length(trim(p_upi))>120 or trim(p_upi)!~'^[A-Za-z0-9._-]+@[A-Za-z0-9.-]+$' then raise exception 'Enter a valid account name and UPI ID'; end if;
 insert into sathivo_referrals.payouts(user_id,amount,account_name,upi_id) values(uid,n,trim(p_name),lower(trim(p_upi))) returning id into result;
 return result;
 end $$;
create function public.sathivo_referral_admin_summary() returns jsonb language plpgsql security definer set search_path='' as $$
 declare c sathivo_referrals.campaign%rowtype;
 begin perform sathivo_referrals.owner_check(); select * into c from sathivo_referrals.campaign where id=1;
 return jsonb_build_object('enabled',c.enabled,'launch_ready',c.launch_ready,'budget',c.budget,'committed',sathivo_referrals.committed(),'paid',coalesce((select sum(amount) from sathivo_referrals.payouts where status='paid'),0),
 'entries',coalesce((select jsonb_agg(to_jsonb(t)) from (select e.*,a.display_name as referrer_name,b.display_name as referred_name,sathivo_referrals.eligible(e.referred) as eligible,(select count(*) from sathivo_referrals.activity d where d.user_id=e.referred and d.day>=(e.created_at at time zone 'Asia/Kolkata')::date) as active_days,(select count(*) from public.booking_requests q where q.companion_id=e.referred and q.created_at>=e.created_at) as requests_received,(select count(*) from public.booking_requests q where q.companion_id=e.referred and q.created_at>=e.created_at and q.status='pending') as requests_pending from sathivo_referrals.entries e left join public.member_profiles a on a.user_id=e.referrer left join public.member_profiles b on b.user_id=e.referred order by e.created_at desc limit 200)t),'[]'::jsonb),
 'payouts',coalesce((select jsonb_agg(to_jsonb(t)) from (select p.*,m.display_name from sathivo_referrals.payouts p left join public.member_profiles m on m.user_id=p.user_id order by p.created_at desc limit 200)t),'[]'::jsonb));
 end $$;
create function public.sathivo_referral_admin_config(p_enabled boolean,p_budget int) returns void language plpgsql security definer set search_path='' as $$
 declare c sathivo_referrals.campaign%rowtype;
 begin perform sathivo_referrals.owner_check(); select * into c from sathivo_referrals.campaign where id=1 for update;
 if p_budget<sathivo_referrals.committed() or p_budget>1000000 then raise exception 'Invalid budget'; end if;
 if p_enabled and not c.launch_ready then raise exception 'Launch review and testing required'; end if;
 update sathivo_referrals.campaign set budget=p_budget,enabled=p_enabled,starts_at=case when p_enabled then coalesce(starts_at,now()) else starts_at end,ends_at=case when p_enabled then coalesce(ends_at,now()+interval '30 days') else ends_at end where id=1;
 end $$;
create function public.sathivo_referral_admin_review(p_id uuid,p_approve boolean,p_reason text default '') returns void language plpgsql security definer set search_path='' as $$
 declare e sathivo_referrals.entries%rowtype; c sathivo_referrals.campaign%rowtype;
 begin perform sathivo_referrals.owner_check(); select * into c from sathivo_referrals.campaign where id=1 for update;
 select * into e from sathivo_referrals.entries where id=p_id for update;
 if not found or e.status<>'pending' then raise exception 'Referral already reviewed or missing'; end if;
 if p_approve then
 if not c.launch_ready or not sathivo_referrals.eligible(e.referrer) or not sathivo_referrals.eligible(e.referred) or e.created_at>now()-interval '7 days' or (select count(*) from sathivo_referrals.activity where user_id=e.referred and day>=(e.created_at at time zone 'Asia/Kolkata')::date)<3 then raise exception 'Eligibility or activity requirements not met'; end if;
 elsif length(trim(p_reason))<3 then raise exception 'Rejection reason required'; end if;
 update sathivo_referrals.entries set status=case when p_approve then 'approved' else 'rejected' end,reviewed_at=now(),reviewed_by=auth.uid(),reason=nullif(left(trim(p_reason),250),'') where id=p_id;
 end $$;
create function public.sathivo_referral_admin_payout(p_id uuid,p_action text,p_reference text default '') returns void language plpgsql security definer set search_path='' as $$
 declare p sathivo_referrals.payouts%rowtype;
 begin perform sathivo_referrals.owner_check(); perform 1 from sathivo_referrals.campaign where id=1 for update;
 select * into p from sathivo_referrals.payouts where id=p_id for update;
 if not found then raise exception 'Payout missing'; end if;
 if p_action='processing' and p.status='pending' then update sathivo_referrals.payouts set status='processing',reviewer=auth.uid() where id=p_id;
 elsif p_action='paid' and p.status='processing' and length(trim(p_reference)) between 6 and 100 then update sathivo_referrals.payouts set status='paid',utr=upper(trim(p_reference)),paid_at=now(),reviewer=auth.uid() where id=p_id;
 elsif p_action='reject' and p.status='pending' and length(trim(p_reference))>=3 then update sathivo_referrals.payouts set status='rejected',reason=left(trim(p_reference),250),reviewer=auth.uid() where id=p_id;
 else raise exception 'Invalid payout transition. Never retry an uncertain transfer.'; end if;
 end $$;
revoke all on all functions in schema sathivo_referrals from public,anon,authenticated;
revoke all on function public.sathivo_referral_status(),public.sathivo_referral_claim(text),public.sathivo_referral_activity(),public.sathivo_referral_request_payout(text,text),public.sathivo_referral_admin_summary(),public.sathivo_referral_admin_config(boolean,int),public.sathivo_referral_admin_review(uuid,boolean,text),public.sathivo_referral_admin_payout(uuid,text,text) from public,anon,authenticated;
grant execute on function public.sathivo_referral_status(),public.sathivo_referral_claim(text),public.sathivo_referral_activity(),public.sathivo_referral_request_payout(text,text),public.sathivo_referral_admin_summary(),public.sathivo_referral_admin_config(boolean,int),public.sathivo_referral_admin_review(uuid,boolean,text),public.sathivo_referral_admin_payout(uuid,text,text) to authenticated;
commit;
