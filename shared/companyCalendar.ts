/** Company calendar dates are civil dates in the team's Eastern time zone. */
export const COMPANY_TIME_ZONE = 'America/New_York';
const DAY_MS = 86_400_000;

export function companyDateKey(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: COMPANY_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** UTC is used only for arithmetic on civil-date keys, never as an event time. */
export function civilDateDistance(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

export function companyDateLabel(date: string): string {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
}

export type CompanyHoliday = { date: string; name: string; kind: 'holiday' | 'early_closure' };

/** Authoritative owner-supplied 2026 company schedule. Do not infer other years. */
export const COMPANY_HOLIDAYS_2026: readonly CompanyHoliday[] = [
  { date: '2026-01-01', name: 'New Year’s Day', kind: 'holiday' },
  { date: '2026-05-25', name: 'Memorial Day', kind: 'holiday' },
  { date: '2026-06-19', name: 'Juneteenth', kind: 'holiday' },
  { date: '2026-07-02', name: 'Early closure', kind: 'early_closure' },
  { date: '2026-07-03', name: 'Independence Day (observed)', kind: 'holiday' },
  { date: '2026-09-07', name: 'Labor Day', kind: 'holiday' },
  { date: '2026-11-25', name: 'Early closure', kind: 'early_closure' },
  { date: '2026-11-26', name: 'Thanksgiving', kind: 'holiday' },
  { date: '2026-12-24', name: 'Christmas Eve', kind: 'holiday' },
  { date: '2026-12-25', name: 'Christmas Day', kind: 'holiday' },
  { date: '2026-12-31', name: 'Early closure', kind: 'early_closure' },
];

export function companyHolidaySummary(now: Date) {
  const today = companyDateKey(now);
  return {
    year: 2026 as const,
    today,
    windowDays: 14 as const,
    upcoming: COMPANY_HOLIDAYS_2026.filter(item => {
      const daysAway = civilDateDistance(today, item.date);
      return daysAway >= 0 && daysAway <= 14;
    }),
    all: COMPANY_HOLIDAYS_2026,
    // No hours were supplied for any of the three early-closure dates.
    earlyClosureNote: 'Early closure times have not been supplied.',
    sourceNote: 'Confirmed 2026 company schedule. No 2027 schedule has been supplied.',
  };
}

export type NewHireWelcome = {
  name: string;
  role: string;
  startDate: string;
  phase: 'upcoming' | 'first_week';
};
const CONFIRMED_NEW_HIRES = [
  { name: 'Tanasia Brown', role: 'Injury Specialist', startDate: '2026-12-07' },
  { name: 'Monique Scott', role: 'Sr PD/Appraisal Specialist', startDate: '2026-12-07' },
] as const;

/** Informational notices only; these people are not provisioned as app users. */
export function newHireWelcomes(now: Date): NewHireWelcome[] {
  const today = companyDateKey(now);
  return CONFIRMED_NEW_HIRES.flatMap(item => {
    const daysAway = civilDateDistance(today, item.startDate);
    if (daysAway > 14 || daysAway < -6) return [];
    return [{ ...item, phase: daysAway > 0 ? 'upcoming' as const : 'first_week' as const }];
  });
}
