# Sathivo production backup and recovery
Owner operational runbook. Never put personal records, database dumps, object paths, secrets, or backup archives in GitHub. This repository contains instructions and source code only.

## Daily database backups
- Pro includes scheduled database backups retained for 7 days. Check the actual latest completed backup in Database > Backups; the plan alone is not evidence of a successful backup.
- Check daily; investigate a failed or stale backup (older than 26 hours as an operational alert threshold, not an SLA). Record timestamp and status privately.
- Daily backup recovery may lose up to roughly 24 hours of changes if backups run normally; longer if backups fail. Recovery time is not guaranteed.
- Do not enable paid PITR, create paid clones or change compute without owner approval.

## Independent backup plan — not yet provisioned
- Use the official Supabase CLI database export procedure on an owner-controlled encrypted device or approved encrypted private backup destination. Export the needed roles, schema and data per the official documentation. Keep secrets and auth/provider settings in the owner's secure credential vault, not in source control.
- Keep a rolling seven-day retention for copies containing personal data, unless a separately documented legal requirement applies. Use least-privilege access, encryption in transit and at rest, and a documented expiry/deletion process. Verify integrity with checksums.
- Database backups contain storage metadata, not uploaded bytes. Back up only currently referenced, retained profile/listing photos through the authorized Storage API to the approved encrypted destination. Verify object counts and checksums privately. Do not bulk-copy the chat bucket: view-once, deleted, expired and report-held media require their existing privacy/retention rules. Ordinary chat-photo backup requires a separate reviewed policy and explicit destination approval. Never resurrect deleted media or bypass view-once restrictions. Keep all buckets private.
- No offsite archive is considered successful until encrypted copies and verification actually exist. Do not paste tokens or signed URLs into chat, shell history, logs, or GitHub.

## Read-only health check
Run scripts/backup-integrity-check.sql using owner SQL access, not from a public browser. The query checks aggregate counts, bucket privacy, and referenced media metadata. It does not download file contents or prove a backup exists. Keep results private. Investigate unexpected missing references; never auto-delete or auto-repair production records.

## Incident recovery
1. Identify incident scope. For a provider outage, check provider status first; do not restore unnecessarily. Preserve current state and evidence securely.
2. Owner authorizes maintenance and selected recovery point. Pause application writes and external scheduled jobs/webhooks using reviewed controls; confirm they actually stopped. Record payment and booking activity after recovery point. Never restore production as a test.
3. Prefer an isolated, access-restricted recovery environment, with outgoing email/push/payment webhooks disabled and separate credentials. A new hosted project may cost extra; obtain approval first. Use sanitized fixtures where practical. Do not connect production users.
4. Restore database and only eligible retained storage objects using official provider steps. Validate roles/RLS, accounts, listings, bookings, chat access, referral records, contribution records, storage references and deletion/report holds. Recreate necessary auth/SMTP settings, edge functions, secrets, schedules and realtime configuration from approved source and vault. Reconcile payment records against Razorpay; never replay real payouts or charges.
5. For an actual production restore only, obtain explicit owner confirmation of potential loss and downtime; reconcile newer records, deleted accounts and media before reopening. Resume services deliberately and perform login, booking, chat and sandbox payment checks. Document actual recovery time and data loss.
6. If rollback of a website-only release is sufficient, prefer a reviewed Git revert over restoring the database.

## Recovery readiness checklist
- [ ] Latest successful scheduled database backup verified in dashboard.
- [x] Read-only aggregate database/storage reference checks performed.
- [ ] Approved independent encrypted destination and retention configured.
- [ ] Actual independent database and eligible photo copies verified.
- [ ] Isolated restore drill completed without real notifications/payments.
- [ ] Owner recovery authorization procedure reviewed.

Official references:
- https://supabase.com/docs/guides/platform/backups
- https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore
- https://supabase.com/docs/guides/storage
