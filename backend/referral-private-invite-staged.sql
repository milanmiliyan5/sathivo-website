-- Isolated private test, no real campaign or payout writes.
create table sathivo_referrals.test_invite_secret(id int primary key check(id=1), secret bytea not null);
insert into sathivo_referrals.test_invite_secret values(1,extensions.gen_random_bytes(32));
create table sathivo_referrals.test_invite_entries(user_id uuid primary key references auth.users(id) on delete cascade,referrer uuid not null references auth.users(id) on delete cascade,nonce text unique not null,joined_at timestamptz not null,claimed_at timestamptz not null default now(),status text not null default 'pending' check(status in ('pending','approved','rejected')),reviewed_at timestamptz,reviewed_by uuid,reason text,check(user_id<>referrer));
create table sathivo_referrals.test_invite_days(user_id uuid references sathivo_referrals.test_invite_entries(user_id) on delete cascade,day date not null,first_seen timestamptz not null,last_seen timestamptz not null,seconds int not null default 0 check(seconds between 0 and 86400),primary key(user_id,day));
alter table sathivo_referrals.test_invite_secret enable row level security;
alter table sathivo_referrals.test_invite_entries enable row level security;
alter table sathivo_referrals.test_invite_days enable row level security;
revoke all on sathivo_referrals.test_invite_secret,sathivo_referrals.test_invite_entries,sathivo_referrals.test_invite_days from public,anon,authenticated;
create function public.sathivo_test_invite_begin(p_code text) returns text language plpgsql security definer set search_path='' as $$
declare p sathivo_referrals.preview_accounts%rowtype; payload text; secret_key bytea;
begin
 if p_code is null or p_code !~ '^[A-F0-9]{32}$' then return null; end if;
 select a.* into p from sathivo_referrals.preview_accounts a join public.member_profiles m on m.user_id=a.user_id where a.code=p_code and a.expires_at>clock_timestamp() and m.safety_id='STV-E5883C60' and m.gender='female' and m.adult_confirmed is true;
 if not found or (select count(*) from sathivo_referrals.test_invite_entries where referrer=p.user_id)>=3 then return null; end if;
 select secret into secret_key from sathivo_referrals.test_invite_secret where id=1;
 payload:=p.code||':'||floor(extract(epoch from clock_timestamp())*1000)::bigint||':'||replace(gen_random_uuid()::text,'-','');
 return payload||':'||encode(extensions.hmac(convert_to(payload,'UTF8'),secret_key,'sha256'),'hex');
end $$;
create function public.sathivo_test_invite_claim(p_token text) returns text language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); p sathivo_referrals.preview_accounts%rowtype; joined timestamptz; issued timestamptz; secret_key bytea; payload text; n text;
begin
 if uid is null then raise exception 'Sign in required'; end if;
 if exists(select 1 from sathivo_referrals.test_invite_entries where user_id=uid) then return 'recorded'; end if;
 if p_token is null or p_token !~ '^[A-F0-9]{32}:[0-9]{13}:[a-f0-9]{32}:[a-f0-9]{64}$' then return 'invalid'; end if;
 payload:=split_part(p_token,':',1)||':'||split_part(p_token,':',2)||':'||split_part(p_token,':',3);
 select secret into secret_key from sathivo_referrals.test_invite_secret where id=1;
 if encode(extensions.hmac(convert_to(payload,'UTF8'),secret_key,'sha256'),'hex') is distinct from split_part(p_token,':',4) then return 'invalid'; end if;
 issued:=to_timestamp(split_part(p_token,':',2)::double precision/1000); n:=split_part(p_token,':',3);
 if issued>clock_timestamp() or issued<clock_timestamp()-interval '7 days' then return 'expired'; end if;
 select a.* into p from sathivo_referrals.preview_accounts a join public.member_profiles m on m.user_id=a.user_id where a.code=split_part(p_token,':',1) and issued<a.expires_at and m.safety_id='STV-E5883C60' and m.gender='female' and m.adult_confirmed is true for update of a;
 if not found or p.user_id=uid then return 'invalid'; end if;
 select created_at into joined from auth.users where id=uid and email_confirmed_at is not null;
 if joined is null then return 'waiting'; end if;
 if joined<issued or joined>=p.expires_at or joined>issued+interval '7 days' then return 'existing_or_expired'; end if;
 if not exists(select 1 from public.member_profiles where user_id=uid and gender='female' and adult_confirmed is true) then return 'waiting'; end if;
 if exists(select 1 from sathivo_referrals.test_invite_entries where nonce=n) or (select count(*) from sathivo_referrals.test_invite_entries where referrer=p.user_id)>=3 then return 'full'; end if;
 insert into sathivo_referrals.test_invite_entries(user_id,referrer,nonce,joined_at) values(uid,p.user_id,n,joined) on conflict do nothing;
 if exists(select 1 from sathivo_referrals.test_invite_entries where user_id=uid) then return 'recorded'; end if;
 return 'full';
end $$;
create function public.sathivo_test_invite_tick(p_engaged boolean) returns boolean language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); t timestamptz:=clock_timestamp(); d date:=(t at time zone 'Asia/Kolkata')::date; j date;
begin
 if uid is null then raise exception 'Sign in required'; end if;
 select (joined_at at time zone 'Asia/Kolkata')::date into j from sathivo_referrals.test_invite_entries where user_id=uid and status='pending';
 if j is null or d<j or d>=j+7 then return false; end if;
 insert into sathivo_referrals.test_invite_days(user_id,day,first_seen,last_seen) values(uid,d,t,t)
 on conflict(user_id,day) do update set seconds=least(86400,sathivo_referrals.test_invite_days.seconds+case when p_engaged is true and t-sathivo_referrals.test_invite_days.last_seen between interval '25 seconds' and interval '70 seconds' then floor(extract(epoch from t-sathivo_referrals.test_invite_days.last_seen))::int else 0 end),last_seen=t
 where t-sathivo_referrals.test_invite_days.last_seen>=interval '25 seconds';
 return true;
end $$;
create function public.sathivo_test_invite_summary() returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); p sathivo_referrals.preview_accounts%rowtype;
begin
 if uid is null then raise exception 'Sign in required'; end if;
 if not exists(select 1 from public.platform_admins where user_id=uid and role='owner') then
 select a.* into p from sathivo_referrals.preview_accounts a join public.member_profiles m on m.user_id=a.user_id where a.user_id=uid and m.safety_id='STV-E5883C60' and m.gender='female' and m.adult_confirmed is true;
 if not found then return jsonb_build_object('visible',false); end if;
 return jsonb_build_object('visible',true,'can_invite',p.expires_at>now() and (select count(*) from sathivo_referrals.test_invite_entries where referrer=uid)<3,'count',(select count(*) from sathivo_referrals.test_invite_entries where referrer=uid),'approved',(select count(*) from sathivo_referrals.test_invite_entries where referrer=uid and status='approved'),'pending',(select count(*) from sathivo_referrals.test_invite_entries where referrer=uid and status='pending'));
 end if;
 perform sathivo_referrals.owner_check();
 return jsonb_build_object('visible',true,'entries',coalesce((select jsonb_agg(to_jsonb(x) order by x.joined_at desc) from (select e.user_id as id,e.status,e.joined_at,e.claimed_at,e.reason,a.display_name as referrer_name,a.safety_id as referrer_id,b.display_name as member_name,b.safety_id as member_id,b.gender,b.adult_confirmed,(select count(*) from sathivo_referrals.test_invite_days d where d.user_id=e.user_id) as active_days,(select max(last_seen) from sathivo_referrals.test_invite_days d where d.user_id=e.user_id) as last_seen,(select coalesce(jsonb_agg(jsonb_build_object('day',d.day,'seconds',d.seconds,'first',d.first_seen,'last',d.last_seen) order by d.day),'[]'::jsonb) from sathivo_referrals.test_invite_days d where d.user_id=e.user_id) as days,(select count(*) from public.booking_requests q where q.customer_id=e.user_id and q.created_at>=e.joined_at) as sent,(select count(*) from public.booking_requests q where q.companion_id=e.user_id and q.created_at>=e.joined_at) as received,(select count(*) from public.booking_requests q where (q.customer_id=e.user_id or q.companion_id=e.user_id) and q.created_at>=e.joined_at and q.status='completed') as completed,(select count(*) from public.booking_requests q where (q.customer_id=e.user_id or q.companion_id=e.user_id) and q.created_at>=e.joined_at and q.status='accepted') as accepted,(select count(*) from public.booking_requests q where (q.customer_id=e.user_id or q.companion_id=e.user_id) and q.created_at>=e.joined_at and q.status='cancelled') as cancelled from sathivo_referrals.test_invite_entries e left join public.member_profiles a on a.user_id=e.referrer left join public.member_profiles b on b.user_id=e.user_id)x),'[]'::jsonb));
end $$;
create function public.sathivo_test_invite_review(p_id uuid,p_approve boolean,p_reason text default '') returns boolean language plpgsql security definer set search_path='' as $$
declare e sathivo_referrals.test_invite_entries%rowtype;
begin
 perform sathivo_referrals.owner_check();
 select * into e from sathivo_referrals.test_invite_entries where user_id=p_id for update;
 if not found or e.status<>'pending' then raise exception 'Test referral missing or reviewed'; end if;
 if p_approve then
 if e.joined_at>now()-interval '7 days' or (select count(*) from sathivo_referrals.test_invite_days where user_id=p_id)<7 or not exists(select 1 from public.member_profiles where user_id=p_id and gender='female' and adult_confirmed is true) then raise exception 'Seven recorded days and eligible profile required'; end if;
 elsif length(trim(coalesce(p_reason,'')))<3 then raise exception 'Reason required'; end if;
 update sathivo_referrals.test_invite_entries set status=case when p_approve then 'approved' else 'rejected' end,reason=nullif(left(trim(p_reason),250),''),reviewed_at=now(),reviewed_by=auth.uid() where user_id=p_id;
 return true;
end $$;
revoke all on function public.sathivo_test_invite_begin(text),public.sathivo_test_invite_claim(text),public.sathivo_test_invite_tick(boolean),public.sathivo_test_invite_summary(),public.sathivo_test_invite_review(uuid,boolean,text) from public,anon,authenticated;
grant execute on function public.sathivo_test_invite_begin(text) to anon,authenticated;
grant execute on function public.sathivo_test_invite_claim(text),public.sathivo_test_invite_tick(boolean),public.sathivo_test_invite_summary(),public.sathivo_test_invite_review(uuid,boolean,text) to authenticated;
