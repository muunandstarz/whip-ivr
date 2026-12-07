import { TRPCError } from '@trpc/server';
import { and, desc, eq, gte, isNull, lte, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { dashboardAnnouncementAutomation, dashboardAnnouncements, handlers, userBirthdayPreferences, users, type User } from '../../drizzle/schema.js';
import { getDb } from '../db.js';
import { adminProcedure, protectedProcedure, router } from '../_core/trpc.js';
import { featureAnnouncementWindow, dailyMessage, summarizeBirthdays, isBirthdayToday, isValidBirthdayMonthDay } from '../announcementsAutomation.js';
import { TEAM_RELEASE_NOTES } from '../../shared/teamReleaseNotes.js';
import { buildTeamUpdates, isTeamUpdatePublicationCurrent, safeDashboardUpdateHref } from '../../shared/teamUpdates.js';
import { companyDateAtTime, companyDateKey, companyHolidaySummary, newHireWelcomes } from '../../shared/companyCalendar.js';
import { previousCompanyBusinessDate } from '../../shared/companyBusinessTime.js';
import { dashboardTimeOffCalendar } from '../timeOffCalendarSnapshot.js';
import { isTeamMvpCurrent } from '../../shared/teamMvp.js';

const dashboardViewerInput = z.object({
  /** Keeps React Query's cache separate when an admin changes Handler View. */
  previewHandlerId: z.number().int().positive().nullable().optional(),
}).optional();

type AnnouncementViewer = {
  userId: number | null;
  name: string;
  isHandlerPreview: boolean;
};

/**
 * Handler View scopes personal dashboard behavior by the impersonated handler
 * while retaining the admin's authorization. Announcements are team-wide, but
 * the greeting and birthday-prompt state must match the handler being previewed.
 */
async function resolveAnnouncementViewer(user: User): Promise<AnnouncementViewer> {
  if (user.role !== 'admin' || !user.handlerProfileId) {
    return { userId: user.id, name: user.name?.trim() || 'team', isHandlerPreview: false };
  }
  const db = await getDb();
  if (!db) throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database unavailable' });
  const handler = await db.select({ name: handlers.name, email: handlers.email })
    .from(handlers).where(eq(handlers.id, user.handlerProfileId)).limit(1);
  const handlerName = handler[0]?.name?.trim() || 'handler';
  const handlerEmail = handler[0]?.email?.trim().toLowerCase();
  if (!handlerEmail) return { userId: null, name: handlerName, isHandlerPreview: true };
  const linkedUser = await db.select({ id: users.id, name: users.name }).from(users)
    .where(sql`LOWER(${users.email}) = ${handlerEmail}`).limit(2);
  // Never identify a birthday by name or fall back to the admin in preview.
  const linked = linkedUser.length === 1 ? linkedUser[0] : null;
  return {
    userId: linked?.id ?? null,
    name: linked?.name?.trim() || handlerName,
    isHandlerPreview: true,
  };
}

const announcementInput = z.object({
  id: z.number().int().positive().optional(),
  title: z.string().trim().min(2).max(180),
  message: z.string().trim().min(2).max(4000),
  kind: z.enum(['feature', 'message']),
  category: z.enum(['whats_new', 'birthday', 'holiday', 'new_hire', 'mvp', 'daily']).optional(),
  actionLabel: z.string().trim().max(80).nullable().optional(),
  actionHref: z.string().trim().max(512).nullable().optional().refine(value => !value || safeDashboardUpdateHref(value) !== null, 'Use a dashboard page link beginning with /.'),
  isActive: z.boolean().default(true),
  startsAt: z.date().nullable().optional(),
  endsAt: z.date().nullable().optional(),
});

const announcementAdminProcedure = adminProcedure.use(({ ctx, next }) => {
  if (ctx.req.headers['x-impersonate-handler-id']) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'Exit Handler View to manage team announcements.' });
  }
  return next();
});

export const announcementsRouter = router({
  getDashboardMessage: protectedProcedure.input(dashboardViewerInput).query(async ({ ctx }) => {
    const db = await getDb();
    if (!db) throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database unavailable' });
    const viewer = await resolveAnnouncementViewer(ctx.user);
    const now = new Date();
    const weeklyStart = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    // Midnight is deliberately conservative: exact wall-time expiry is checked
    // below, and weekend/holiday publications can fall between business dates.
    const featureReadStart = companyDateAtTime(previousCompanyBusinessDate(previousCompanyBusinessDate(companyDateKey(now))), 0);
    const activeRows = await db.select().from(dashboardAnnouncements).where(and(
      eq(dashboardAnnouncements.isActive, true),
      or(isNull(dashboardAnnouncements.startsAt), lte(dashboardAnnouncements.startsAt, now)),
      or(
        // Feature endsAt may still contain the old 48-hour policy. Read original
        // publication times, then calculate the shared expiry without DB writes.
        and(
          eq(dashboardAnnouncements.kind, 'feature'),
          or(
            gte(dashboardAnnouncements.startsAt, featureReadStart),
            and(isNull(dashboardAnnouncements.startsAt), gte(dashboardAnnouncements.createdAt, featureReadStart)),
          ),
        ),
        and(
          eq(dashboardAnnouncements.kind, 'message'),
          or(isNull(dashboardAnnouncements.endsAt), gte(dashboardAnnouncements.endsAt, now)),
          or(
            eq(dashboardAnnouncements.isAutomated, true),
            gte(dashboardAnnouncements.startsAt, weeklyStart),
            and(isNull(dashboardAnnouncements.startsAt), gte(dashboardAnnouncements.createdAt, weeklyStart)),
          ),
        ),
      ),
    )).orderBy(desc(dashboardAnnouncements.updatedAt), desc(dashboardAnnouncements.id));
    const active = activeRows.filter(item => item.isActive && (item.kind !== 'feature'
      || isTeamUpdatePublicationCurrent((item.startsAt ?? item.createdAt).getTime(), now))
      && (item.category !== 'mvp' || isTeamMvpCurrent(item, now)))
      .map(item => {
        const actionHref = safeDashboardUpdateHref(item.actionHref);
        return {
          ...item,
          actionHref,
          actionLabel: actionHref ? item.actionLabel?.trim() || null : null,
          // A persisted daily row must not override the shared 06:00 rotation.
          ...(item.isAutomated && item.kind === 'message' ? { message: dailyMessage(now) } : {}),
        };
      });
    // Compatibility field only: exactly the current feature feed, never a
    // second, longer-lived weekly recap.
    const weeklyUpdates = active.filter(item => item.kind === 'feature');
    const teamUpdates = buildTeamUpdates(TEAM_RELEASE_NOTES, weeklyUpdates, now);
    // New-feature messages take precedence over the automated daily message. A manual
    // non-feature message is next; the persisted daily entry is the final fallback.
    const announcement = active.find((item) => item.kind === 'feature')
      ?? active.find((item) => !item.isAutomated)
      ?? active[0]
      ?? null;
    const preferences = await db.select({
      userId: userBirthdayPreferences.userId,
      name: users.name,
      birthMonth: userBirthdayPreferences.birthMonth,
      birthDay: userBirthdayPreferences.birthDay,
      isOptedIn: userBirthdayPreferences.isOptedIn,
    }).from(userBirthdayPreferences)
      .innerJoin(users, eq(userBirthdayPreferences.userId, users.id));
    const birthdays = summarizeBirthdays(preferences, now);
    return {
      announcement,
      weeklyUpdates,
      teamUpdates,
      activeAnnouncements: active.filter(item => !item.isAutomated),
      fallback: { title: 'Good morning, team', message: dailyMessage(now) },
      birthdayNames: birthdays.todayBirthdays,
      upcomingBirthdays: birthdays.upcomingBirthdays,
      companyHolidays: companyHolidaySummary(now),
      plannedTimeOff: dashboardTimeOffCalendar(now),
      newHireWelcomes: newHireWelcomes(now),
      viewer: {
        name: viewer.name,
        isHandlerPreview: viewer.isHandlerPreview,
        isBirthday: viewer.userId !== null && isBirthdayToday(preferences.find(item => item.userId === viewer.userId), now),
      },
    };
  }),

  getBirthdayPreference: protectedProcedure.input(dashboardViewerInput).query(async ({ ctx }) => {
    const db = await getDb();
    if (!db) throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database unavailable' });
    const viewer = await resolveAnnouncementViewer(ctx.user);
    const rows = viewer.userId === null ? [] : await db.select().from(userBirthdayPreferences).where(eq(userBirthdayPreferences.userId, viewer.userId)).limit(1);
    return { preference: rows[0] ?? null, viewer: { name: viewer.name, isHandlerPreview: viewer.isHandlerPreview } };
  }),

  setBirthdayPreference: protectedProcedure.input(z.object({
    isOptedIn: z.boolean(),
    birthMonth: z.number().int().min(1).max(12).nullable().optional(),
    birthDay: z.number().int().min(1).max(31).nullable().optional(),
  })).mutation(async ({ ctx, input }) => {
    if (ctx.req.headers['x-impersonate-handler-id'] || (ctx.user.role === 'admin' && ctx.user.handlerProfileId)) {
      throw new TRPCError({ code: 'FORBIDDEN', message: 'Exit Handler View to change birthday preferences.' });
    }
    const db = await getDb();
    if (!db) throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database unavailable' });
    if ((input.birthMonth != null || input.birthDay != null || input.isOptedIn) && !isValidBirthdayMonthDay(input.birthMonth, input.birthDay)) {
      throw new TRPCError({ code: 'BAD_REQUEST', message: 'Enter a valid birthday month and day (February 29 is allowed).' });
    }
    const values = {
      birthMonth: input.isOptedIn ? input.birthMonth ?? null : null,
      birthDay: input.isOptedIn ? input.birthDay ?? null : null,
      isOptedIn: input.isOptedIn,
    };
    const existing = await db.select({ id: userBirthdayPreferences.id }).from(userBirthdayPreferences)
      .where(eq(userBirthdayPreferences.userId, ctx.user.id)).limit(1);
    if (existing[0]) {
      await db.update(userBirthdayPreferences).set(values).where(eq(userBirthdayPreferences.id, existing[0].id));
    } else {
      await db.insert(userBirthdayPreferences).values({ userId: ctx.user.id, ...values });
    }
    return { ok: true };
  }),

  automationStatus: adminProcedure.query(async () => {
    const db = await getDb();
    if (!db) throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database unavailable' });
    const rows = await db.select().from(dashboardAnnouncementAutomation).limit(1);
    return rows[0] ?? null;
  }),

  list: announcementAdminProcedure.query(async () => {
    const db = await getDb();
    if (!db) throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database unavailable' });
    return db.select().from(dashboardAnnouncements).orderBy(desc(dashboardAnnouncements.updatedAt), desc(dashboardAnnouncements.id));
  }),

  save: announcementAdminProcedure.input(announcementInput).mutation(async ({ ctx, input }) => {
    const db = await getDb();
    if (!db) throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database unavailable' });
    const now = new Date();
    const existing = input.id ? (await db.select().from(dashboardAnnouncements)
      .where(eq(dashboardAnnouncements.id, input.id)).limit(1))[0] : null;
    if (input.id && !existing) throw new TRPCError({ code: 'NOT_FOUND', message: 'Announcement not found.' });
    // MySQL DATETIME may discard milliseconds. Starting one second in the past
    // keeps a newly published feature visible in the same request everywhere.
    const immediateStart = new Date(now.getTime() - 1_000);
    const publicationStart = existing ? existing.startsAt ?? existing.createdAt : input.startsAt ?? immediateStart;
    const featureWindow = input.kind === 'feature' ? featureAnnouncementWindow(publicationStart) : null;
    const startsAt = existing ? existing.startsAt : publicationStart;
    const routineEnd = new Date(publicationStart.getTime() + 7 * 24 * 60 * 60 * 1000);
    const requestedEnd = existing ? existing.endsAt : input.endsAt;
    const endsAt = featureWindow?.endsAt ?? (requestedEnd && requestedEnd < routineEnd ? requestedEnd : routineEnd);
    if (startsAt && endsAt && startsAt > endsAt) {
      throw new TRPCError({ code: 'BAD_REQUEST', message: 'End date must be after the start date.' });
    }
    const values = {
      title: input.title,
      message: input.message,
      kind: input.kind,
      ...(input.category ? { category: input.category } : {}),
      actionLabel: input.actionLabel || null,
      actionHref: input.actionHref || null,
      isActive: input.isActive,
      startsAt,
      endsAt,
      isAutomated: false,
      automatedForDate: null,
    };
    if (input.id) {
      await db.update(dashboardAnnouncements).set(values).where(eq(dashboardAnnouncements.id, input.id));
      return { id: input.id, endsAt };
    }
    const result = await db.insert(dashboardAnnouncements).values({ ...values, createdByUserId: ctx.user.id });
    return { id: Number(result[0].insertId), endsAt };
  }),

  archive: announcementAdminProcedure.input(z.object({ id: z.number().int().positive() })).mutation(async ({ input }) => {
    const db = await getDb();
    if (!db) throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'Database unavailable' });
    await db.update(dashboardAnnouncements).set({ isActive: false }).where(eq(dashboardAnnouncements.id, input.id));
    return { ok: true };
  }),
});
