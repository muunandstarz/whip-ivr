import { useId, useState } from 'react';
import { CalendarDays, ChevronDown } from 'lucide-react';
import { checkedTimeOffCalendar, timeOffEntryLabel } from '@shared/timeOffCalendar';
import './claimsDeskAnnouncements.css';

type TimeOffFeed = ReturnType<typeof checkedTimeOffCalendar>;

export default function ClaimsDeskTimeOff({ feed, timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone }: { feed?: TimeOffFeed; timeZone?: string }) {
  const [open, setOpen] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const contentId = useId();
  const datesId = useId();
  const rows = feed?.status === 'checked_snapshot' ? feed.entries.map(entry => ({ entry, ...timeOffEntryLabel(entry, timeZone) })).sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.entry.name.localeCompare(b.entry.name)) : [];
  const dates = Array.from(new Set(rows.map(row => row.dateKey)));
  const dateFormat = new Intl.DateTimeFormat('en-US', { timeZone, month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  return <section className="cd-card cd-announcement-section cd-time-off" aria-label="Planned Team Time Off">
    <header><span className="cd-icon-tile cd-amber"><CalendarDays size={17} aria-hidden="true" /></span><h3><button type="button" className="cd-announcement-toggle" aria-expanded={open} aria-controls={contentId} onClick={() => setOpen(value => !value)}><span>Planned Team Time Off</span><span className="cd-announcement-count">{rows.length}<span className="sr-only"> scheduled absences</span></span><ChevronDown size={14} aria-hidden="true" /></button></h3></header>
    {feed ? <>
      <p className="cd-small cd-time-off-warning" role="status">{feed.status === 'checked_snapshot' ? feed.stale ? 'Saved schedule is out of date, not live coverage; confirm changes in the team calendar.' : 'Saved schedule, not live coverage; automatic refresh is not connected.' : 'Live schedule unavailable; this does not mean nobody is away.'}</p>
      {feed.status === 'checked_snapshot' && <p className="cd-small cd-time-off-checked">Last checked <time dateTime={new Date(feed.checkedAt).toISOString()}>{dateFormat.format(new Date(feed.checkedAt))}</time></p>}
      <div id={contentId} hidden={!open}>
        {feed.status === 'checked_snapshot' && <>
          <p className="cd-small cd-time-off-zone">Times in {timeZone.replace(/_/g, ' ')}</p>
          <div id={datesId} className="cd-time-off-dates" aria-label="Checked scheduled absences">
            {(expanded ? dates : dates.slice(0, 3)).map(date => <section key={date} aria-label={`Absences on ${date}`}>
              <h4><time dateTime={date}>{rows.find(row => row.dateKey === date)!.dateLabel}</time></h4>
              <ul>{rows.filter(row => row.dateKey === date).map((row, index) => <li key={`${row.entry.name}:${index}`} data-time-off-name={row.entry.name}>
                <span className="cd-time-off-name">{row.entry.name}</span><span className="cd-time-off-hours">{row.timeLabel}</span>
              </li>)}</ul>
            </section>)}
            {!rows.length && <p className="cd-small">No absences returned in the checked window; this is not a live availability or staffing confirmation.</p>}
          </div>
          {dates.length > 3 && <button type="button" className="cd-text-button" aria-expanded={expanded} aria-controls={datesId} onClick={() => setExpanded(value => !value)}>{expanded ? 'Show fewer dates' : `More dates (${dates.length - 3})`}</button>}
        </>}
        <a className="cd-time-off-calendar" href={feed.calendarUrl} target="_blank" rel="noopener noreferrer">Open team time-off calendar</a>
        <details className="cd-announcement-details"><summary>Calendar check &amp; privacy</summary>
          <p className="cd-small">{feed.message}</p><p className="cd-small">{feed.privacyNote}</p>
          {feed.status === 'checked_snapshot' && <><p className="cd-small">Checked window: {feed.coverageStart} through {new Date(Date.parse(`${feed.coverageEndExclusive}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)}.{rows.some(row => row.entry.source === 'owner_calendar') && ' Includes the owner’s confirmed personal-calendar absence.'}</p><p className="cd-small">This saved schedule does not refresh automatically or confirm approval, changes, cancellation or today’s staffing. Owner-calendar entries have not been written into the shared calendar.</p></>}
        </details>
      </div>
    </> : <p className="cd-small" role="status">Time-off calendar status could not load. Coverage is unknown.</p>}
  </section>;
}
