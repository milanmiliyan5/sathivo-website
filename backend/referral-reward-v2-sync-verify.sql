-- Run after staging in a transaction; all fixtures rolled back.
begin;
do $$ declare u uuid:=gen_random_uuid(); o uuid; j jsonb; i int; expected int; begin
 if public.sathivo_referral_open() then raise exception 'Campaign opened'; end if;
 for i in 1..3 loop
 insert into sathivo_referrals.entries(referrer,referred,status) values(u,gen_random_uuid(),'approved');
 expected := case when i=3 then 100 else i*25 end;
 if sathivo_referrals.earned(u)<>expected or sathivo_referrals.committed()<>expected then raise exception 'Reward math mismatch'; end if;
 end loop;
 select user_id into o from public.platform_admins where role='owner' limit 1;
 perform set_config('request.jwt.claim.sub',o::text,true);
 j:=public.sathivo_referral_admin_summary();
 if j->>'enabled' is distinct from 'false' or j->>'launch_ready' is distinct from 'false' or j->>'committed' is distinct from '100' or j->'preview_accounts'->0->>'safety_id' is distinct from 'STV-E5883C60' then raise exception 'Owner summary mismatch'; end if;
 select user_id into u from sathivo_referrals.preview_accounts limit 1;
 perform set_config('request.jwt.claim.sub',u::text,true);
 j:=public.sathivo_referral_status();
 if j->>'test_mode' is distinct from 'true' or j->>'minimum' is distinct from '25' then raise exception 'Preview mismatch'; end if;
 begin perform public.sathivo_referral_admin_summary(); raise exception 'Non-owner allowed'; exception when others then if sqlerrm<>'Owner access required' then raise; end if; end;
 begin perform public.sathivo_referral_request_payout('Test account','test@upi'); raise exception 'Payout allowed'; exception when others then if sqlerrm<>'Campaign not ready' then raise; end if; end;
end $$;
rollback;
