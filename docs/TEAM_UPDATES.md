# Team-facing dashboard updates

The shared `DashboardAnnouncementCard` renders on the leadership dashboard and individual handler dashboards. It uses the protected `announcements.getDashboardMessage` query. All authenticated dashboard viewers receive the same high-level release notes; personal greeting and opt-in birthday information retain their existing viewer scope. Announcement publishing is in **Settings → Team Updates**, available only in native Admin View.

## Product releases

For each meaningful owner-requested update, append or prepend one concise entry in `shared/teamReleaseNotes.ts` in the same verified release as the changed feature. Give it a stable unique ID, actual release date/time, a short title, a plain-language explanation of what the team can now do, and a working same-app page link. Several related fixes may be summarized together. Do not expose raw commit messages, source code, developer diagnostics, credentials, customer facts, unverified fixes or integrations awaiting activation.

Release entries become visible automatically when the application version containing them is deployed; they require no manual database insert, extra schedule or agent polling. The feed merges them with manually authored feature announcements, newest first. New entries can lead the header for 48 hours. The recap retains published entries for a rolling 30 days and excludes future-dated items. A cancelled or withdrawn release should have its release note removed or corrected as part of the same corrective deployment, never announced as still available.

## Operational announcements

An administrator can publish a title, team-facing summary, button label and affected-page link in **Settings → Team Updates**. These messages highlight for 48 hours and remain in the 30-day recap after the highlight expires. Archive removes an announcement from the feed. Starting a new announcement creates a new record rather than overwriting daily-message history. Existing page permissions remain authoritative; a team-wide link never grants access to a restricted workspace.

The dashboard refreshes announcements every minute and on window focus. Existing daily greeting and birthday automation is unchanged. Mailroom and Mail Bot remain indefinitely suspended; update announcements do not enable, ingest or send mail.
