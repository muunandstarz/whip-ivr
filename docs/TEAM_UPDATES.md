# Team-facing Claims Desk updates

`ClaimsDeskAnnouncements` renders the protected `announcements.getDashboardMessage` feed on Claims Desk Home for leadership and handler views. All authenticated viewers receive the same high-level releases and confirmed company dates. Native Admin View can add, edit and archive manual notices; Handler View remains read-only and never mounts the protected admin list. Settings → Team Updates remains an additional publisher.

## Product releases: weekly recap, major launches for 30 days

For a meaningful verified owner-requested update, add one concise entry to `shared/teamReleaseNotes.ts` in the same release as the feature. Use a stable unique ID, actual publication date/time, a plain-language explanation, and a working same-app page link. Several related fixes may be summarized together. Do not expose raw Git messages, code, credentials, diagnostics, customer facts, unverified fixes or integrations awaiting activation.

`TeamUpdate.importance` is optional: omitted or `routine` means a rolling **7-day** recap; explicit `major` means **30 days**. Major metadata is code-owned catalog data only, not a new database column or a manual announcement privilege. Do not mark every small fix major. Entries are visible only after their publication time and when the containing application version is deployed. The feed merges them with manual feature announcements, newest first, retaining stable IDs, deterministic ordering and safe same-app query/hash links. A fresh update highlights for **48 hours**, regardless of importance. An expired manual highlight can remain in the weekly recap; explicit archive removes it immediately without deleting its record. Editing a displayed entry retains its original publication window.

`teamUpdates` returns `{ items, latest, windowDays: 7, majorWindowDays: 30 }`. Each item has optional `importance: 'routine' | 'major'`. Code-owned entries have no manual edit/archive target. Existing destination permissions remain authoritative; a team-wide link grants no extra access.

## Company Holidays

`shared/companyCalendar.ts` contains only the owner-supplied authoritative **2026 company** schedule, not an inferred U.S. federal holiday calendar:

| Date | Company schedule |
| --- | --- |
| January 1 | New Year’s Day |
| May 25 | Memorial Day |
| June 19 | Juneteenth |
| July 2 | Early closure — time not supplied |
| July 3 | Independence Day (observed) |
| September 7 | Labor Day |
| November 25 | Early closure — time not supplied |
| November 26 | Thanksgiving |
| December 24 | Christmas Eve |
| December 25 | Christmas Day |
| December 31 | Early closure — time not supplied |

The primary list includes today through 14 days ahead using Eastern civil dates; an optional disclosure shows the complete 2026 list. No early-closure hours or full-day status are invented, and the dates are not rolled into 2027. This schedule is independent from individual time off. Update future company schedules only from a newly confirmed source.

## Planned Team Time Off — live listing unavailable

The separate section links read-only to the exact owner-provided Google Calendar:

`c_680f6a3770cafa5d514569846a883f6e3c93125847618a402c6197b594c0185a@group.calendar.google.com`

The live schedule is **not connected or imported**. The previously checked public feed was inaccessible and connector access was not accepted. No new browser/connector attempt, OAuth request, calendar mutation or schedule was made. The repository has no maintained ICS/recurrence library installed, so this release deliberately uses the smaller honest link-only fallback rather than an incomplete custom parser. `plannedTimeOff.status` is `unavailable`, with an explicit message that this does **not** mean nobody is away. There is no synthetic empty event list, claimed own-team coverage or invented absence. `WHIP_TIME_OFF_CALENDAR_ICS_URL` is **not consumed** by this fallback; configuring it alone will not connect the calendar.

A future connected adapter must first support secure server-only HTTPS access to the fixed exact calendar, no redirects, bounded cached fetches on page load, all-day exclusive ends, timed event time zones, recurrence, exceptions and cancellation. Unsupported recurrence must explicitly mark the result incomplete, never silently clear coverage. Feed URLs, credentials, raw ICS and original events must not be exposed to the client, stored or logged. Session OAuth tokens must not be used in deployment.

When connected, authenticated coverage listings must prioritize the viewer’s **confirmed own team** before other staff, map only exact known handler identities using existing server team mapping, and label unknown team assignments as unknown rather than “no team.” The client may receive name, date and **OOO** only, never private event titles, descriptions or medical/absence reasons. An inaccessible or incomplete calendar must remain visibly unknown.

## Confirmed new-hire welcomes

Tanasia Brown — **Injury Specialist**, and Monique Scott — **Sr PD/Appraisal Specialist**, both start **December 7, 2026**. Informational notices appear up to 14 days before their start and throughout their first seven civil days (December 7–13 inclusive). These source-bounded notices do not create accounts, handler IDs, birthdays or team assignments. They are not editable manual announcement rows.

## Birthdays and the Home greeting contract

Birthday recognition remains explicit opt-in and stores month/day only, never a birth year. Actual civil dates are validated: February 30 and April 31 are rejected; February 29 is permitted and is not celebrated on March 1 in non-leap years. Reminders say “Remember to wish X happy birthday” for today and the upcoming seven days. Names in the reminder list are display labels, **not identity**.

Home must use **`announcements.data?.viewer.isBirthday === true`** for its personal “Happy birthday, firstName” greeting. `viewer` returns `{ name: string, isHandlerPreview: boolean, isBirthday: boolean }`. The flag uses the viewer’s actual account ID and opted-in preference in Eastern time. Do not derive it by checking whether `birthdayNames` contains the viewer’s name.

Handler View resolves the target only through an exact unique linked email. Missing/ambiguous links return `viewer.isBirthday: false` and `getBirthdayPreference().preference: null`; they never fall back to the administrator’s preference or use name-only matching. Preview cache input is not authorization. Birthday preference writes are rejected server-side during impersonation before storage access; ordinary and admin account authorization is otherwise unchanged.

## Operational notices and safety

Native admins retain five editable categories: What’s new, Birthdays, Company Holidays, New hire welcomes and Team MVP. Planned Team Time Off is a separate read-only source-status section, not a free-text absence-reason publisher. Ordinary manual messages last at most **7 days**, including legacy open-ended rows via the read query; an explicit earlier expiry is respected. Manual feature notices retain their 48-hour highlight and weekly recap. No schema migration is required. Daily-message history and existing daily automation are not overwritten or rescheduled.

The protected UI feed refreshes every minute and on window focus; this is page-open query refresh, not a new background schedule. Query failures hide stale birthdays, calendar facts and welcome notices and report unknown coverage. No live data was mutated to implement or validate these changes; focused tests use pure functions and mocked storage. Existing database-writing integration tests were updated for the new contract but are not run against customer/source data.

Mailroom and Mail Bot remain indefinitely suspended. Announcements do not activate, ingest or send mail. This workflow does not claim automatic detection of changes in unrelated chats/projects; a durable project-rule proposal remains subject to owner approval.
