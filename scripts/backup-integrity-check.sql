-- Owner-only operational check. Never expose results through the public API.
-- Run in the Supabase SQL editor. No mutations or file access.
begin read only;
set local statement_timeout='15s';

select now() as checked_at, pg_database_size(current_database()) as database_bytes,
 (select count(*) from auth.users) as accounts,
 (select count(*) from public.companion_listings where published and moderation_status='active') as public_listings,
 (select count(*) from public.booking_requests) as booking_records,
 (select count(*) from public.contribution_orders) as contribution_order_records;

select b.id as bucket,b.public as is_public,count(o.id) as object_count,
 coalesce(sum(case when o.metadata->>'size' ~ '^[0-9]+$' then (o.metadata->>'size')::bigint else 0 end),0) as bytes
from storage.buckets b left join storage.objects o on o.bucket_id=b.id
group by b.id,b.public order by b.id;

with refs as (
 select 'profile_avatar' as kind,'profile-photos' as bucket,avatar_path as path from public.member_profiles where nullif(avatar_path,'') is not null and avatar_path not like 'builtin:%'
 union all
 select 'published_listing','listing-photos',photo_path from public.companion_listings where published and moderation_status='active' and nullif(photo_path,'') is not null and photo_path not like 'builtin:%'
 union all
 select 'ordinary_chat_photo','booking-chat-photos',photo_path from public.booking_messages where view_once is not true and deleted_for_everyone_at is null and nullif(photo_path,'') is not null
)
select kind,count(*) as referenced,count(*) filter(where not exists(select 1 from storage.objects o where o.bucket_id=refs.bucket and o.name=refs.path)) as missing_metadata
from refs group by kind order by kind;
rollback;
