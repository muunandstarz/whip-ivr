import { describe, expect, it } from 'vitest';
import { checkedTimeOffCalendar, timeOffEntryLabel, TIME_OFF_SNAPSHOT_MAX_AGE_MS, type CheckedTimeOffSnapshot, type TimeOffEntry } from '../shared/timeOffCalendar';

const now = new Date('2026-11-01T18:00:00Z');
const allDay: TimeOffEntry = { name: 'Fictional Day Person', source: 'team_calendar', kind: 'all_day', startDate: '2026-11-03', endDateExclusive: '2026-11-04' };
const timed: TimeOffEntry = { name: 'Fictional Timed Person', source: 'team_calendar', kind: 'timed', startsAt: Date.parse('2026-11-05T10:00:00-05:00'), endsAt: Date.parse('2026-11-05T14:00:00-05:00') };
const snapshot: CheckedTimeOffSnapshot = { checkedAt: now.getTime(), coverageStart: '2026-11-01', coverageEndExclusive: '2026-12-01', entries: [allDay, timed] };

describe('names-and-dates-only dated calendar checks', () => {
  it('explicitly labels a checked schedule as non-live, not a staffing confirmation', () => {
    const value = checkedTimeOffCalendar(snapshot, now);
    expect(value.status).toBe('checked_snapshot');
    expect(value.message).toContain('automatic refresh is not connected');
    if (value.status !== 'checked_snapshot') throw new Error('Expected snapshot');
    expect(value.entries).toEqual(snapshot.entries);
    expect(value.stale).toBe(false);
    expect(value.checkedAt).toBe(now.getTime());
  });
  it('reconstructs a strict allowlist even if a future source has private extra fields', () => {
    const value = checkedTimeOffCalendar({ ...snapshot, entries: [{ ...allDay, title: 'Fictional private title', description: 'Fictional reason', attendeeEmail: 'private@example.invalid', htmlLink: 'https://example.invalid/meeting', sourceId: 'private-id' } as TimeOffEntry] }, now);
    expect(value.status).toBe('checked_snapshot');
    if (value.status !== 'checked_snapshot') throw new Error('Expected snapshot');
    expect(value.entries).toEqual([allDay]);
    expect(JSON.stringify(value)).not.toMatch(/Fictional private|Fictional reason|private@example|private-id|example.invalid/);
  });
  it('keeps saved dates but marks a stale check so absence of later entries never implies availability', () => {
    const value = checkedTimeOffCalendar(snapshot, new Date(now.getTime() + TIME_OFF_SNAPSHOT_MAX_AGE_MS + 1));
    expect(value.status).toBe('checked_snapshot');
    if (value.status !== 'checked_snapshot') throw new Error('Expected snapshot');
    expect(value.stale).toBe(true);
    expect(value.entries).toHaveLength(2);
    expect(value.message).toContain('not live coverage');
  });
  it('fails closed on future check times, invalid date ranges or malformed identity', () => {
    for (const change of [{ checkedAt: now.getTime() + 1 }, { coverageStart: '2026-02-30' }, { coverageEndExclusive: '2026-10-01' }, { entries: [{ ...allDay, name: '' }] }, { entries: [{ ...timed, endsAt: timed.startsAt }] }, { entries: [{ ...allDay, endDateExclusive: '2026-11-02' }] }]) {
      const value = checkedTimeOffCalendar({ ...snapshot, ...change } as CheckedTimeOffSnapshot, now);
      expect(value.status).toBe('unavailable');
      expect(value.message).toContain('does not mean nobody is away');
      expect(value).not.toHaveProperty('entries');
    }
  });
  it('does not move civil all-day dates into the previous day in western time zones', () => {
    const expected = { dateKey: '2026-11-03', dateLabel: 'Nov 3, 2026', timeLabel: 'All day' };
    expect(timeOffEntryLabel(allDay, 'America/Phoenix')).toEqual(expected);
    expect(timeOffEntryLabel(allDay, 'Asia/Tokyo')).toEqual(expected);
  });
  it('uses an exclusive all-day end, including the year boundary', () => {
    expect(timeOffEntryLabel({ ...allDay, startDate: '2026-12-31', endDateExclusive: '2027-01-01' })).toEqual({ dateKey: '2026-12-31', dateLabel: 'Dec 31, 2026', timeLabel: 'All day' });
    expect(timeOffEntryLabel({ ...allDay, endDateExclusive: '2026-11-06' }).dateLabel).toBe('Nov 3, 2026 – Nov 5, 2026');
  });
  it('converts actual instants to the viewer timezone rather than reinterpreting wall-clock times', () => {
    expect(timeOffEntryLabel(timed, 'America/Phoenix').timeLabel).toBe('8:00 AM MST – 12:00 PM MST');
    expect(timeOffEntryLabel(timed, 'America/New_York').timeLabel).toBe('10:00 AM EST – 2:00 PM EST');
    expect(timeOffEntryLabel(timed, 'America/Phoenix').dateKey).toBe('2026-11-05');
  });
});
