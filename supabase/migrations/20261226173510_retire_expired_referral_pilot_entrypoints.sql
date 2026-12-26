-- Retire closed referral pilot entry points; preserve existing test records and admin review.
SET LOCAL lock_timeout = '2s';
DO $guard$
BEGIN
  IF EXISTS (SELECT 1 FROM sathivo_referrals.preview_accounts WHERE expires_at > clock_timestamp()) THEN
    RAISE EXCEPTION 'Active referral pilot; retirement aborted';
  END IF;
END
$guard$;
REVOKE EXECUTE ON FUNCTION public.sathivo_test_invite_begin(text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sathivo_referral_preview_action(text) FROM PUBLIC, anon, authenticated;
-- Existing test claim, consent, review, tracking, and all production referral RPCs remain unchanged.
