# Website rollback runbook

For a frontend regression on the GitHub Pages website, use **Actions → Prepare website rollback → Run workflow** on `main`.

1. Identify a known-good deployed commit on main (not merely a passing test or an unmerged feature commit). Copy its full 40-character SHA.
2. Enter the SHA and leave **apply** unchecked. Review the Actions run summary and the plan step's path list. This does not write to GitHub or deploy anything.
3. If the scope is appropriate, repeat with **apply** checked. The workflow creates only a new rollback review branch and links to the comparison page. It never pushes to main or deploys directly.
4. Open the comparison link and create a pull request yourself, so the normal PR checks run. Review the diff, current database compatibility, authentication and security impact. If CI passes and the rollback is appropriate, merge normally.
5. Verify GitHub Pages publishes the merged commit; check the website, login, Explore, booking and chat. If tests fail, do not merge or bypass the failure. Contact the maintainer for a targeted fix.

The script restores only approved website file paths (root HTML/CSS/JS and selected static files, js/ and assets/), excludes config files, and preserves database migrations, backend code, tests, workflows, hosting/DNS and package metadata. Old frontend code can still be incompatible with a changed backend or reintroduce a fixed security issue. This is not a database or storage backup and does not roll back user accounts, photos, chats or bookings. Do not enable automatic deployment rollback until this manual procedure has been validated in a non-production test. The script runs tests using disposable local Git repositories.

An actual rollback should only be performed for a genuine incident or a separately approved drill.
