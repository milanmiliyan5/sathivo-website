-- Private preview only. Existing pending records preserved; approval requires both published eligible companion profiles.
create or replace function public.sathivo_test_invite_claim(p_token text) returns text language plpgsql security definer set search_path='' as $$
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
 if not exists(select 1 from public.member_profiles where user_id=uid and gender='female' and adult_confirmed is true and profile_kind in ('companion','both')) then return 'waiting'; end if;
 if exists(select 1 from sathivo_referrals.test_invite_entries where nonce=n) or (select count(*) from sathivo_referrals.test_invite_entries where referrer=p.user_id)>=3 then return 'full'; end if;
 insert into sathivo_referrals.test_invite_entries(user_id,referrer,nonce,joined_at) values(uid,p.user_id,n,joined) on conflict do nothing;
 if exists(select 1 from sathivo_referrals.test_invite_entries where user_id=uid) then return 'recorded'; end if;
 return 'full';
end $$;
create or replace function public.sathivo_test_invite_review(p_id uuid,p_approve boolean,p_reason text default '') returns boolean language plpgsql security definer set search_path='' as $$
declare e sathivo_referrals.test_invite_entries%rowtype;
begin
 perform sathivo_referrals.owner_check();
 select * into e from sathivo_referrals.test_invite_entries where user_id=p_id for update;
 if not found or e.status<>'pending' then raise exception 'Test referral missing or reviewed'; end if;
 if p_approve then
 if e.joined_at>now()-interval '7 days' or (select count(*) from sathivo_referrals.test_invite_days where user_id=p_id)<7 or not sathivo_referrals.eligible(p_id) or not sathivo_referrals.eligible(e.referrer) then raise exception 'Seven recorded days and eligible published female companion profiles required'; end if;
 elsif length(trim(coalesce(p_reason,'')))<3 then raise exception 'Reason required'; end if;
 update sathivo_referrals.test_invite_entries set status=case when p_approve then 'approved' else 'rejected' end,reason=nullif(left(trim(p_reason),250),''),reviewed_at=now(),reviewed_by=auth.uid() where user_id=p_id;
 return true;
end $$;
