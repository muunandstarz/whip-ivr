# Team-facing Claims Desk updates

`ClaimsDeskAnnouncements` renders the shared update feed in the right-hand column of Claims Desk Home, for leadership and individual handler views. It uses the protected `announcements.getDashboardMessage` query. All authenticated viewers receive the same high-level release notes; opted-in birthdays retain their existing viewer scope. Native Admin View can add, edit and archive manual announcements directly on Home. Settings → Team Updates remains available as an additional publisher. Handler preview is read-only and never mounts the protected admin list.

## Product releases

For each meaningful owner-requested update, append or prepend one concise entry in `shared/teamReleaseNotes.ts` in the same verified release as the changed feature. Give it a stable unique ID, actual release date/time, a short title, a plain-language explanation of what the team can now do, and a working same-app page link. Several related fixes may be summarized together. Do not expose raw commit messages, code, diagnostics, credentials, customer facts, unverified fixes or integrations awaiting activation.

Release entries become visible when the application version containing them is deployed; they require no manual database insert, extra schedule or agent polling. The feed merges them with manually authored feature announcements, newest first. New entries highlight for 48 hours. The recap retains published entries for a rolling 30 days and excludes future-dated items. Code-owned release entries are edited or removed through a corrective deployment, not through a manual announcement ID.

## Operational announcements

Native admins can publish announcements in five categories: What's new, Birthdays, U.S. holidays and time off, New hire welcomes, and Team MVP. An internal affected-page link is optional. Manual feature updates highlight for 48 hours and remain in the 30-day recap afterward. Native admins retain edit/archive access to expired highlights in the recap; editing preserves the original publication window. Archive removes an announcement from the feed without deleting its record. Starting a new announcement never overwrites daily-message history.

Existing page permissions remain authoritative; a team-wide link grants no additional access. The feed refreshes every minute and on window focus. Optional birthday preferences collect only month/day, never year. Existing daily-message and birthday automation is unchanged. No sample birthdays, welcomes, MVP awards or time-off entries are created.

Mailroom and Mail Bot remain indefinitely suspended. Announcements do not activate, ingest or send mail. This repository workflow does not claim automatic detection of changes in unrelated chats or projects; a separate durable project-rule proposal remains subject to owner approval.
