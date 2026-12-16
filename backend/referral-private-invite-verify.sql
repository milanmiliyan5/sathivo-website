begin;
do $$ declare p uuid; k text; tok text; r text; o uuid; j jsonb; begin
 select a.user_id,a.code into p,k from sathivo_referrals.preview_accounts a join public.member_profiles m on m.user_id=a.user_id where m.safety_id='STV-E5883C60';
 tok:=public.sathivo_test_invite_begin(k); if tok is null then raise exception 'Pilot token missing'; end if;
 if public.sathivo_test_invite_begin(repeat('0',32)) is not null then raise exception 'Invalid code accepted'; end if;
 perform set_config('request.jwt.claim.sub',p::text,true);
 r:=public.sathivo_test_invite_claim(tok); if r is distinct from 'invalid' then raise exception 'Self claim response: %',r; end if;
 if public.sathivo_test_invite_claim(left(tok,length(tok)-1)||case when right(tok,1)='0' then '1' else '0' end) is distinct from 'invalid' then raise exception 'Tampered token accepted'; end if;
 j:=public.sathivo_test_invite_summary(); if j->>'visible' is distinct from 'true' or j->>'count' is distinct from '0' then raise exception 'Pilot summary mismatch'; end if;
 select user_id into o from public.platform_admins where role='owner' limit 1;
 perform set_config('request.jwt.claim.sub',o::text,true);
 j:=public.sathivo_test_invite_summary(); if jsonb_array_length(j->'entries') is distinct from 0 then raise exception 'Unexpected records'; end if;
 perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000000',true);
 if public.sathivo_test_invite_summary()->>'visible' is distinct from 'false' or public.sathivo_test_invite_tick(true) then raise exception 'Unauthorized access'; end if;
 begin perform public.sathivo_test_invite_review(p,true,''); raise exception 'Non-owner allowed'; exception when others then if sqlerrm<>'Owner access required' then raise; end if; end;
 if public.sathivo_referral_open() then raise exception 'Public campaign active'; end if;
end $$;
rollback;
