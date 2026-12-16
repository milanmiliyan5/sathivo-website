begin;
do $$ declare inv uuid; member uuid; j jsonb; begin
 select user_id into inv from public.member_profiles where safety_id='STV-E5883C60'; select user_id into member from public.member_profiles where safety_id='STV-C77468DA';
 perform set_config('request.jwt.claim.sub',inv::text,true); j:=public.sathivo_test_inviter_details();
 if j->>'visible' is distinct from 'true' or (j->>'pending_reward')::int<>25 or j->'entries'->0->>'display_name' is not null then raise exception 'Private default or pending amount incorrect'; end if;
 if public.sathivo_test_invite_sharing(true)->>'visible' is distinct from 'false' then raise exception 'Inviter can change member consent'; end if;
 perform set_config('request.jwt.claim.sub',member::text,true);
 if public.sathivo_test_inviter_details()->>'visible' is distinct from 'false' then raise exception 'Invitee can see inviter records'; end if;
 if public.sathivo_test_invite_sharing(true)->>'shared' is distinct from 'true' then raise exception 'Opt-in failed'; end if;
 perform set_config('request.jwt.claim.sub',inv::text,true); j:=public.sathivo_test_inviter_details();
 if j->'entries'->0->>'safety_id' is distinct from 'STV-C77468DA' or j->'entries'->0->>'active_days' is null then raise exception 'Shared detail not returned'; end if;
 perform set_config('request.jwt.claim.sub',member::text,true); perform public.sathivo_test_invite_sharing(false);
 perform set_config('request.jwt.claim.sub',inv::text,true); if public.sathivo_test_inviter_details()->'entries'->0->>'safety_id' is not null then raise exception 'Revocation failed'; end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000000',true);
 if public.sathivo_test_inviter_details()->>'visible' is distinct from 'false' then raise exception 'Other account allowed'; end if;
 if public.sathivo_referral_open() then raise exception 'Public campaign changed'; end if;
end $$;
rollback;
