/** The owner-confirmed calendar. This navigation URL is not an ICS feed or credential. */
export const TIME_OFF_CALENDAR_ID = 'c_680f6a3770cafa5d514569846a883f6e3c93125847618a402c6197b594c0185a@group.calendar.google.com';
export const TIME_OFF_CALENDAR_URL = 'https://calendar.google.com/calendar/u/2?cid=Y182ODBmNmEzNzcwY2FmYTVkNTE0NTY5ODQ2YTg4M2Y2ZTNjOTMxMjU4NDc2MThhNDAyYzYxOTdiNTk0YzAxODVhQGdyb3VwLmNhbGVuZGFyLmdvb2dsZS5jb20';

/** Sanitized display contract: no titles, reasons, emails, meeting links or raw source IDs. */
export type TimeOffEntry = {
  name: string;
  source: 'team_calendar' | 'owner_calendar';
} & ({ kind: 'all_day'; startDate: string; endDateExclusive: string } | { kind: 'timed'; startsAt: number; endsAt: number });

export type CheckedTimeOffSnapshot = {
  checkedAt: number;
  /** Inclusive/exclusive civil-date bounds of the authorized calendar check. */
  coverageStart: string;
  coverageEndExclusive: string;
  entries: readonly TimeOffEntry[];
};
const DAY_MS = 86_400_000;
export const TIME_OFF_SNAPSHOT_MAX_AGE_MS = DAY_MS;

/** Unavailable does not mean nobody is away. Do not guess a schedule from an empty response. */
export function unavailableTimeOffCalendar() {
  return {
    status: 'unavailable' as const,
    calendarUrl: TIME_OFF_CALENDAR_URL,
    message: 'Live time-off schedule is unavailable in Claims Desk. Open the team calendar to check coverage; this does not mean nobody is away.',
    privacyNote: 'Coverage only: name, date and OOO. Do not post medical or private absence reasons.',
  };
}

function validCivilDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}
function sanitizedEntry(entry: TimeOffEntry): TimeOffEntry | null {
  if (!entry || typeof entry.name !== 'string' || !entry.name.trim() || entry.name.length > 160 || !['team_calendar', 'owner_calendar'].includes(entry.source)) return null;
  const base = { name: entry.name.trim(), source: entry.source };
  if (entry.kind === 'all_day' && validCivilDate(entry.startDate) && validCivilDate(entry.endDateExclusive) && entry.endDateExclusive > entry.startDate) {
    return { ...base, kind: 'all_day', startDate: entry.startDate, endDateExclusive: entry.endDateExclusive };
  }
  if (entry.kind === 'timed' && Number.isFinite(entry.startsAt) && Number.isFinite(entry.endsAt) && entry.endsAt > entry.startsAt) {
    return { ...base, kind: 'timed', startsAt: entry.startsAt, endsAt: entry.endsAt };
  }
  return null;
}

/**
 * This is a dated check, NOT a production calendar adapter or a live availability claim.
 * Expired snapshots retain scheduled entries for reference, visibly marked stale.
 * Reconstruct the allowlist rather than spreading raw calendar events into the feed.
 */
export function checkedTimeOffCalendar(snapshot: CheckedTimeOffSnapshot, now: Date) {
  const rows = snapshot.entries.map(sanitizedEntry);
  if (!Number.isFinite(snapshot.checkedAt) || !Number.isFinite(now.getTime()) || snapshot.checkedAt > now.getTime() || !validCivilDate(snapshot.coverageStart) || !validCivilDate(snapshot.coverageEndExclusive) || snapshot.coverageEndExclusive <= snapshot.coverageStart || rows.some(row => row === null)) return unavailableTimeOffCalendar();
  const expired = now.getTime() - snapshot.checkedAt > TIME_OFF_SNAPSHOT_MAX_AGE_MS;
  return {
    status: 'checked_snapshot' as const,
    calendarUrl: TIME_OFF_CALENDAR_URL,
    message: expired ? 'Calendar check is out of date. Listed absences are a saved schedule, not live coverage; confirm changes in the team calendar.' : 'Checked calendar schedule · automatic refresh is not connected. Confirm changes in the team calendar.',
    privacyNote: unavailableTimeOffCalendar().privacyNote,
    checkedAt: snapshot.checkedAt,
    coverageStart: snapshot.coverageStart,
    coverageEndExclusive: snapshot.coverageEndExclusive,
    stale: expired,
    entries: rows as TimeOffEntry[],
  };
}

function zonedDateKey(ms: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms));
  return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type)!.value).join('-');
}
function dateLabel(value: string) {
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${value}T00:00:00Z`));
}

/** All-day civil dates never shift with the viewer's time zone; timed events do. */
export function timeOffEntryLabel(entry: TimeOffEntry, timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  if (entry.kind === 'all_day') {
    const lastDate = new Date(Date.parse(`${entry.endDateExclusive}T00:00:00Z`) - DAY_MS).toISOString().slice(0, 10);
    return { dateKey: entry.startDate, dateLabel: entry.startDate === lastDate ? dateLabel(entry.startDate) : `${dateLabel(entry.startDate)} – ${dateLabel(lastDate)}`, timeLabel: 'All day' };
  }
  const startDay = zonedDateKey(entry.startsAt, timeZone);
  const endDay = zonedDateKey(entry.endsAt - 1, timeZone);
  const formatter = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  return { dateKey: startDay, dateLabel: startDay === endDay ? dateLabel(startDay) : `${dateLabel(startDay)} – ${dateLabel(endDay)}`, timeLabel: `${formatter.format(new Date(entry.startsAt))} – ${formatter.format(new Date(entry.endsAt))}` };
}
