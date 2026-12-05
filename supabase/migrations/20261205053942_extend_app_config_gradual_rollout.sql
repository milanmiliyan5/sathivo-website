set local lock_timeout='2s';
set local statement_timeout='15s';
alter table public.app_config_versions drop constraint app_config_valid, add constraint app_config_valid check ((target_user is not null and config is null) or (config is not null and jsonb_typeof(config)='object' and config ?& array['top_companions','referral','nearby','ads','banner_title','banner_body','banner_color'] and (config - array['top_companions','referral','nearby','ads','banner_title','banner_body','banner_color','champion_style','cta_color','explore_cta','book_cta','contribution_headline','invite_tile','banner_style','latest_build','minimum_build','maintenance_mode','maintenance_message','theme_preset','background_style','card_style','button_shape','type_style','nav_style','nav_color','explore_layout','announcement_visible','popup_enabled','popup_id','popup_style','popup_frequency','popup_action','popup_icon','splash_style','popup_title','popup_body','splash_tagline','schedule_enabled','schedule_start','schedule_end','schedule_theme','schedule_banner','schedule_popup','schedule_title','schedule_body','rollout_enabled','rollout_percent','rollout_cities','rollout_kind','rollout_variant','rollout_layout'])='{}'::jsonb and jsonb_typeof(config->'top_companions')='boolean'
 and jsonb_typeof(config->'referral')='boolean'
 and jsonb_typeof(config->'nearby')='boolean'
 and jsonb_typeof(config->'ads')='boolean'
 and jsonb_typeof(config->'banner_title')='string' and length(config->>'banner_title')<=100
 and jsonb_typeof(config->'banner_body')='string' and length(config->>'banner_body')<=400
 and jsonb_typeof(config->'banner_color')='string' and config->>'banner_color' in ('burgundy','slate','teal')
 and (not config ? 'contribution_headline' or jsonb_typeof(config->'contribution_headline')='boolean')
 and (not config ? 'invite_tile' or jsonb_typeof(config->'invite_tile')='boolean')
 and (not config ? 'champion_style' or (jsonb_typeof(config->'champion_style')='string' and config->>'champion_style' in ('glass','classic','crown','badge')))
 and (not config ? 'cta_color' or (jsonb_typeof(config->'cta_color')='string' and config->>'cta_color' in ('default','burgundy','teal','slate','gold')))
 and (not config ? 'banner_style' or (jsonb_typeof(config->'banner_style')='string' and config->>'banner_style' in ('classic','festive')))
 and (not config ? 'explore_cta' or (jsonb_typeof(config->'explore_cta')='string' and length(btrim(config->>'explore_cta')) between 1 and 22 and config->>'explore_cta' !~ '[[:cntrl:]]'))
 and (not config ? 'book_cta' or (jsonb_typeof(config->'book_cta')='string' and length(btrim(config->>'book_cta')) between 1 and 22 and config->>'book_cta' !~ '[[:cntrl:]]'))
 and (not config ? 'latest_build' or (jsonb_typeof(config->'latest_build')='number' and config->>'latest_build' ~ '^[0-9]{1,9}$'))
 and (not config ? 'minimum_build' or (jsonb_typeof(config->'minimum_build')='number' and config->>'minimum_build' ~ '^[0-9]{1,9}$'))
 and (case when coalesce(config->>'minimum_build','0') ~ '^[0-9]{1,9}$' and coalesce(config->>'latest_build','0') ~ '^[0-9]{1,9}$' then coalesce((config->>'minimum_build')::bigint,0)<=coalesce((config->>'latest_build')::bigint,0) else false end)
 and (not config ? 'maintenance_mode' or jsonb_typeof(config->'maintenance_mode')='boolean')
 and (not config ? 'maintenance_message' or (jsonb_typeof(config->'maintenance_message')='string' and length(config->>'maintenance_message')<=240))

 and (not config ? 'theme_preset' or (jsonb_typeof(config->'theme_preset')='string' and config->>'theme_preset' in ('original','rose','teal','winter')))
 and (not config ? 'background_style' or (jsonb_typeof(config->'background_style')='string' and config->>'background_style' in ('solid','gradient')))
 and (not config ? 'card_style' or (jsonb_typeof(config->'card_style')='string' and config->>'card_style' in ('original','soft','compact','gold')))
 and (not config ? 'button_shape' or (jsonb_typeof(config->'button_shape')='string' and config->>'button_shape' in ('original','soft','pill')))
 and (not config ? 'type_style' or (jsonb_typeof(config->'type_style')='string' and config->>'type_style' in ('original','compact','large')))
 and (not config ? 'nav_style' or (jsonb_typeof(config->'nav_style')='string' and config->>'nav_style' in ('original','outline','filled')))
 and (not config ? 'nav_color' or (jsonb_typeof(config->'nav_color')='string' and config->>'nav_color' in ('default','burgundy','teal','slate','gold')))

 and (not config ? 'announcement_visible' or jsonb_typeof(config->'announcement_visible')='boolean')
 and (not config ? 'explore_layout' or (
  jsonb_typeof(config->'explore_layout')='string'
  and config->>'explore_layout' ~ '^[ASQRI]{5}$'
  and strpos(config->>'explore_layout','A')>0
  and strpos(config->>'explore_layout','S')>0
  and strpos(config->>'explore_layout','Q')>0
  and strpos(config->>'explore_layout','R')>0
  and strpos(config->>'explore_layout','I')>0
  and strpos(config->>'explore_layout','Q')<strpos(config->>'explore_layout','R')
 ))

 and (not config ? 'popup_enabled' or jsonb_typeof(config->'popup_enabled')='boolean')
 and (not config ? 'popup_id' or (jsonb_typeof(config->'popup_id')='string' and config->>'popup_id' ~ '^[a-zA-Z0-9_-]{1,40}$'))
 and (coalesce(config->'popup_enabled','false'::jsonb) <> 'true'::jsonb or (config ?& array['popup_id','popup_title','popup_body'] and length(btrim(config->>'popup_title')) between 1 and 80 and length(btrim(config->>'popup_body')) between 1 and 320))
 and (not config ? 'popup_style' or (jsonb_typeof(config->'popup_style')='string' and config->>'popup_style' in ('classic','rose','winter','gold')))
 and (not config ? 'popup_frequency' or (jsonb_typeof(config->'popup_frequency')='string' and config->>'popup_frequency' in ('once','daily','session')))
 and (not config ? 'popup_action' or (jsonb_typeof(config->'popup_action')='string' and config->>'popup_action' in ('dismiss','support')))
 and (not config ? 'popup_icon' or (jsonb_typeof(config->'popup_icon')='string' and config->>'popup_icon' in ('info','gift','sparkles','tree')))
 and (not config ? 'splash_style' or (jsonb_typeof(config->'splash_style')='string' and config->>'splash_style' in ('original','rose','winter','gold')))
 and (not config ? 'popup_title' or (jsonb_typeof(config->'popup_title')='string' and length(config->>'popup_title')<=80))
 and (not config ? 'popup_body' or (jsonb_typeof(config->'popup_body')='string' and length(config->>'popup_body')<=320))
 and (not config ? 'splash_tagline' or (jsonb_typeof(config->'splash_tagline')='string' and length(config->>'splash_tagline')<=60))

 and (not config ? 'schedule_enabled' or jsonb_typeof(config->'schedule_enabled')='boolean')
 and (not config ? 'schedule_banner' or jsonb_typeof(config->'schedule_banner')='boolean')
 and (not config ? 'schedule_popup' or jsonb_typeof(config->'schedule_popup')='boolean')
 and (not config ? 'schedule_theme' or (jsonb_typeof(config->'schedule_theme')='string' and config->>'schedule_theme' in ('none','christmas','new_year')))
 and (not config ? 'schedule_title' or (jsonb_typeof(config->'schedule_title')='string' and length(config->>'schedule_title')<=80))
 and (not config ? 'schedule_body' or (jsonb_typeof(config->'schedule_body')='string' and length(config->>'schedule_body')<=320))
 and (not config ? 'schedule_start' or (jsonb_typeof(config->'schedule_start')='number' and config->>'schedule_start' ~ '^[0-9]{1,10}$' and (config->>'schedule_start')::numeric<=4102444800))
 and (not config ? 'schedule_end' or (jsonb_typeof(config->'schedule_end')='number' and config->>'schedule_end' ~ '^[0-9]{1,10}$' and (config->>'schedule_end')::numeric<=4102444800))
 and (coalesce(config->'schedule_enabled','false'::jsonb)<>'true'::jsonb or (
  config ?& array['schedule_start','schedule_end','schedule_theme','schedule_banner','schedule_popup','schedule_title','schedule_body']
  and case when config->>'schedule_start' ~ '^[0-9]{1,10}$' and config->>'schedule_end' ~ '^[0-9]{1,10}$' then (config->>'schedule_start')::bigint>=1577836800 and (config->>'schedule_end')::bigint-(config->>'schedule_start')::bigint between 60 and 2678400 else false end
  and (config->>'schedule_theme'<>'none' or config->'schedule_banner'='true'::jsonb or config->'schedule_popup'='true'::jsonb)
  and ((config->'schedule_banner'='false'::jsonb and config->'schedule_popup'='false'::jsonb) or (length(btrim(config->>'schedule_title'))>0 and length(btrim(config->>'schedule_body'))>0))
 ))

 and (not config ? 'rollout_enabled' or jsonb_typeof(config->'rollout_enabled')='boolean')
 and (not config ? 'rollout_percent' or (jsonb_typeof(config->'rollout_percent')='number' and config->>'rollout_percent' ~ '^([0-9]|[1-9][0-9]|100)$'))
 and (not config ? 'rollout_cities' or (jsonb_typeof(config->'rollout_cities')='string' and length(config->>'rollout_cities')<=240 and config->>'rollout_cities' !~ '[[:cntrl:]]'))
 and (not config ? 'rollout_kind' or (jsonb_typeof(config->'rollout_kind')='string' and config->>'rollout_kind' in ('all','customer','companion','both')))
 and (not config ? 'rollout_variant' or (jsonb_typeof(config->'rollout_variant')='string' and config->>'rollout_variant' in ('inherit','rose','teal','winter','gold')))
 and (not config ? 'rollout_layout' or (jsonb_typeof(config->'rollout_layout')='string' and config->>'rollout_layout' in ('inherit','ASQRI','QASRI','QRIAS','QIASR')))
 and (coalesce(config->'rollout_enabled','false'::jsonb)<>'true'::jsonb or (
  target_user is null and config ?& array['rollout_percent','rollout_cities','rollout_kind','rollout_variant','rollout_layout']
  and (config->>'rollout_variant'<>'inherit' or config->>'rollout_layout'<>'inherit')
 ))
));
