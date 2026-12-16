-- Self-only eligibility, separate from financial activation.
create or replace function public.sathivo_referral_access() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid(); eligible boolean; preview boolean;
begin
 if uid is null then return jsonb_build_object('eligible',false,'preview',false); end if;
 eligible:=sathivo_referrals.eligible(uid);
 preview:=eligible and exists(select 1 from sathivo_referrals.preview_accounts p join public.member_profiles m on m.user_id=p.user_id where p.user_id=uid and p.expires_at>now() and m.safety_id='STV-E5883C60');
 return jsonb_build_object('eligible',eligible,'preview',preview);
end $$;
revoke all on function public.sathivo_referral_access() from public,anon,authenticated;
grant execute on function public.sathivo_referral_access() to authenticated;
