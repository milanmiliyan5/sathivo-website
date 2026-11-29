begin;
alter table public.member_profiles add column if not exists public_profile_requested boolean;
comment on column public.member_profiles.public_profile_requested is 'Explicit visibility choice saved by the member; NULL means historical choice unknown. Never authorization for automatic publication.';
CREATE OR REPLACE FUNCTION public.admin_list_all_signups_server_v1()
 RETURNS jsonb
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'user_id', u.id,
        'display_name', coalesce(
          nullif(btrim(p.display_name),''),
          nullif(btrim(u.raw_user_meta_data->>'display_name'),''),
          nullif(btrim(u.raw_user_meta_data->>'full_name'),''),
          nullif(btrim(u.raw_user_meta_data->>'name'),''),
          'Unnamed member'
        ),
        'profile_kind', case when p.user_id is null then 'signup_only' else p.profile_kind end,
        'gender', coalesce(
          p.gender,
          case when lower(btrim(u.raw_user_meta_data->>'gender')) in ('male','female','other','prefer_not_to_say')
            then lower(btrim(u.raw_user_meta_data->>'gender')) else null end
        ),
        'safety_id', p.safety_id,
        'joined_at', u.created_at,
        'email_verified_at', coalesce(p.email_verified_at,u.email_confirmed_at),
        'has_profile', p.user_id is not null,
        'setup_stage', p.setup_stage,
        'visibility_status', case
          when p.user_id is null or p.profile_kind not in ('companion','both') then 'not_applicable'
          when l.published and l.moderation_status='active' then 'published'
          when l.published then 'moderation'
          when p.public_profile_requested=true then 'publication_unconfirmed'
          when p.public_profile_requested=false then 'private_confirmed'
          when l.user_id is not null then 'hidden_unconfirmed'
          when p.setup_stage='complete' then 'missing_listing'
          when p.setup_stage is null then 'legacy_unknown'
          else 'setup_incomplete' end
      ) order by u.created_at desc
    ),
    '[]'::jsonb
  )
  from auth.users as u
  left join public.member_profiles as p on p.user_id = u.id
  left join public.companion_listings as l on l.user_id = p.user_id
$function$;
revoke execute on function public.admin_list_all_signups_server_v1() from public,anon,authenticated;
grant execute on function public.admin_list_all_signups_server_v1() to service_role;
commit;