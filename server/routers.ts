import { z } from "zod";
import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, protectedProcedure, router } from "./_core/trpc";
import { classifyCallBatch, getUnclassifiedCount } from "./classifyCalls";
import { TRPCError } from "@trpc/server";
import { reportsRouter } from "./routers/reports";
import { lossIntakeRouter } from "./routers/lossIntake";
import { docgenRouter } from "./routers/docgen";
import { mailBotRouter } from "./routers/mailBot";
import { kbRouter } from "./routers/kb";
import { claimsWorkspaceRouter } from "./routers/claimsWorkspace";
import { announcementsRouter } from "./routers/announcements";
import { claimsQaRouter } from "./routers/claimsQa";
import { ticketsRouter } from "./routers/tickets";
import { klutchPoliciesRouter } from "./routers/klutchPolicies";
import { claimsDeskRouter } from "./routers/claimsDesk";
import { trainingRouter } from "./routers/training";
import { createClaimsDeskAskRouter } from "./routers/claimsDeskAsk";
import { auditedClaimsDeskAskDependencies } from "./claimsDeskAskReferences";
import { lossIntakeProcessorsRouter } from "./routers/lossIntakeProcessors";
import { getCallPerformanceDashboard } from "./callPerformance";
import { rentalHandoffRouter } from "./routers/rentalHandoff";
import { AGENT_EXTENSIONS, getHandlerExtension } from "./aircallExtensions";
import { createHeartbeatJob, deleteHeartbeatJob, listHeartbeatJobs } from "./_core/heartbeat";
import {
  MAILBOT_FEATURE_SETTING,
  MAILROOM_FEATURE_SETTING,
  mapMailFeatureControls,
} from "./mail/featureControls";
import {
  getIntakeRecords,
  getIntakeRecordById,
  updateIntakeRecord,
  createIntakeRecord,
  getIntakeAnalytics,
  getCallHistory,
  getCallHistoryAnalytics,
  getFullCallAnalytics,
  getCallerHistory,
  markCalledBack,
  getQaScores,
  getQaAgentSummary,
  getHandlers,
  getRepeatCallers,
  getHandlerScorecards,
  getAllScorecards,
  saveHandlerScorecard,
  getHandlerCallMetrics,
  listAllUsers,
  updateUserRole,
  deleteUser,
  linkUserToHandler,
  listPreAuthorizations,
  addPreAuthorization,
  removePreAuthorization,
  logCallback,
  getCallbackLogs,
  resolveHandlerName,
  getCallScripts,
  updateCallScript,
  getCallbackSLAMetrics,
  getCallbackCompletionStats,
  getCallbackLogAll,
  getCallbackSpeedMetrics,
  getOverdueCallbackDetails,
  get7DayIntakeTrend,
  getCallAnalyticsByMonth,
  getHandlerWeeklyStats,
  generateWeeklyQAReport,
  getScorecardsByWeek,
  deleteScorecardsByWeek,
  getQaWeeks,
  batchGenerateAllWeeks,
  getHandlerPerformanceDigest,
  getAllHandlerDigests,
  getExtensionCalls,
  getMissedCallBreakdown,
} from "./db";
import { getIntakeStatsByPeriod } from "./db";

const callerTypeEnum = z.enum([
  "carrier",
  "law_office",
  "medical_provider",
  "member",
  "claimant",
  "police",
  "unknown",
]);

const MAILROOM_HEARTBEAT_JOBS = [
  { name: "mail-warmup", cron: "0 * * * * *", path: "/api/scheduled/mailWarmup", description: "Keep the Mailroom callback service warm every minute" },
  { name: "mail-ingest-gmail", cron: "0 */5 * * * *", path: "/api/scheduled/mailIngestGmail", description: "Poll claims@ Gmail every 5 min" },
  { name: "mail-process", cron: "0 2/5 * * * *", path: "/api/scheduled/mailProcess", description: "Classify + assign new mail_items every 5 min" },
  { name: "mail-reminders", cron: "0 0 18 * * *", path: "/api/scheduled/mailReminders", description: "Send the ten oldest eligible overdue reminders once daily at 1:00 PM EST" },
] as const;

async function reconcileMailroomHeartbeat(enabled: boolean) {
  const sessionToken = "";
  const results: Record<string, string> = {};
  const expectedNames = new Set<string>(MAILROOM_HEARTBEAT_JOBS.map((job) => job.name));
  const existing = await listHeartbeatJobs(sessionToken);
  const existingByName = new Map(existing.jobs.filter((job) => expectedNames.has(job.name)).map((job) => [job.name, job]));

  if (!enabled) {
    for (const [name, job] of Array.from(existingByName.entries())) {
      await deleteHeartbeatJob(job.taskUid, sessionToken);
      results[name] = "paused";
    }
    return results;
  }

  for (const job of MAILROOM_HEARTBEAT_JOBS) {
    if (existingByName.has(job.name)) {
      results[job.name] = "already active";
      continue;
    }
    const created = await createHeartbeatJob(job, sessionToken);
    results[job.name] = created.taskUid;
  }
  return results;
}

export const appRouter = router({
  system: systemRouter,
  lossIntake: lossIntakeRouter,
  docgen: docgenRouter,
  mailBot: mailBotRouter,
  lou: louRouter,
  mail: mailRouter,
  kb: kbRouter,
  claimsWorkspace: claimsWorkspaceRouter,
  claimsQa: claimsQaRouter,
  tickets: ticketsRouter,
  klutchPolicies: klutchPoliciesRouter,
  rentalHandoff: rentalHandoffRouter,
  announcements: announcementsRouter,
  claimsDesk: claimsDeskRouter,
  claimsDeskAsk: createClaimsDeskAskRouter(auditedClaimsDeskAskDependencies),
  lossIntakeProcessors: lossIntakeProcessorsRouter,
  training: trainingRouter,
  auth: router({
    me: publicProcedure.query((opts) => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
    markOnboardingSeen: protectedProcedure.mutation(async ({ ctx }) => {
      const db = await import("./db").then((m) => m.getDb());
      if (db) {
        const { eq } = await import("drizzle-orm");
        const { users } = await import("../drizzle/schema");
        await db.update(users).set({ onboardingSeenAt: new Date() }).where(eq(users.id, ctx.user.id));
      }
      return { success: true } as const;
    }),
  }),

  // ─── Intake Records ────────────────────────────────────────────────────
  intake: router({
    list: protectedProcedure
      .input(
        z.object({
          search: z.string().optional(),
          status: z.enum(["open", "closed", "escalated"]).optional(),
          callerType: z.string().optional(),
          handlerName: z.string().optional(),
          priority: z.string().optional(),
          dateFrom: z.string().optional(),
          dateTo: z.string().optional(),
          limit: z.number().min(1).max(500).default(50),
          offset: z.number().min(0).default(0),
          sortBy: z.enum(["createdAt", "handlerName", "priority", "status"]).optional(),
          sortDir: z.enum(["asc", "desc"]).optional(),
          intakeSource: z.enum(["voicemail", "extension_missed"]).optional(),
        })
      )
      .query(async ({ input }) => {
        return getIntakeRecords(input);
      }),

    get: protectedProcedure
      .input(z.object({ id: z.number() }))
      .query(async ({ input }) => {
        return getIntakeRecordById(input.id);
      }),

    update: protectedProcedure
      .input(
        z.object({
          id: z.number(),
          status: z.enum(["open", "closed", "escalated"]).optional(),
          handlerName: z.string().optional(),
          handlerId: z.number().optional(),
          callerName: z.string().optional(),
          callerOrg: z.string().optional(),
          whipClaimNumber: z.string().optional(),
          callerRefNumber: z.string().optional(),
          message: z.string().optional(),
          callbackPhone: z.string().optional(),
          callbackEmail: z.string().optional(),
          priority: z.enum(["normal", "high", "urgent"]).optional(),
          notes: z.string().optional(),
        })
      )
      .mutation(async ({ input }) => {
        const { id, ...data } = input;
        // Normalize partial handler names (e.g. "Jayla" → "Jayla Bernard")
        if (data.handlerName) {
          data.handlerName = await resolveHandlerName(data.handlerName);
        }
        await updateIntakeRecord(id, data);
        return { success: true };
      }),
    create: protectedProcedure
      .input(
        z.object({
          callerPhone: z.string().optional(),
          callerType: callerTypeEnum.default("unknown"),
          callerName: z.string().optional(),
          callerOrg: z.string().optional(),
          whipClaimNumber: z.string().optional(),
          callerRefNumber: z.string().optional(),
          message: z.string().optional(),
          callbackPhone: z.string().optional(),
          callbackEmail: z.string().optional(),
          handlerName: z.string().optional(),
          handlerId: z.number().optional(),
          priority: z.enum(["normal", "high", "urgent"]).default("normal"),
          notes: z.string().optional(),
        })
      )
      .mutation(async ({ input }) => {
        // Normalize partial handler names (e.g. "Jayla" → "Jayla Bernard")
        const resolvedHandlerName = await resolveHandlerName(input.handlerName);
        const id = await createIntakeRecord({
          ...input,
          handlerName: resolvedHandlerName,
          source: "manual",
          status: "open",
        });
        return { id };
      }),

    analytics: protectedProcedure.query(async () => {
      return getIntakeAnalytics();
    }),
  }),

  // ─── Call History ──────────────────────────────────────────────────────
  calls: router({
    list: protectedProcedure
      .input(
        z.object({
          status: z.string().optional(),
          agentName: z.string().optional(),
          claimsRosterOnly: z.boolean().optional(),
          limit: z.number().min(1).max(200).default(100),
          offset: z.number().min(0).default(0),
        })
      )
      .query(async ({ input }) => {
        return getCallHistory(input);
      }),

    analytics: protectedProcedure.query(async () => {
      return getCallHistoryAnalytics();
    }),

    fullAnalytics: protectedProcedure.query(async () => {
      return getFullCallAnalytics();
    }),

    performanceDashboard: protectedProcedure
      .input(z.object({
        period: z.enum(["30d", "90d", "all", "month"]).default("90d"),
        month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
      }))
      .query(async ({ input }) => {
        return getCallPerformanceDashboard(input.period, input.month);
      }),

    callerHistory: protectedProcedure
      .input(z.object({ phone: z.string() }))
      .query(async ({ input }) => {
        return getCallerHistory(input.phone);
      }),

    extensionCalls: protectedProcedure
      .input(
        z.object({
          view: z.enum(["answered", "pending_callback"]).default("pending_callback"),
          handlerId: z.number().optional(),
          limit: z.number().min(1).max(200).default(50),
          offset: z.number().min(0).default(0),
          dateFrom: z.date().optional(),
        })
      )
      .query(async ({ input }) => {
        return getExtensionCalls(input);
      }),

    missedBreakdown: protectedProcedure
      .input(z.object({ yearMonth: z.string() }))
      .query(async ({ input }) => {
        return getMissedCallBreakdown(input.yearMonth);
      }),
  }),

  // ─── QA Scores ─────────────────────────────────────────────────────────
  qa: router({
    scores: protectedProcedure
      .input(
        z.object({
          agentName: z.string().optional(),
          limit: z.number().default(50),
        })
      )
      .query(async ({ input }) => {
        return getQaScores(input);
      }),

    agentSummary: protectedProcedure.query(async () => {
      return getQaAgentSummary();
    }),

    // ── Get scorecards for a specific week ──
    scorecardsByWeek: protectedProcedure
      .input(z.object({ weekOf: z.string() }))
      .query(async ({ input }) => {
        return getScorecardsByWeek(input.weekOf);
      }),

    // ── Get all weeks that have scorecards ──
    qaWeeks: protectedProcedure.query(async () => {
      return getQaWeeks();
    }),

    batchGenerateAllWeeks: protectedProcedure.mutation(async () => {
      return batchGenerateAllWeeks();
    }),

    // ── Scorecard push to handler profiles ──
    allScorecards: protectedProcedure.query(async () => {
      return getAllScorecards();
    }),

    handlerScorecards: protectedProcedure
      .input(z.object({ handlerId: z.number() }))
      .query(async ({ input }) => {
        return getHandlerScorecards(input.handlerId);
      }),

    saveScorecard: protectedProcedure
      .input(
        z.object({
          handlerId: z.number(),
          handlerName: z.string(),
          weekOf: z.string(), // "YYYY-MM-DD" (Monday of the week)
          greetingScore: z.number().min(1).max(10).optional(),
          holdManagementScore: z.number().min(1).max(10).optional(),
          resolutionScore: z.number().min(1).max(10).optional(),
          empathyScore: z.number().min(1).max(10).optional(),
          callControlScore: z.number().min(1).max(10).optional(),
          overallScore: z.number().min(1).max(10).optional(),
          strengths: z.string().optional(),
          improvements: z.string().optional(),
          managerComments: z.string().optional(),
        })
      )
      .mutation(async ({ input, ctx }) => {
        const id = await saveHandlerScorecard({
          ...input,
          submittedBy: ctx.user?.name ?? "Manager",
        });
        return { id, success: true };
      }),

    // ── Per-handler weekly stats (calls by category, overdues, answer rate, callback rate) ──
    handlerWeeklyStats: protectedProcedure
      .input(z.object({ weekStart: z.string() })) // "YYYY-MM-DD" Monday
      .query(async ({ input }) => {
        return getHandlerWeeklyStats(input.weekStart);
      }),

    // ── AI-generated QA report for a week (deletes existing before regenerating) ──
    generateReport: protectedProcedure
      .input(z.object({ weekStart: z.string() })) // "YYYY-MM-DD" Monday
      .mutation(async ({ input }) => {
        // Delete existing AI-generated scorecards for this week before regenerating
        await deleteScorecardsByWeek(input.weekStart);
        const results = await generateWeeklyQAReport(input.weekStart);
        // Persist each result as a scorecard
        const handlers = await getHandlers();
        for (const r of results) {
          const handler = handlers.find((h) =>
            h.name.toLowerCase().includes(r.handlerName.toLowerCase()) ||
            r.handlerName.toLowerCase().includes(h.name.toLowerCase())
          );
          if (handler) {
            await saveHandlerScorecard({
              handlerId: handler.id,
              handlerName: r.handlerName,
              weekOf: r.weekOf,
              greetingScore: r.greetingScore,
              holdManagementScore: r.holdManagementScore,
              resolutionScore: r.resolutionScore,
              empathyScore: r.empathyScore,
              callControlScore: r.callControlScore,
              overallScore: r.overallScore,
              strengths: r.strengths.join("\n"),
              improvements: r.improvements.join("\n"),
              submittedBy: "AI QA System",
            });
          }
        }
        return { results, count: results.length };
      }),

    // ── Bulk push all scorecards for a week to handler profiles ──
    // ── Handler performance digest (per-handler daily stats + AI coaching) ──
    handlerDigest: protectedProcedure
      .input(z.object({ handlerName: z.string() }))
      .query(async ({ input }) => {
        return getHandlerPerformanceDigest(input.handlerName);
      }),

    allHandlerDigests: protectedProcedure.query(async () => {
      return getAllHandlerDigests();
    }),

    bulkPushWeek: protectedProcedure
      .input(z.object({ weekOf: z.string() }))
      .mutation(async ({ input, ctx }) => {
        const scorecards = await getScorecardsByWeek(input.weekOf);
        const handlers = await getHandlers();
        let pushed = 0;
        for (const sc of scorecards) {
          const handler = handlers.find((h) =>
            h.name.toLowerCase() === (sc.handlerName ?? "").toLowerCase()
          );
          if (handler) {
            await saveHandlerScorecard({
              handlerId: handler.id,
              handlerName: sc.handlerName ?? "",
              weekOf: sc.weekOf,
              greetingScore: sc.greetingScore ?? undefined,
              holdManagementScore: sc.holdManagementScore ?? undefined,
              resolutionScore: sc.resolutionScore ?? undefined,
              empathyScore: sc.empathyScore ?? undefined,
              callControlScore: sc.callControlScore ?? undefined,
              overallScore: sc.overallScore ?? undefined,
              strengths: sc.strengths ?? undefined,
              improvements: sc.improvements ?? undefined,
              submittedBy: ctx.user?.name ?? "Manager",
            });
            pushed++;
          }
        }
        return { pushed };
      }),
  }),

  // ─── Handlers ──────────────────────────────────────────────────────────
  handlers: router({
    list: protectedProcedure.query(async () => {
      const activeHandlers = await getHandlers();
      // The extension is derived from the same Aircall user ID directory that
      // routes direct calls. It is display/contact metadata only; no phone or
      // Aircall operation is triggered by this query.
      return activeHandlers.map((handler) => ({
        ...handler,
        extension: (handler.aircallUserId ? AGENT_EXTENSIONS[handler.aircallUserId] : null) ?? getHandlerExtension(handler.name),
      }));
    }),
  }),

  // ─── Repeat Callers ────────────────────────────────────────────────────
  callers: router({
    repeats: protectedProcedure.query(async () => {
      return getRepeatCallers();
    }),
    history: protectedProcedure
      .input(z.object({ phone: z.string() }))
      .query(async ({ input }) => {
        return getCallerHistory(input.phone);
      }),
  }),

  // ─── Handler Metrics ──────────────────────────────────────────────────
  handlerMetrics: router({
    byName: protectedProcedure
      .input(z.object({ handlerName: z.string() }))
      .query(async ({ input }) => {
        return getHandlerCallMetrics(input.handlerName);
      }),
    callbackSLA: protectedProcedure
      .input(z.object({ handlerName: z.string().optional() }))
      .query(async ({ input }) => {
        return getCallbackSLAMetrics(input.handlerName);
      }),
    callbackStats: protectedProcedure
      .input(z.object({ handlerName: z.string().optional() }))
      .query(async ({ input }) => {
        return getCallbackCompletionStats(input.handlerName);
      }),
    callbackSpeed: protectedProcedure
      .input(z.object({ handlerName: z.string().optional() }))
      .query(async ({ input }) => {
        return getCallbackSpeedMetrics(input.handlerName);
      }),
    overdueDetails: protectedProcedure.query(async () => {
      return getOverdueCallbackDetails();
    }),
    intakeSummary: protectedProcedure.query(async () => {
      // Returns open and closed intake counts per handler
      const { getDb } = await import("./db");
      const { intakeRecords } = await import("../drizzle/schema");
      const { sql, count } = await import("drizzle-orm");
      const db = await getDb();
      if (!db) return [];
      const rows = await db
        .select({
          handlerName: intakeRecords.handlerName,
          status: intakeRecords.status,
          cnt: count(),
        })
        .from(intakeRecords)
        .groupBy(intakeRecords.handlerName, intakeRecords.status);

      // Pivot: handlerName -> { open, closed, escalated }
      const map: Record<string, { open: number; closed: number; escalated: number }> = {};
      for (const row of rows) {
        const name = row.handlerName ?? "Unassigned";
        if (!map[name]) map[name] = { open: 0, closed: 0, escalated: 0 };
        if (row.status === "open") map[name].open = Number(row.cnt);
        else if (row.status === "closed") map[name].closed = Number(row.cnt);
        else if (row.status === "escalated") map[name].escalated = Number(row.cnt);
      }
      return Object.entries(map).map(([handlerName, counts]) => ({ handlerName, ...counts }));
    }),
  }),

  // ─── Dashboard Extras ──────────────────────────────────────────────────────
  dashboard: router({
    intakeTrend7d: protectedProcedure.query(async () => {
      return get7DayIntakeTrend();
    }),
    callsByMonth: protectedProcedure
      .input(z.object({ yearMonth: z.string() }))
      .query(async ({ input }) => {
        return getCallAnalyticsByMonth(input.yearMonth);
      }),
    intakeStatsByPeriod: protectedProcedure
      .input(z.object({ yearMonth: z.string() }))
      .query(async ({ input }) => {
        return getIntakeStatsByPeriod(input.yearMonth);
      }),
  }),

  // ─── Batch Call Classification ────────────────────────────────────────
  classify: router({
    status: protectedProcedure.query(async () => {
      return getUnclassifiedCount();
    }),
    runBatch: protectedProcedure
      .input(z.object({ batchSize: z.number().min(1).max(50).default(10) }))
      .mutation(async ({ input }) => {
        return classifyCallBatch(input.batchSize);
      }),
  }),

  // ─── User Management (admin only) ──────────────────────────────────
  userManagement: router({
    list: protectedProcedure.query(async ({ ctx }) => {
      if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN" });
      return listAllUsers();
    }),
    updateRole: protectedProcedure
      .input(z.object({ userId: z.number(), role: z.enum(["user", "admin"]) }))
      .mutation(async ({ ctx, input }) => {
        if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN" });
        await updateUserRole(input.userId, input.role);
        return { success: true };
      }),
    remove: protectedProcedure
      .input(z.object({ userId: z.number() }))
      .mutation(async ({ ctx, input }) => {
        if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN" });
        await deleteUser(input.userId);
        return { success: true };
      }),
    linkToHandler: protectedProcedure
      .input(z.object({ userId: z.number(), handlerProfileId: z.number().nullable() }))
      .mutation(async ({ ctx, input }) => {
        if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN" });
        await linkUserToHandler(input.userId, input.handlerProfileId);
        return { success: true };
      }),
    // Pre-authorizations
    listPreAuths: protectedProcedure.query(async ({ ctx }) => {
      if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN" });
      return listPreAuthorizations();
    }),
    addPreAuth: protectedProcedure
      .input(z.object({
        email: z.string().email(),
        role: z.enum(["admin", "user"]),
        handlerProfileId: z.number().nullable().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN" });
        await addPreAuthorization(
          input.email,
          input.role,
          input.handlerProfileId ?? null,
          ctx.user.name ?? ctx.user.email ?? "admin"
        );
        return { success: true };
      }),
    removePreAuth: protectedProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ ctx, input }) => {
        if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN" });
        await removePreAuthorization(input.id);
        return { success: true };
      }),
  }),  // ─── Handler Actions ───────────────────────────────────────────────────────
  handlerActions: router({
    calledBack: protectedProcedure
      .input(z.object({ intakeId: z.number(), handlerName: z.string().optional() }))
      .mutation(async ({ input }) => {
        await markCalledBack(input.intakeId, input.handlerName);
        return { success: true };
      }),
  }),

  // ─── Callback Logs ───────────────────────────────────────────────────────
  callbacks: router({
    log: protectedProcedure
      .input(z.object({
        intakeId: z.number(),
        disposition: z.enum(["reached", "no_answer", "left_voicemail", "wrong_number", "busy", "emailed", "sent_sms"]),
        notes: z.string().optional(),
        outcome: z.enum(["resolved", "escalated", "follow_up", "closed"]).optional(),
        closeRecord: z.boolean().optional(),
        newNotes: z.string().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        const handlerName = ctx.user?.name ?? undefined;
        const logId = await logCallback({
          intakeId: input.intakeId,
          handlerName,
          disposition: input.disposition,
          notes: input.notes,
          outcome: input.outcome ?? "follow_up",
        });
        // Update the intake record
        const updates: Record<string, unknown> = {
          callbackAt: new Date(),
          callbackHandlerName: handlerName,
        };
        if (input.closeRecord || input.outcome === "resolved" || input.outcome === "closed") {
          updates.status = "closed";
        }
        if (input.newNotes) {
          updates.notes = input.newNotes;
        }
        await updateIntakeRecord(input.intakeId, updates as any);
        return { success: true, logId };
      }),
    history: protectedProcedure
      .input(z.object({ intakeId: z.number() }))
      .query(async ({ input }) => {
        return getCallbackLogs(input.intakeId);
      }),
    all: protectedProcedure
      .input(z.object({
        handlerName: z.string().optional(),
        disposition: z.string().optional(),
        limit: z.number().optional(),
        offset: z.number().optional(),
      }))
      .query(async ({ input }) => {
        return getCallbackLogAll(input);
      }),
  }),

  // ─── Settings (admin only) ────────────────────────────────────────────────

  // ─── Error Reports ────────────────────────────────────────────────────────
  errors: router({
    report: publicProcedure
      .input(z.object({
        message: z.string().max(2000),
        stack: z.string().max(10000).optional(),
        url: z.string().max(1024).optional(),
        route: z.string().max(512).optional(),
        userAgent: z.string().max(512).optional(),
        userId: z.number().optional(),
        userName: z.string().max(255).optional(),
        userEmail: z.string().max(320).optional(),
      }))
      .mutation(async ({ input }) => {
        try {
          const db = await import("./db").then((m) => m.getDb());
          if (!db) return { success: false };
          const { errorReports } = await import("../drizzle/schema");
          await db.insert(errorReports).values({
            message: input.message,
            stack: input.stack ?? null,
            url: input.url ?? null,
            route: input.route ?? null,
            userAgent: input.userAgent ?? null,
            userId: input.userId ?? null,
            userName: input.userName ?? null,
            userEmail: input.userEmail ?? null,
          });
          return { success: true };
        } catch {
          return { success: false };
        }
      }),
    list: protectedProcedure
      .input(z.object({
        includeResolved: z.boolean().default(false),
        limit: z.number().min(1).max(200).default(50),
        offset: z.number().min(0).default(0),
      }))
      .query(async ({ ctx, input }) => {
        if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN" });
        const db = await import("./db").then((m) => m.getDb());
        if (!db) return { rows: [], total: 0 };
        const { errorReports } = await import("../drizzle/schema");
        const { isNull, desc, sql } = await import("drizzle-orm");
        const where = input.includeResolved ? undefined : isNull(errorReports.resolvedAt);
        const [rows, countResult] = await Promise.all([
          db.select().from(errorReports)
            .where(where)
            .orderBy(desc(errorReports.createdAt))
            .limit(input.limit)
            .offset(input.offset),
          db.select({ count: sql<number>`count(*)` }).from(errorReports).where(where),
        ]);
        return { rows, total: Number(countResult[0]?.count ?? 0) };
      }),
    resolve: protectedProcedure
      .input(z.object({ id: z.number() }))
      .mutation(async ({ ctx, input }) => {
        if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN" });
        const db = await import("./db").then((m) => m.getDb());
        if (!db) return { success: false };
        const { errorReports } = await import("../drizzle/schema");
        const { eq } = await import("drizzle-orm");
        await db.update(errorReports)
          .set({ resolvedAt: new Date(), resolvedBy: ctx.user.name ?? ctx.user.email ?? "admin" })
          .where(eq(errorReports.id, input.id));
        return { success: true };
      }),
    unresolvedCount: protectedProcedure.query(async ({ ctx }) => {
      if (ctx.user.role !== "admin") return { count: 0 };
      const db = await import("./db").then((m) => m.getDb());
      if (!db) return { count: 0 };
      const { errorReports } = await import("../drizzle/schema");
      const { isNull, sql } = await import("drizzle-orm");
      const result = await db.select({ count: sql<number>`count(*)` })
        .from(errorReports)
        .where(isNull(errorReports.resolvedAt));
      return { count: Number(result[0]?.count ?? 0) };
    }),
  }),

  reports: reportsRouter,

  settings: router({
    getMailFeatureControls: protectedProcedure.query(async () => {
      const db = await import("./db").then((m) => m.getDb());
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
      const { mailSettings } = await import("../drizzle/schema");
      const rows = await db.select().from(mailSettings);
      return mapMailFeatureControls(rows);
    }),
    updateMailFeatureControls: protectedProcedure
      .input(z.object({
        mailroomEnabled: z.boolean().optional(),
        mailBotEnabled: z.boolean().optional(),
      }).refine((input) => input.mailroomEnabled !== undefined || input.mailBotEnabled !== undefined, {
        message: "Select at least one feature to update",
      }))
      .mutation(async ({ ctx, input }) => {
        if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN" });
        const db = await import("./db").then((m) => m.getDb());
        if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR" });
        const { mailSettings } = await import("../drizzle/schema");
        const updates = [
          input.mailroomEnabled === undefined ? null : { key: MAILROOM_FEATURE_SETTING, value: String(input.mailroomEnabled) },
          input.mailBotEnabled === undefined ? null : { key: MAILBOT_FEATURE_SETTING, value: String(input.mailBotEnabled) },
        ].filter(Boolean) as Array<{ key: string; value: string }>;
        for (const update of updates) {
          await db.insert(mailSettings).values(update).onDuplicateKeyUpdate({ set: { value: update.value } });
        }

        let scheduleResults: Record<string, string> | undefined;
        if (input.mailroomEnabled !== undefined) {
          try {
            scheduleResults = await reconcileMailroomHeartbeat(input.mailroomEnabled);
          } catch (error) {
            scheduleResults = { scheduler: error instanceof Error ? error.message : String(error) };
          }
        }

        const rows = await db.select().from(mailSettings);
        return { ...mapMailFeatureControls(rows), scheduleResults };
      }),
    getCallScripts: protectedProcedure.query(async () => {
      return getCallScripts();
    }),
    updateCallScript: protectedProcedure
      .input(z.object({
        callerType: z.string(),
        script: z.string().min(1),
        label: z.string().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN" });
        await updateCallScript(input.callerType, input.script, ctx.user.name ?? undefined, input.label);
        return { success: true };
      }),
  }),
});
export type AppRouter = typeof appRouter;
import { louRouter } from "./routers/lou";
import { mailRouter } from "./routers/mail";
