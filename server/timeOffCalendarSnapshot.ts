import { checkedTimeOffCalendar, type CheckedTimeOffSnapshot } from '../shared/timeOffCalendar.js';

/**
 * Authorized December 2 calendar check; no production credentials are available yet.
 * Shared calendar: six scheduled absences; exact attendee email/profile matches.
 * Owner primary calendar: confirmed Dec 23 midnight-to-midnight Phoenix OOO,
 * explicitly confirmed by the owner as a full-day absence. Company holidays excluded.
 * Keep this server-only: no emails, source IDs, reasons or meeting details are retained.
 */
const snapshot: CheckedTimeOffSnapshot = {
  checkedAt: Date.parse('2026-12-02T22:16:24Z'),
  coverageStart: '2026-12-02',
  coverageEndExclusive: '2027-01-16',
  entries: [
    { name: 'Jasmine Lane Acosta', source: 'owner_calendar', kind: 'all_day', startDate: '2026-12-23', endDateExclusive: '2026-12-24' },
    { name: 'Daryl Ochate', source: 'team_calendar', kind: 'all_day', startDate: '2026-12-24', endDateExclusive: '2026-12-25' },
    { name: 'Ana Padilla', source: 'team_calendar', kind: 'timed', startsAt: Date.parse('2026-12-25T10:00:00-05:00'), endsAt: Date.parse('2026-12-25T14:00:00-05:00') },
    { name: 'Jovel Villa', source: 'team_calendar', kind: 'all_day', startDate: '2026-12-31', endDateExclusive: '2027-01-01' },
    { name: 'Bennet Carlos', source: 'team_calendar', kind: 'all_day', startDate: '2026-12-31', endDateExclusive: '2027-01-01' },
    { name: 'Mary Joy Badua', source: 'team_calendar', kind: 'all_day', startDate: '2027-01-01', endDateExclusive: '2027-01-02' },
    { name: 'Ana Padilla', source: 'team_calendar', kind: 'timed', startsAt: Date.parse('2027-01-01T10:00:00-05:00'), endsAt: Date.parse('2027-01-01T14:00:00-05:00') },
  ],
};

export function dashboardTimeOffCalendar(now: Date) {
  return checkedTimeOffCalendar(snapshot, now);
}
