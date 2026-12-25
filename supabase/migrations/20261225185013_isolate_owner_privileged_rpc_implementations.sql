alter function public.booking_video_admin_history() set schema sathivo_rpc_internal;
create function public.booking_video_admin_history() returns jsonb language sql security invoker set search_path to '' as $wrapper$ select sathivo_rpc_internal.booking_video_admin_history() $wrapper$;
revoke all on function public.booking_video_admin_history() from public, anon, authenticated, service_role;
grant execute on function public.booking_video_admin_history() to authenticated;
comment on function public.booking_video_admin_history() is 'Invoker facade; owner authorization remains enforced in the non-exposed implementation.';

alter function public.sathivo_referral_admin_config(boolean, integer) set schema sathivo_rpc_internal;
create function public.sathivo_referral_admin_config(p_enabled boolean, p_budget integer) returns void language sql security invoker set search_path to '' as $wrapper$ select sathivo_rpc_internal.sathivo_referral_admin_config(p_enabled, p_budget) $wrapper$;
revoke all on function public.sathivo_referral_admin_config(boolean, integer) from public, anon, authenticated, service_role;
grant execute on function public.sathivo_referral_admin_config(boolean, integer) to authenticated;
comment on function public.sathivo_referral_admin_config(boolean, integer) is 'Invoker facade; owner authorization remains enforced in the non-exposed implementation.';

alter function public.sathivo_referral_admin_payout(uuid, text, text) set schema sathivo_rpc_internal;
create function public.sathivo_referral_admin_payout(p_id uuid, p_action text, p_reference text DEFAULT ''::text) returns void language sql security invoker set search_path to '' as $wrapper$ select sathivo_rpc_internal.sathivo_referral_admin_payout(p_id, p_action, p_reference) $wrapper$;
revoke all on function public.sathivo_referral_admin_payout(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.sathivo_referral_admin_payout(uuid, text, text) to authenticated;
comment on function public.sathivo_referral_admin_payout(uuid, text, text) is 'Invoker facade; owner authorization remains enforced in the non-exposed implementation.';

alter function public.sathivo_referral_admin_review(uuid, boolean, text) set schema sathivo_rpc_internal;
create function public.sathivo_referral_admin_review(p_id uuid, p_approve boolean, p_reason text DEFAULT ''::text) returns void language sql security invoker set search_path to '' as $wrapper$ select sathivo_rpc_internal.sathivo_referral_admin_review(p_id, p_approve, p_reason) $wrapper$;
revoke all on function public.sathivo_referral_admin_review(uuid, boolean, text) from public, anon, authenticated, service_role;
grant execute on function public.sathivo_referral_admin_review(uuid, boolean, text) to authenticated;
comment on function public.sathivo_referral_admin_review(uuid, boolean, text) is 'Invoker facade; owner authorization remains enforced in the non-exposed implementation.';

alter function public.sathivo_referral_admin_summary() set schema sathivo_rpc_internal;
create function public.sathivo_referral_admin_summary() returns jsonb language sql security invoker set search_path to '' as $wrapper$ select sathivo_rpc_internal.sathivo_referral_admin_summary() $wrapper$;
revoke all on function public.sathivo_referral_admin_summary() from public, anon, authenticated, service_role;
grant execute on function public.sathivo_referral_admin_summary() to authenticated;
comment on function public.sathivo_referral_admin_summary() is 'Invoker facade; owner authorization remains enforced in the non-exposed implementation.';

alter function public.sathivo_test_invite_review(uuid, boolean, text) set schema sathivo_rpc_internal;
create function public.sathivo_test_invite_review(p_id uuid, p_approve boolean, p_reason text DEFAULT ''::text) returns boolean language sql security invoker set search_path to '' as $wrapper$ select sathivo_rpc_internal.sathivo_test_invite_review(p_id, p_approve, p_reason) $wrapper$;
revoke all on function public.sathivo_test_invite_review(uuid, boolean, text) from public, anon, authenticated, service_role;
grant execute on function public.sathivo_test_invite_review(uuid, boolean, text) to authenticated;
comment on function public.sathivo_test_invite_review(uuid, boolean, text) is 'Invoker facade; owner authorization remains enforced in the non-exposed implementation.';
