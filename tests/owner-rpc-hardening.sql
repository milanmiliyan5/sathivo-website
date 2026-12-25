-- Run against a migrated database in an isolated transaction. Tests are non-destructive and roll back.
\set ON_ERROR_STOP on
BEGIN;
do $test$ begin
 if (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('booking_video_admin_history','sathivo_referral_admin_config','sathivo_referral_admin_payout','sathivo_referral_admin_review','sathivo_referral_admin_summary','sathivo_test_invite_review') and not p.prosecdef and not has_function_privilege('anon',p.oid,'EXECUTE') and has_function_privilege('authenticated',p.oid,'EXECUTE')) <> 6 then raise exception 'Wrapper permission check failed'; end if;
end $test$;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
do $test$ begin
 begin perform public.booking_video_admin_history(); raise exception 'Unauthorized video history was allowed'; exception when sqlstate 'P0001' then if sqlerrm <> 'Not authorized' then raise; end if; end;
 begin perform public.sathivo_referral_admin_summary(); raise exception 'Unauthorized referral summary was allowed'; exception when sqlstate 'P0001' then if sqlerrm <> 'Owner access required' then raise; end if; end;
 begin perform public.sathivo_referral_admin_config(false,0); raise exception 'Unauthorized config was allowed'; exception when sqlstate 'P0001' then if sqlerrm <> 'Owner access required' then raise; end if; end;
 begin perform public.sathivo_referral_admin_payout(null,'invalid'); raise exception 'Unauthorized payout was allowed'; exception when sqlstate 'P0001' then if sqlerrm <> 'Owner access required' then raise; end if; end;
 begin perform public.sathivo_referral_admin_review(null,false); raise exception 'Unauthorized referral review was allowed'; exception when sqlstate 'P0001' then if sqlerrm <> 'Owner access required' then raise; end if; end;
 begin perform public.sathivo_test_invite_review(null,false); raise exception 'Unauthorized test review was allowed'; exception when sqlstate 'P0001' then if sqlerrm <> 'Owner access required' then raise; end if; end;
end $test$;
reset role;
select set_config('request.jwt.claim.sub',(select user_id::text from public.platform_admins where role='owner' limit 1),true) is not null as owner_claim_set;
set local role authenticated;
do $test$ begin
 if jsonb_typeof(public.sathivo_referral_admin_summary()) <> 'object' then raise exception 'Owner summary failed'; end if;
 if public.booking_video_admin_history() is null then raise exception 'Owner video history failed'; end if;
end $test$;
reset role;
ROLLBACK;
