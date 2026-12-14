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

const FULL_COMPANY_HOLIDAYS = new Set(COMPANY_HOLIDAYS_2026.filter(item => item.kind === 'holiday').map(item => item.date));
const wallTimeFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: COMPANY_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

function shiftCivilDate(dateKey: string, days: number): string {
  const date = new Date(`${dateKey}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== dateKey) {
    throw new RangeError('Expected a valid YYYY-MM-DD company date');
  }
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function isCompanyBusinessDate(dateKey: string): boolean {
  const weekday = new Date(`${dateKey}T00:00:00Z`).getUTCDay();
  return weekday >= 1 && weekday <= 5 && !FULL_COMPANY_HOLIDAYS.has(dateKey);
}

/** Convert an Eastern civil wall time to an instant, without assuming a fixed UTC offset. */
export function companyDateAtTime(dateKey: string, hour: number, minute = 0, second = 0, millisecond = 0): Date {
  shiftCivilDate(dateKey, 0); // Validate before interpreting the civil date.
  const desired = Date.parse(`${dateKey}T00:00:00Z`) + hour * 3_600_000 + minute * 60_000 + second * 1000;
  let instant = desired;
  for (let attempt = 0; attempt < 3; attempt++) {
    const parts = wallTimeFormatter.formatToParts(new Date(instant));
    const pick = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find(part => part.type === type)!.value);
    const actual = Date.UTC(pick('year'), pick('month') - 1, pick('day'), pick('hour'), pick('minute'), pick('second'));
    const adjustment = desired - actual;
    instant += adjustment;
    if (adjustment === 0) return new Date(instant + millisecond);
  }
  throw new RangeError('The requested Eastern wall time does not exist');
}

/** Mon–Fri, excluding only confirmed full holidays; early closures still count. */
export function companyBusinessDaysAfter(start: Date, count: number): Date {
  if (!Number.isFinite(start.getTime()) || !Number.isSafeInteger(count) || count < 0) {
    throw new RangeError('Expected a valid start and a non-negative integer business-day count');
  }
  if (count === 0) return new Date(start.getTime());
  let dateKey = companyDateKey(start);
  for (let remaining = count; remaining > 0;) {
    dateKey = shiftCivilDate(dateKey, 1);
    if (isCompanyBusinessDate(dateKey)) remaining--;
  }
  const parts = wallTimeFormatter.formatToParts(start);
  const pick = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find(part => part.type === type)!.value);
  return companyDateAtTime(dateKey, pick('hour'), pick('minute'), pick('second'), start.getUTCMilliseconds());
}

/** The strictly preceding company business date, not the preceding 24-hour period. */
export function previousCompanyBusinessDate(dateKey: string): string {
  let previous = shiftCivilDate(dateKey, -1);
  while (!isCompanyBusinessDate(previous)) previous = shiftCivilDate(previous, -1);
  return previous;
}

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
  /** Promoted from the preceding company business date through the start date. */
  priority?: boolean;
};
const CONFIRMED_NEW_HIRES = [
  { name: 'Tanasia Hall', role: 'Injury (PIP, UMBI, BI)', startDate: '2026-12-07' },
  { name: 'Monique Scott', role: 'Sr PD/Appraisal Specialist', startDate: '2026-12-07' },
  { name: 'Testny Woodard', role: 'Injury Specialist', startDate: '2027-01-04' },
] as const;

/** Informational welcome notices; account provisioning is managed separately. */
export function newHireWelcomes(now: Date): NewHireWelcome[] {
  const today = companyDateKey(now);
  return CONFIRMED_NEW_HIRES.flatMap(item => {
    const daysAway = civilDateDistance(today, item.startDate);
    if (daysAway > 14 || daysAway < -6) return [];
    const priority = today >= previousCompanyBusinessDate(item.startDate) && today <= item.startDate;
    return [{ ...item, phase: daysAway > 0 ? 'upcoming' as const : 'first_week' as const, priority }];
  });
}
