import { CalendarDays } from 'lucide-react';
import { checkedTimeOffCalendar, timeOffEntryLabel } from '@shared/timeOffCalendar';

type TimeOffFeed = ReturnType<typeof checkedTimeOffCalendar>;

export default function ClaimsDeskTimeOff({ feed, timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone }: { feed?: TimeOffFeed; timeZone?: string }) {
  const rows = feed?.status === 'checked_snapshot' ? feed.entries.map(entry => ({ entry, ...timeOffEntryLabel(entry, timeZone) })).sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.entry.name.localeCompare(b.entry.name)) : [];
  const dates = Array.from(new Set(rows.map(row => row.dateKey)));
  const dateFormat = new Intl.DateTimeFormat('en-US', { timeZone, month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  return <section className="cd-card cd-announcement-section" aria-label="Planned Team Time Off">
    <header><span className="cd-icon-tile cd-amber"><CalendarDays size={17} /></span><h3>Planned Team Time Off</h3></header>
    {feed ? <>
      {feed.status === 'checked_snapshot' && <>
        <p className="cd-small">Scheduled absences · times in {timeZone.replace(/_/g, ' ')}</p>
        <div className="space-y-3" aria-label="Checked scheduled absences">
          {dates.map(date => <section key={date} aria-label={`Absences on ${date}`}>
            <h4 className="border-b border-border pb-1 text-xs font-semibold"><time dateTime={date}>{rows.find(row => row.dateKey === date)!.dateLabel}</time></h4>
            <ul className="mt-1 space-y-1.5">
              {rows.filter(row => row.dateKey === date).map((row, index) => <li key={`${row.entry.name}:${index}`} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-xs leading-5" data-time-off-name={row.entry.name}>
                <span className="font-medium">{row.entry.name} <span className="font-normal text-muted-foreground">· OOO</span></span>
                <span className="text-muted-foreground">{row.timeLabel}</span>
              </li>)}
            </ul>
          </section>)}
          {!rows.length && <p className="cd-small">No absences were returned in the checked window. This is not a live availability or staffing confirmation.</p>}
        </div>
        <p className="cd-small mt-3">Last checked <time dateTime={new Date(feed.checkedAt).toISOString()}>{dateFormat.format(new Date(feed.checkedAt))}</time></p>
        <p className="cd-small">Checked window: {feed.coverageStart} through {new Date(Date.parse(`${feed.coverageEndExclusive}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)}.{rows.some(row => row.entry.source === 'owner_calendar') && ' Includes the owner’s confirmed personal-calendar absence.'}</p>
      </>}
      <p className="cd-small" role="status">{feed.message}</p>
      <a href={feed.calendarUrl} target="_blank" rel="noopener noreferrer">Open team time-off calendar</a>
      <details className="mt-2 text-xs"><summary className="cursor-pointer text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Calendar check &amp; privacy</summary><p className="cd-small">{feed.privacyNote}</p>{feed.status === 'checked_snapshot' && <p className="cd-small">This saved schedule does not refresh automatically or confirm approval, changes, cancellation or today’s staffing. Owner-calendar entries have not been written into the shared calendar.</p>}</details>
    </> : <p className="cd-small" role="status">Time-off calendar status could not load. Coverage is unknown.</p>}
  </section>;
}
