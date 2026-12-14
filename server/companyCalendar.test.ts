import { describe, expect, it } from 'vitest';
import { COMPANY_HOLIDAYS_2026, companyDateAtTime, companyDateKey, companyHolidaySummary, newHireWelcomes, previousCompanyBusinessDate } from '../shared/companyCalendar';
import { TIME_OFF_CALENDAR_ID, TIME_OFF_CALENDAR_URL, unavailableTimeOffCalendar } from '../shared/timeOffCalendar';

describe('confirmed company calendar', () => {
  it('contains only the eight supplied holidays and three early closures, never inferred federal dates', () => {
    expect(COMPANY_HOLIDAYS_2026.filter(item => item.kind === 'holiday').map(item => item.date)).toEqual([
      '2026-01-01', '2026-05-25', '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-24', '2026-12-25',
    ]);
    expect(COMPANY_HOLIDAYS_2026.filter(item => item.kind === 'early_closure').map(item => item.date)).toEqual(['2026-07-02', '2026-11-25', '2026-12-31']);
    for (const item of COMPANY_HOLIDAYS_2026) expect(Object.keys(item).sort()).toEqual(['date', 'kind', 'name']);
  });
  it('uses Eastern dates and includes today and day 14, but excludes past and day 15', () => {
    expect(companyDateKey(new Date('2026-12-25T02:00:00Z'))).toBe('2026-12-24');
    expect(companyHolidaySummary(new Date('2026-12-25T02:00:00Z')).today).toBe('2026-12-24');
    expect(companyHolidaySummary(new Date('2026-12-02T17:00:00Z')).all).toEqual(COMPANY_HOLIDAYS_2026);
    expect(companyHolidaySummary(new Date('2026-12-10T17:00:00Z')).upcoming.map(item => item.date)).toEqual(['2026-12-24']);
    expect(companyHolidaySummary(new Date('2026-12-24T17:00:00Z')).upcoming.map(item => item.date)).toEqual(['2026-12-24', '2026-12-25', '2026-12-31']);
    expect(companyHolidaySummary(new Date('2026-12-26T17:00:00Z')).upcoming.map(item => item.date)).toEqual(['2026-12-31']);
  });
  it('never rolls the confirmed 2026 schedule forward to 2027 or invents early-closure hours', () => {
    const summary = companyHolidaySummary(new Date('2026-12-31T17:00:00Z'));
    expect(summary.upcoming.map(item => item.date)).toEqual(['2026-12-31']);
    expect(summary.earlyClosureNote).toContain('not been supplied');
    expect(summary.sourceNote).toContain('No 2027');
    expect(companyHolidaySummary(new Date('2027-01-01T17:00:00Z')).upcoming).toEqual([]);
  });
});

describe('confirmed new hires', () => {
  it('shows upcoming then exactly the first seven civil days of welcome, with no account identity or invented birthday', () => {
    const upcoming = newHireWelcomes(new Date('2026-12-02T17:00:00Z'));
    expect(upcoming).toEqual([
      { name: 'Tanasia Hall', role: 'Injury (PIP, UMBI, BI)', startDate: '2026-12-07', phase: 'upcoming', priority: false },
      { name: 'Monique Scott', role: 'Sr PD/Appraisal Specialist', startDate: '2026-12-07', phase: 'upcoming', priority: false },
    ]);
    for (const date of ['2026-12-07', '2026-12-13']) expect(newHireWelcomes(new Date(`${date}T17:00:00Z`)).map(item => item.phase)).toEqual(['first_week', 'first_week']);
    expect(newHireWelcomes(new Date('2026-12-14T17:00:00Z'))).toEqual([]);
    expect(newHireWelcomes(new Date('2026-11-22T17:00:00Z'))).toEqual([]);
    for (const item of upcoming) expect(Object.keys(item).sort()).toEqual(['name', 'phase', 'priority', 'role', 'startDate']);
  });
  it('promotes Monday Dec 7 welcomes from Friday Dec 4 through the start date in Eastern time', () => {
    expect(newHireWelcomes(new Date('2026-12-04T04:59:59.999Z')).every(item => item.priority === false)).toBe(true);
    for (const time of ['2026-12-04T05:00:00Z', '2026-12-04T11:00:00Z', '2026-12-05T17:00:00Z', '2026-12-06T17:00:00Z', '2026-12-08T04:59:59.999Z']) {
      expect(newHireWelcomes(new Date(time)).map(item => item.priority)).toEqual([true, true]);
    }
    expect(newHireWelcomes(new Date('2026-12-08T05:00:00Z')).map(item => ({ phase: item.phase, priority: item.priority }))).toEqual([
      { phase: 'first_week', priority: false }, { phase: 'first_week', priority: false },
    ]);
  });
  it('includes exactly fourteen days ahead and uses the Eastern start date across midnight', () => {
    expect(newHireWelcomes(new Date('2026-11-23T17:00:00Z')).map(item => item.phase)).toEqual(['upcoming', 'upcoming']);
    expect(newHireWelcomes(new Date('2026-12-07T04:59:59Z')).map(item => item.phase)).toEqual(['upcoming', 'upcoming']);
    expect(newHireWelcomes(new Date('2026-12-07T05:00:00Z')).map(item => item.phase)).toEqual(['first_week', 'first_week']);
    expect(newHireWelcomes(new Date('2026-12-14T04:59:59Z'))).toHaveLength(2);
    expect(newHireWelcomes(new Date('2026-12-14T05:00:00Z'))).toEqual([]);
  });
  it('adds only the exact confirmed Testny Woodard / Injury Specialist scalar entry', () => {
    const notices = newHireWelcomes(companyDateAtTime('2026-12-21', 0));
    expect(notices).toEqual([{ name: 'Testny Woodard', role: 'Injury Specialist', startDate: '2027-01-04', phase: 'upcoming', priority: false }]);
    expect(Object.keys(notices[0]).sort()).toEqual(['name', 'phase', 'priority', 'role', 'startDate']);
  });
  it.each([
    ['2026-12-21T04:59:59.999Z', null],
    ['2026-12-21T05:00:00.000Z', 'upcoming'],
    ['2027-01-04T04:59:59.999Z', 'upcoming'],
    ['2027-01-04T05:00:00.000Z', 'first_week'],
    ['2027-01-10T05:00:00.000Z', 'first_week'],
    ['2027-01-11T04:59:59.999Z', 'first_week'],
    ['2027-01-11T05:00:00.000Z', null],
  ])('keeps Testny’s exact Dec 21 / Jan 4 / Jan 10 / Jan 11 boundary at %s', (instant, phase) => {
    const notices = newHireWelcomes(new Date(instant));
    expect(notices.map(item => item.phase)).toEqual(phase ? [phase] : []);
  });
  it('promotes Testny from Jan 1 Eastern through Jan 4 without inventing a 2027 closure', () => {
    expect(previousCompanyBusinessDate('2027-01-04')).toBe('2027-01-01');
    expect(companyDateAtTime('2027-01-01', 0).toISOString()).toBe('2027-01-01T05:00:00.000Z');
    expect(newHireWelcomes(new Date('2027-01-01T04:59:59.999Z')).map(item => item.priority)).toEqual([false]);
    for (const instant of ['2027-01-01T05:00:00Z', '2027-01-02T17:00:00Z', '2027-01-03T17:00:00Z', '2027-01-05T04:59:59.999Z']) {
      expect(newHireWelcomes(new Date(instant)).map(item => item.priority)).toEqual([true]);
    }
    expect(newHireWelcomes(companyDateAtTime('2027-01-05', 0))).toEqual([{ name: 'Testny Woodard', role: 'Injury Specialist', startDate: '2027-01-04', phase: 'first_week', priority: false }]);
    expect(companyHolidaySummary(companyDateAtTime('2027-01-01', 12)).upcoming).toEqual([]);
    expect(companyHolidaySummary(companyDateAtTime('2027-01-01', 12)).sourceNote).toContain('No 2027 schedule has been supplied');
  });
  it('keeps confirmed full holidays excluded and early closures as preceding business dates', () => {
    expect(previousCompanyBusinessDate('2026-12-28')).toBe('2026-12-23');
    expect(previousCompanyBusinessDate('2027-01-01')).toBe('2026-12-31');
  });
});

describe('unavailable read-only time-off calendar', () => {
  it('links only the exact provided calendar and does not claim an empty schedule or expose private event data', () => {
    const response = unavailableTimeOffCalendar();
    expect(response.status).toBe('unavailable');
    expect(response.calendarUrl).toBe(TIME_OFF_CALENDAR_URL);
    expect(Buffer.from(new URL(response.calendarUrl).searchParams.get('cid')!, 'base64').toString()).toBe(TIME_OFF_CALENDAR_ID);
    expect(response.message).toContain('does not mean nobody is away');
    expect(Object.keys(response).sort()).toEqual(['calendarUrl', 'message', 'privacyNote', 'status']);
    expect(JSON.stringify(response)).not.toMatch(/BEGIN:VEVENT|SUMMARY:|DESCRIPTION:|icsUrl|access_token|secret-/);
  });
});
