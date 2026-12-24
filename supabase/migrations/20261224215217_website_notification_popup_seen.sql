-- Independent one-time announcement claim; existing own-row RLS still applies.
alter table public.website_notifications
 add column if not exists popup_seen_at timestamptz;
grant select (popup_seen_at), update (popup_seen_at) on public.website_notifications to authenticated;
comment on column public.website_notifications.popup_seen_at is 'Independent one-time popup receipt; does not mark the notification read.';
