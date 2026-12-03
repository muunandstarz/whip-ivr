import { companyDateAtTime, companyDateKey } from './companyCalendar.js';

/** Original encouragement written for the team; no external quote attribution. */
export const DAILY_ENCOURAGEMENT_MESSAGES = [
  'You do not have to do everything at once. One thoughtful step is a good place to begin.',
  'The care you bring to ordinary moments makes a real difference to the people around you.',
  'Give yourself room to learn today. Progress can be quiet and still be worth celebrating.',
  'You bring something valuable to this team, even on the days that ask a little more of you.',
  'A fresh day does not need a perfect start. Begin where you are, and let a small win build momentum.',
  'There is strength in asking for help, sharing what you know, and moving forward together.',
  'Take a breath and notice how far you have come. Your steady effort matters.',
  'You can meet today with kindness for yourself and patience for the people beside you.',
  'A little encouragement travels a long way. Offer some to a teammate, and save some for yourself.',
  'Not every good day is an easy one. Showing up with care is something to be proud of.',
  'Your perspective belongs here. There is room for your ideas, your questions, and your growth.',
  'Let today be a chance to make one thing a little better, not a demand to make everything perfect.',
  'Small moments of connection can brighten a whole day. You are part of what makes this team work.',
] as const;

function shiftDate(dateKey: string, days: number): string {
  const date = new Date(`${dateKey}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Each calendar-day message lasts from 06:00 Eastern until the next 06:00. */
export function dailyEncouragement(now: Date): { message: string; key: string; changesAt: number } {
  const today = companyDateKey(now);
  const todayChange = companyDateAtTime(today, 6).getTime();
  const key = now.getTime() < todayChange ? shiftDate(today, -1) : today;
  const dayNumber = Math.floor(Date.parse(`${key}T00:00:00Z`) / 86_400_000);
  const index = ((dayNumber % DAILY_ENCOURAGEMENT_MESSAGES.length) + DAILY_ENCOURAGEMENT_MESSAGES.length) % DAILY_ENCOURAGEMENT_MESSAGES.length;
  return {
    message: DAILY_ENCOURAGEMENT_MESSAGES[index],
    key,
    changesAt: companyDateAtTime(shiftDate(key, 1), 6).getTime(),
  };
}
