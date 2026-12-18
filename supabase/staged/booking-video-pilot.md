# Booking video calls — private pilot

This is a staged feature, not a live rollout. Do not enroll anyone or merge/deploy the frontend until the verification steps below are complete. The SQL is purposely outside the automatically applied migrations directory. No production settings, paid services or test-account enrollments are created by the draft.

## Behavior
- Both members of an accepted booking independently control incoming video calls per booking. The other party sees “Video calls off” and cannot initiate a call when the receiver turns it off. This does not disable outgoing calls or text/voice chat.
- Signaling uses authenticated, participant-scoped RPCs; Realtime publishes only booking-scoped invalidation tokens, not SDP. Temporary offer/answer data is erased at connection or termination/expiration; the maintenance job runs every minute.
- A call rings for 35 seconds. After an answer the participants have 35 seconds to connect. Both clients report connection; the database records a 300-second active window. The client independently stops its own tracks and peer connection after five minutes, with a 30-second warning. A new call is allowed after the prior call terminates (short anti-spam interval).
- Video and audio are live only; no media recording or Storage bucket. Owner-only call history contains participants, booking ID, status and duration; terminal metadata expires after 30 days.
- Initial pilot supports calls while both participants have the booking chat open. No background ring or native Android support. An external participant could record their own screen; the application cannot prevent that.

## Setup (requires explicit review)
1. Confirm private TURN relay infrastructure and cost. Configure Coturn REST shared-secret authentication, TLS, per-user and global allocation/bandwidth quotas, restricted destinations, and appropriate monitoring. No public STUN or direct ICE candidates are accepted by the browser. Verify relay capacity, egress, IP privacy and short-lived credential expiry. Do not expose the shared secret in website assets or database logs.
2. In an isolated Supabase test environment, review and apply `booking-video-pilot.sql` once. Requires pg_cron and supabase_realtime publication. Verify RLS, grants, cleanup job and account-deletion cascades. Keep all pilot rows empty initially.
3. Deploy `booking-video-relay` with `SATHIVO_TURN_URLS` (comma-separated private TURN/TURNS URLs), `SATHIVO_TURN_SHARED_SECRET` and `SATHIVO_VIDEO_CALLS_ENABLED=true` only in the test environment. The relay endpoint defaults to disabled and must validate an authenticated, eligible booking participant. Keep TURN allocation quotas enforced server-side.
4. Enroll one explicitly approved accepted test booking by inserting its exact booking ID, original customer/companion IDs and a short expiry into `sathivo_video_internal.pilots`. No test recipients have been automatically enrolled.
5. Verify two real devices across Wi-Fi/mobile networks, camera/mic denial, accepting/declining, independent receive OFF/ON and persistence, no ringing while OFF, real-time status, disconnect on completion/cancel/block, reconnect, five-minute cutoff, cleanup, no recording, and admin privacy. Verify desktop/mobile header (320–1280px), current chat regression, and no media tracks or browser connections left open. Test unauthorized, anonymous, unrelated, restricted, expired-pilot, and mismatched participant requests; inspect database advisors. Test concurrent answer from multiple tabs.
6. Only after successful independent testing and owner approval, promote staged SQL to a reviewed migration and plan a controlled production pilot. Do not launch to everyone automatically.

The browser timer limits conforming clients; a media relay with enforceable allocation/session policies is required before making any guarantee against modified clients. Provider/network outages and mobile network limitations may affect call connection.
