-- Restore only the two booking schedule fields required by the existing service-role reminder worker.
-- No public/anonymous grants, no row changes, no RLS changes.
GRANT SELECT (requested_for, duration_minutes) ON public.booking_requests TO service_role;
