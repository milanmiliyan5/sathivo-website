create table public.app_config_versions (
 id bigint generated always as identity primary key,
 target_user uuid,
 config jsonb,
 created_at timestamptz not null default now(),
 actor_id uuid default auth.uid(),
 constraint app_config_valid check (
 (target_user is not null and config is null) or
 (config is not null and jsonb_typeof(config)='object'
 and config ?& array['top_companions','referral','nearby','ads','banner_title','banner_body','banner_color']
 and (config - array['top_companions','referral','nearby','ads','banner_title','banner_body','banner_color'])='{}'::jsonb
 and jsonb_typeof(config->'top_companions')='boolean'
 and jsonb_typeof(config->'referral')='boolean'
 and jsonb_typeof(config->'nearby')='boolean'
 and jsonb_typeof(config->'ads')='boolean'
 and jsonb_typeof(config->'banner_title')='string' and length(config->>'banner_title')<=100
 and jsonb_typeof(config->'banner_body')='string' and length(config->>'banner_body')<=400
 and jsonb_typeof(config->'banner_color')='string' and config->>'banner_color' in ('burgundy','slate','teal'))
 )
);
alter table public.app_config_versions enable row level security;
revoke all on public.app_config_versions from public,anon,authenticated;
grant select(id,target_user,config,created_at) on public.app_config_versions to anon,authenticated;
grant insert(target_user,config) on public.app_config_versions to authenticated;
grant usage on sequence public.app_config_versions_id_seq to authenticated;
create index app_config_versions_scope_idx on public.app_config_versions(target_user,id desc);
create policy app_config_public_read on public.app_config_versions for select to anon,authenticated using (target_user is null);
create policy app_config_own_read on public.app_config_versions for select to authenticated using (target_user=(select auth.uid()) or exists(select 1 from public.platform_admins a where a.user_id=(select auth.uid()) and a.role='owner'));
create policy app_config_owner_publish on public.app_config_versions for insert to authenticated with check (actor_id=(select auth.uid()) and exists(select 1 from public.platform_admins a where a.user_id=(select auth.uid()) and a.role='owner'));
insert into public.app_config_versions(config) values ('{"top_companions":true,"referral":true,"nearby":true,"ads":true,"banner_title":"","banner_body":"","banner_color":"burgundy"}'::jsonb);
