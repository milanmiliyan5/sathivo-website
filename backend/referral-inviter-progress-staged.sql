-- Inviter sees only their own test records. Identity/activity sharing is opt-in.
alter table sathivo_referrals.test_invite_entries add column share_with_inviter boolean not null default false;
create function public.sathivo_test_invite_sharing(p_share boolean default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); shared boolean;
begin
 if uid is null then raise exception 'Sign in required'; end if;
 if p_share is not null then update sathivo_referrals.test_invite_entries set share_with_inviter=p_share where user_id=uid; end if;
 select share_with_inviter into shared from sathivo_referrals.test_invite_entries where user_id=uid;
 if not found then return jsonb_build_object('visible',false); end if;
 return jsonb_build_object('visible',true,'shared',shared);
end $$;
create function public.sathivo_test_inviter_details() returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); a int; p int;
begin
 if uid is null then raise exception 'Sign in required'; end if;
 if not exists(select 1 from sathivo_referrals.preview_accounts z join public.member_profiles m on m.user_id=z.user_id where z.user_id=uid and z.expires_at>now() and m.safety_id='STV-E5883C60' and m.gender='female' and m.adult_confirmed is true) then return jsonb_build_object('visible',false); end if;
 select count(*) filter(where status='approved'),count(*) filter(where status='pending') into a,p from sathivo_referrals.test_invite_entries where referrer=uid;
 return jsonb_build_object('visible',true,'approved',a,'pending',p,'pending_reward',p*25,'approved_reward',a*25+case when a=3 then 25 else 0 end,'entries',coalesce((select jsonb_agg(jsonb_build_object('status',e.status,'shared',e.share_with_inviter,'display_name',case when e.share_with_inviter then m.display_name end,'safety_id',case when e.share_with_inviter then m.safety_id end,'active_days',case when e.share_with_inviter then (select count(*) from sathivo_referrals.test_invite_days d where d.user_id=e.user_id) end) order by e.joined_at,e.user_id) from sathivo_referrals.test_invite_entries e left join public.member_profiles m on m.user_id=e.user_id where e.referrer=uid),'[]'::jsonb));
end $$;
revoke all on function public.sathivo_test_invite_sharing(boolean),public.sathivo_test_inviter_details() from public,anon,authenticated;
grant execute on function public.sathivo_test_invite_sharing(boolean),public.sathivo_test_inviter_details() to authenticated;
