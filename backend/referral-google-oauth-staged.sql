-- Stage before frontend release. Never enables the campaign or changes rewards.
begin;
create table sathivo_referrals.google_signing_key (
 id boolean primary key default true check(id),
 secret bytea not null
);
alter table sathivo_referrals.google_signing_key enable row level security;
revoke all on sathivo_referrals.google_signing_key from public,anon,authenticated;
insert into sathivo_referrals.google_signing_key(secret) values(extensions.gen_random_bytes(32));
alter table sathivo_referrals.signup_intents add column google_ticket text unique;

-- Public, stateless issuance: no database writes per anonymous request.
create function public.sathivo_referral_google_start(p_code text) returns text
language plpgsql security definer set search_path='' as $$
declare k text:=upper(trim(p_code)); payload text; secret_key bytea;
begin
 if k is null or k !~ '^[A-F0-9]{32}$' or not public.sathivo_referral_open() then return null; end if;
 if not exists(select 1 from sathivo_referrals.codes c where c.code=k and sathivo_referrals.eligible(c.user_id)) then return null; end if;
 select secret into secret_key from sathivo_referrals.google_signing_key where id;
 payload:=k||'.'||floor(extract(epoch from clock_timestamp())*1000000)::bigint::text||'.'||replace(gen_random_uuid()::text,'-','');
 return payload||'.'||encode(extensions.hmac(convert_to(payload,'UTF8'),secret_key,'sha256'),'hex');
end $$;
revoke all on function public.sathivo_referral_google_start(text) from public,anon,authenticated;
grant execute on function public.sathivo_referral_google_start(text) to anon,authenticated;

-- One-time capture, tied to verified newly created Google accounts.
-- Never accepts mutable client metadata as evidence of eligibility.
create function public.sathivo_referral_google_capture(p_ticket text) returns boolean
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); parts text[]; payload text; secret_key bytea; issued timestamptz; inviter uuid; joined timestamptz;
begin
 if uid is null then raise exception 'Sign in required'; end if;
 if p_ticket is null or length(p_ticket)>180 or p_ticket !~ '^[A-F0-9]{32}\.[0-9]{16}\.[a-f0-9]{32}\.[a-f0-9]{64}$' then return false; end if;
 parts:=string_to_array(p_ticket,'.');
 payload:=parts[1]||'.'||parts[2]||'.'||parts[3];
 select secret into secret_key from sathivo_referrals.google_signing_key where id;
 if parts[4] is distinct from encode(extensions.hmac(convert_to(payload,'UTF8'),secret_key,'sha256'),'hex') then return false; end if;
 if exists(select 1 from sathivo_referrals.signup_intents i where i.user_id=uid and i.google_ticket=parts[3]) then return true; end if;
 issued:=to_timestamp(parts[2]::double precision/1000000);
 if issued>clock_timestamp() or issued<clock_timestamp()-interval '10 minutes' or not public.sathivo_referral_open() then return false; end if;
 select u.created_at into joined from auth.users u where u.id=uid and u.email_confirmed_at is not null
 and u.raw_app_meta_data->>'provider'='google' and exists(select 1 from auth.identities i where i.user_id=uid and i.provider='google');
 if joined is null or joined<issued then return false; end if;
 select c.user_id into inviter from sathivo_referrals.codes c where c.code=parts[1] and c.created_at<=issued;
 if inviter is null or inviter=uid or not sathivo_referrals.eligible(inviter) then return false; end if;
 insert into sathivo_referrals.signup_intents(user_id,code,google_ticket) values(uid,parts[1],parts[3]) on conflict do nothing;
 return exists(select 1 from sathivo_referrals.signup_intents i where i.user_id=uid and i.google_ticket=parts[3]);
end $$;
revoke all on function public.sathivo_referral_google_capture(text) from public,anon,authenticated;
grant execute on function public.sathivo_referral_google_capture(text) to authenticated;

-- Preserve manual attribution; Google intent is counted only after a qualifying profile.
create or replace function public.sathivo_referral_claim(p_code text) returns boolean
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); c sathivo_referrals.campaign%rowtype; k sathivo_referrals.codes%rowtype; n int; joined timestamptz;
begin
 if uid is null then raise exception 'Sign in required'; end if;
 select * into c from sathivo_referrals.campaign where id=1 for update;
 if not c.enabled or not c.launch_ready or now()<c.starts_at or now()>=c.ends_at then return false; end if;
 if exists(select 1 from sathivo_referrals.signup_intents i where i.user_id=uid and i.google_ticket is not null)
 and not sathivo_referrals.eligible(uid) then return false; end if;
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
end $$;
revoke all on function public.sathivo_referral_claim(text) from public,anon,authenticated;
grant execute on function public.sathivo_referral_claim(text) to authenticated;
commit;
