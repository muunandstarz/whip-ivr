# Team-facing Claims Desk updates

`ClaimsDeskAnnouncements` renders the protected `announcements.getDashboardMessage` feed on Claims Desk Home for leadership and handler views. All authenticated viewers receive the same high-level releases and confirmed company dates. Native Admin View can add, edit and archive manual notices; Handler View remains read-only and never mounts the protected admin list. Settings → Team Updates remains an additional publisher.

## Product releases: two company business days, no retained recap

For a meaningful verified owner-requested update, add one concise entry to `shared/teamReleaseNotes.ts` in the same release as the feature. Use a stable unique ID, actual publication date/time, a plain-language explanation, and a working same-app page link. Several related fixes may be summarized together. Do not expose raw Git messages, code, credentials, diagnostics, customer facts, unverified fixes or integrations awaiting activation.

Every feature highlight disappears **entirely after two company business days**, including code-owned major launches and manual feature announcements. This supersedes the former 7-day/30-day recap and 48-hour headline rules. There is no longer-lived hidden recap. `TeamUpdate.importance` remains an optional presentation hint, not a retention override or manual publishing privilege. Entries appear only after their actual publication time and when the containing application version is deployed. The merged feed retains stable IDs, deterministic newest-first ordering and safe same-app query/hash links. The exact expiry instant is inclusive; the feature is absent one millisecond later. Explicit archive still removes a manual notice immediately without deleting its record. Editing a notice retains its original publication timestamp rather than republishing it.

`shared/companyBusinessTime.ts` exports `companyBusinessDaysAfter(start: Date, count: number): Date` and `previousCompanyBusinessDate(dateKey: string): string`; their implementations live beside the confirmed holiday list in `companyCalendar.ts` to avoid import cycles. Business days are Monday–Friday in `America/New_York`, excluding only confirmed full company holidays. Early closures count as business days. Expiry preserves the publication's Eastern wall time, including seconds/milliseconds, through daylight-saving changes. A Friday publication therefore expires Tuesday at the same Eastern time when neither Monday nor Tuesday is a confirmed holiday. No unconfirmed 2027 holidays or generic federal holidays are inferred.

`teamUpdates` returns `{ items, latest, retentionPolicy: 'twoBusinessDays', windowBusinessDays: 2 }`. `weeklyUpdates` remains a compatibility field containing only current features, not a weekly archive. The server derives feature expiry from original `startsAt` or, when absent, `createdAt`; legacy stored `endsAt` values cannot shorten or extend the new policy. Dashboard reads do not rewrite stored rows. Code-owned entries have no manual edit/archive target. Existing destination permissions remain authoritative; a team-wide link grants no extra access.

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

The business-day rule above governs feature retention and welcome priority only. It does **not** change claims SLAs, callback deadlines, Mailroom business-hour rules, or any other operational timing policy.

## Planned Team Time Off — dated checked snapshot, not live synchronization

The separate section links read-only to the exact owner-provided Google Calendar:

`c_680f6a3770cafa5d514569846a883f6e3c93125847618a402c6197b594c0185a@group.calendar.google.com`

The server currently supplies a dated, checked snapshot from the authorized December 2, 2026 calendar check (`server/timeOffCalendarSnapshot.ts`), covering December 2 through January 15 inclusive. This is not a live feed or ongoing calendar connection; its checked time and coverage must remain visible, and future edits are not automatically synchronized. Earlier link-only/unavailable behavior describes the state before that check, not the current snapshot. No browser/connector attempt, OAuth request, calendar mutation, new timer or schedule is part of the business-time update. Unavailable/expired coverage must not imply nobody is away. `WHIP_TIME_OFF_CALENDAR_ICS_URL` is not a live adapter; setting it alone does not connect the calendar.

A future connected adapter must first support secure server-only HTTPS access to the fixed exact calendar, no redirects, bounded cached fetches on page load, all-day exclusive ends, timed event time zones, recurrence, exceptions and cancellation. Unsupported recurrence must explicitly mark the result incomplete, never silently clear coverage. Feed URLs, credentials, raw ICS and original events must not be exposed to the client, stored or logged. Session OAuth tokens must not be used in deployment.

When connected, authenticated coverage listings must prioritize the viewer’s **confirmed own team** before other staff, map only exact known handler identities using existing server team mapping, and label unknown team assignments as unknown rather than “no team.” The client may receive name, date and **OOO** only, never private event titles, descriptions or medical/absence reasons. An inaccessible or incomplete calendar must remain visibly unknown.

## Confirmed new-hire welcomes

Tanasia Brown — **Injury Specialist**, and Monique Scott — **Sr PD/Appraisal Specialist**, both start **December 7, 2026**. Informational notices appear up to 14 days before their start and throughout their first seven civil days (December 7–13 inclusive). Their optional `priority` flag is true from the preceding company business date through the start date: Friday December 4 through Monday December 7, using Eastern civil dates. This priority does not shorten the notice window or create accounts, handler IDs, birthdays or team assignments. They are not editable manual announcement rows.

## Birthdays and the Home greeting contract

Birthday recognition remains explicit opt-in and stores month/day only, never a birth year. Actual civil dates are validated: February 30 and April 31 are rejected; February 29 is permitted and is not celebrated on March 1 in non-leap years. Reminders say “Remember to wish X happy birthday” for today and the upcoming seven days. Names in the reminder list are display labels, **not identity**.

Home must use **`announcements.data?.viewer.isBirthday === true`** for its personal “Happy birthday, firstName” greeting. `viewer` returns `{ name: string, isHandlerPreview: boolean, isBirthday: boolean }`. The flag uses the viewer’s actual account ID and opted-in preference in Eastern time. Do not derive it by checking whether `birthdayNames` contains the viewer’s name.

Handler View resolves the target only through an exact unique linked email. Missing/ambiguous links return `viewer.isBirthday: false` and `getBirthdayPreference().preference: null`; they never fall back to the administrator’s preference or use name-only matching. Preview cache input is not authorization. Birthday preference writes are rejected server-side during impersonation before storage access; ordinary and admin account authorization is otherwise unchanged.

## Daily encouragement

`shared/dailyEncouragement.ts` exports `dailyEncouragement(now: Date): { message: string; key: string; changesAt: number }`. Messages are original warm encouragement, not externally attributed quotations or LLM-generated runtime content. Selection is deterministic and rotates at **06:00 America/New_York each calendar day**, including weekends and holidays. Before 06:00 the preceding day's message/key remains active. `key` is that message's `YYYY-MM-DD` date and `changesAt` is the next 06:00 instant in Unix milliseconds; DST makes a message window 23 or 25 hours when appropriate, without an extra rotation.

The server's `dailyMessage` wrapper, dashboard fallback, automated daily display and Focus consume the same shared selection. Persisted daily history is not rewritten; the current daily display is derived on read so a stale persisted message cannot override the 06:00 boundary. Existing scheduler timing and job count are unchanged. There are no new jobs or timers.

## Operational notices and safety

Native admins retain five editable categories: What’s new, Birthdays, Company Holidays, New hire welcomes and Team MVP. Planned Team Time Off is a separate read-only source-status section, not a free-text absence-reason publisher. Ordinary non-feature manual messages still last at most **7 days**, including legacy open-ended rows via the read query; an explicit earlier expiry is respected. Manual feature notices follow only the two-business-day policy above. No schema migration is required. Daily-message history and existing daily automation are not overwritten or rescheduled.

The protected UI feed refreshes every minute and on window focus; this is page-open query refresh, not a new background schedule. Query failures hide stale birthdays, calendar facts and welcome notices and report unknown coverage. No live data was mutated to implement or validate these changes; focused tests use pure functions and mocked storage. Existing database-writing integration tests were updated for the new contract but are not run against customer/source data.

Mailroom and Mail Bot remain indefinitely suspended. Announcements do not activate, ingest or send mail. This workflow does not claim automatic detection of changes in unrelated chats/projects; a durable project-rule proposal remains subject to owner approval.
