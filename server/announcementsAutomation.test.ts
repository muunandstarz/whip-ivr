import { describe, expect, it } from 'vitest';
import { isBirthdayToday, isValidBirthdayMonthDay, summarizeBirthdays } from './announcementsAutomation';
const pref = (birthMonth: number, birthDay: number, name = 'Opted-in Person') => ({ name, birthMonth, birthDay, isOptedIn: true });

describe('birthday civil dates and privacy', () => {
  it.each([[2, 30], [2, 31], [4, 31], [6, 31], [0, 1], [13, 1], [1, 0], [1, 32], [1.5, 2], [1, 1.5], [null, null], [undefined, 1], ['2', 29]])('rejects invalid month/day %s/%s', (month, day) => {
    expect(isValidBirthdayMonthDay(month, day)).toBe(false);
  });
  it.each([[2, 29], [1, 31], [4, 30], [12, 31]])('accepts real month/day %s/%s, including February 29', (month, day) => {
    expect(isValidBirthdayMonthDay(month, day)).toBe(true);
  });
  it('never normalizes an impossible date or celebrates Feb 29 on March 1', () => {
    expect(summarizeBirthdays([pref(2, 30), pref(2, 29)], new Date('2027-02-27T17:00:00Z'))).toEqual({ todayBirthdays: [], upcomingBirthdays: [] });
    expect(summarizeBirthdays([pref(2, 29)], new Date('2027-03-01T17:00:00Z')).todayBirthdays).toEqual([]);
    expect(isBirthdayToday(pref(2, 29), new Date('2027-03-01T17:00:00Z'))).toBe(false);
    expect(summarizeBirthdays([pref(2, 29)], new Date('2028-02-27T17:00:00Z')).upcomingBirthdays).toEqual([{ name: 'Opted-in Person', daysAway: 2, dateLabel: 'Feb 29' }]);
  });
  it('includes today and the next seven days across the year boundary, not day eight', () => {
    const summary = summarizeBirthdays([pref(12, 28, 'Today'), pref(1, 4, 'Day Seven'), pref(1, 5, 'Day Eight'), { ...pref(12, 28, 'Private'), isOptedIn: false }], new Date('2026-12-28T17:00:00Z'));
    expect(summary).toEqual({ todayBirthdays: ['Today'], upcomingBirthdays: [{ name: 'Day Seven', daysAway: 7, dateLabel: 'Jan 4' }] });
  });
  it('requires an opted-in preference and the Eastern civil day for personal recognition', () => {
    expect(isBirthdayToday(undefined, new Date())).toBe(false);
    expect(isBirthdayToday({ ...pref(12, 24), isOptedIn: false }, new Date('2026-12-25T02:00:00Z'))).toBe(false);
    expect(isBirthdayToday(pref(12, 24), new Date('2026-12-25T02:00:00Z'))).toBe(true);
    expect(isBirthdayToday(pref(12, 25), new Date('2026-12-25T02:00:00Z'))).toBe(false);
  });
});
