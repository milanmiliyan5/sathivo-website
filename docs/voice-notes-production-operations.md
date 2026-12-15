# Voice notes production operations

The production release gate was enabled after the cleanup worker v2 returned HTTP 200 for both dry-run and a real zero-candidate run. The private booking pilot remains recorded but does not restrict the general release while the gate is on.

Runtime configuration (not embedded in migrations or client code):
- Vault entry `sathivo_voice_cleanup_anon_jwt_v1`: the project's enabled legacy **public anon JWT**, used for gateway authentication. Never store a service-role key here.
- Cleanup function: deploy `cleanup-booking-voice` with JWT verification enabled.
- Schedule: `sathivo-booking-voice-cleanup`, every hour at minute 17 UTC, executing `select sathivo_voice_internal.issue_cleanup_request(false);`.
- Test before activation: `select sathivo_voice_internal.issue_cleanup_request(true);` and inspect only the returned request ID's HTTP response. A dry run never deletes audio.
- Cleanup uses the existing 24-hour candidate rules, retains referenced audio and reported evidence, and removes objects through the Storage API, not SQL.

The public gate is an operational database setting, not a schema default. Confirm accepted booking participants and denied outsider access before enabling it. To restrict to the existing private pilot again, set the singleton release gate to false. An explicit false value in the existing send-edge emergency kill switch stops sending even for the pilot.

Production configuration is verified separately; reported evidence retention policy and device-based testing remain ongoing operational checks.
