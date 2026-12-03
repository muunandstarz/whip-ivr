import { and, eq, lt } from 'drizzle-orm';
import { dashboardAnnouncements } from '../drizzle/schema.js';
import { getDb } from './db.js';
import { companyBusinessDaysAfter } from '../shared/companyBusinessTime.js';
import { DAILY_ENCOURAGEMENT_MESSAGES, dailyEncouragement } from '../shared/dailyEncouragement.js';

/** Backwards-compatible catalog export; the shared helper owns daily rotation. */
export const DAILY_MESSAGES = DAILY_ENCOURAGEMENT_MESSAGES;

const TEAM_TIME_ZONE = 'America/New_York';

function dateParts(now: Date, timeZone = TEAM_TIME_ZONE) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const pick = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return { year: pick('year'), month: pick('month'), day: pick('day') };
}

export function getTeamDateKey(now: Date) {
  const { year, month, day } = dateParts(now);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function dailyMessage(now: Date) {
  return dailyEncouragement(now).message;
}

export type BirthdayPreference = {
  name: string | null;
  birthMonth: number | null;
  birthDay: number | null;
  isOptedIn: boolean | null;
};

export type UpcomingBirthday = {
  name: string;
  daysAway: number;
  dateLabel: string;
};

/** Leap-year validation permits Feb 29, but never impossible civil dates. */
export function isValidBirthdayMonthDay(month: unknown, day: unknown): boolean {
  if (typeof month !== 'number' || typeof day !== 'number' || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (month < 1 || month > 12 || day < 1) return false;
  return day <= new Date(Date.UTC(2000, month, 0)).getUTCDate();
}

export function isBirthdayToday(preference: Omit<BirthdayPreference, 'name'> | undefined, now: Date): boolean {
  if (!preference?.isOptedIn || !isValidBirthdayMonthDay(preference.birthMonth, preference.birthDay)) return false;
  const today = dateParts(now);
  return preference.birthMonth === today.month && preference.birthDay === today.day;
}

export function summarizeBirthdays(preferences: BirthdayPreference[], now: Date) {
  const today = dateParts(now);
  const todayBirthdays: string[] = [];
  const upcoming: UpcomingBirthday[] = [];
  const localToday = Date.UTC(today.year, today.month - 1, today.day);

  for (const preference of preferences) {
    if (!preference.isOptedIn || !preference.name?.trim() || !isValidBirthdayMonthDay(preference.birthMonth, preference.birthDay)) continue;
    if (preference.birthMonth === today.month && preference.birthDay === today.day) {
      todayBirthdays.push(preference.name);
      continue;
    }

    // Search actual civil birthdays, skipping non-leap years for February 29.
    let nextBirthday = Number.POSITIVE_INFINITY;
    for (let year = today.year; year <= today.year + 8; year++) {
      const candidate = new Date(Date.UTC(year, preference.birthMonth! - 1, preference.birthDay!));
      if (candidate.getUTCMonth() + 1 !== preference.birthMonth || candidate.getUTCDate() !== preference.birthDay) continue;
      if (candidate.getTime() >= localToday) { nextBirthday = candidate.getTime(); break; }
    }
    const daysAway = Math.round((nextBirthday - localToday) / 86_400_000);
    if (daysAway >= 1 && daysAway <= 7) {
      upcoming.push({
        name: preference.name,
        daysAway,
        dateLabel: new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(nextBirthday)),
      });
    }
  }

  return {
    todayBirthdays: todayBirthdays.sort((a, b) => a.localeCompare(b)),
    upcomingBirthdays: upcoming.sort((a, b) => a.daysAway - b.daysAway || a.name.localeCompare(b.name)),
  };
}

/**
 * Creates at most one persisted morning message per Eastern calendar day.
 * The unique automated_for_date key and the pre-insert lookup make retries safe.
 */
export async function publishScheduledDailyAnnouncement(now = new Date()) {
  const db = await getDb();
  if (!db) throw new Error('Database unavailable');

  const dateKey = getTeamDateKey(now);
  await db.update(dashboardAnnouncements)
    .set({ isActive: false })
    .where(and(
      eq(dashboardAnnouncements.isAutomated, true),
      eq(dashboardAnnouncements.isActive, true),
      lt(dashboardAnnouncements.automatedForDate, dateKey),
    ));

  const existing = await db.select({ id: dashboardAnnouncements.id })
    .from(dashboardAnnouncements)
    .where(eq(dashboardAnnouncements.automatedForDate, dateKey))
    .limit(1);
  if (existing[0]) return { created: false, id: existing[0].id, dateKey };

  const result = await db.insert(dashboardAnnouncements).values({
    title: 'Good morning, team',
    message: dailyMessage(now),
    kind: 'message',
    isActive: true,
    startsAt: now,
    isAutomated: true,
    automatedForDate: dateKey,
  });
  return { created: true, id: Number(result[0].insertId), dateKey };
}

export function featureAnnouncementWindow(startsAt: Date) {
  return { startsAt, endsAt: companyBusinessDaysAfter(startsAt, 2) };
}
