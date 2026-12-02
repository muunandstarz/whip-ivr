/** The owner-confirmed calendar. This public navigation URL is not an ICS feed or credential. */
export const TIME_OFF_CALENDAR_ID = 'c_680f6a3770cafa5d514569846a883f6e3c93125847618a402c6197b594c0185a@group.calendar.google.com';
export const TIME_OFF_CALENDAR_URL = 'https://calendar.google.com/calendar/u/2?cid=Y182ODBmNmEzNzcwY2FmYTVkNTE0NTY5ODQ2YTg4M2Y2ZTNjOTMxMjU4NDc2MThhNDAyYzYxOTdiNTk0YzAxODVhQGdyb3VwLmNhbGVuZGFyLmdvb2dsZS5jb20';

/**
 * Fail closed: the live schedule is inaccessible. An empty list must never mean
 * nobody is away. Do not import private titles, descriptions, or absence reasons.
 * A future connected adapter must provide exact handler identity matching,
 * confirmed team mapping and complete timezone/recurrence/cancellation handling
 * before it can report coverage, prioritizing the viewer's own confirmed team.
 */
export function unavailableTimeOffCalendar() {
  return {
    status: 'unavailable' as const,
    calendarUrl: TIME_OFF_CALENDAR_URL,
    message: 'Live time-off schedule is unavailable in Claims Desk. Open the team calendar to check coverage; this does not mean nobody is away.',
    privacyNote: 'Coverage only: name, date and OOO. Do not post medical or private absence reasons.',
  };
}
