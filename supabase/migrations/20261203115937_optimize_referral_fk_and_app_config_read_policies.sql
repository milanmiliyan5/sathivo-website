-- Live migration 20261203115937: preserve existing access while optimizing reads.
set local lock_timeout = '2s';
set local statement_timeout = '15s';
create index if not exists signup_intents_code_idx on sathivo_referrals.signup_intents (code);
alter policy app_config_own_read on public.app_config_versions to authenticated using (
 target_user is null or target_user = (select auth.uid()) or exists (
 select 1 from public.platform_admins a where a.user_id = (select auth.uid()) and a.role = 'owner'
 )
);
alter policy app_config_public_read on public.app_config_versions to anon using (target_user is null);
