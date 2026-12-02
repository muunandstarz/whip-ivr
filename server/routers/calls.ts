import { TRPCError } from "@trpc/server";
import { and, desc, eq, gte, inArray } from "drizzle-orm";
import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc";
import {
  getCallHistory,
  getCallHistoryAnalytics,
  getFullCallAnalytics,
  getCallerHistory,
  getExtensionCalls,
  getMissedCallBreakdown,
  getDb,
} from "../db";
import type { TrpcContext } from "../_core/context";
import { callHistory, handlers, intakeRecords } from "../../drizzle/schema";
import {
  collectClaimsDeskEvidence,
  normalizeClaimsDeskEvidence,
  resolveClaimsDeskScope,
} from "../claimsDeskMetrics";
import {
  getCallPerformanceDashboard,
  getCallPerformanceRecords,
  PERFORMANCE_TEAMS,
  normalizePerformanceAgent,
} from "../callPerformance";

// This guard precedes every legacy all-workspace read. A UI enabled flag is not
// authorization, and an admin's preview must not retain native-admin access.
const nativeLeadershipProcedure = protectedProcedure.use(({ ctx, next }) => {
  const user = ctx.user as typeof ctx.user & {
    impersonating?: boolean;
    isImpersonating?: boolean;
  };
  if (
    user.role !== "admin" ||
    Object.prototype.hasOwnProperty.call(
      ctx.req.headers,
      "x-impersonate-handler-id"
    ) ||
    user.impersonating ||
    user.isImpersonating
  )
    throw new TRPCError({
      code: "FORBIDDEN",
      message:
        "This legacy call view is native leadership only. Use your private Call Performance records.",
    });
  return next({ ctx });
});
const reportingInput = z.object({
  period: z
    .enum([
      "today",
      "week",
      "7d",
      "30d",
      "90d",
      "all",
      "month",
      "q1",
      "q2",
      "q3",
      "q4",
      "h1",
      "h2",
      "ytd",
    ])
    .default("month"),
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional(),
  year: z.number().int().min(1900).max(9998).optional(),
});
const reportingRecordsInput = reportingInput
  .extend({
    team: z
      .enum([
        "all",
        "Processors",
        "Subrogation",
        "Intake",
        "First Party",
        "Liability",
      ])
      .optional(),
    handler: z
      .enum(["all", ...PERFORMANCE_TEAMS.flatMap(team => team.members)] as [
        string,
        ...string[],
      ])
      .optional(),
    selection: z
      .enum(["calls", "answered", "unanswered", "business_inbound"])
      .default("calls"),
    cohort: z
      .enum(["selected", "comparison_current", "comparison_previous"])
      .default("selected"),
    offset: z.number().int().nonnegative().default(0),
    limit: z.number().int().min(1).max(100).default(5),
  })
  .strict();

function isNativeLeadership(ctx: TrpcContext) {
  return (
    ctx.user?.role === "admin" &&
    !Object.prototype.hasOwnProperty.call(
      ctx.req.headers,
      "x-impersonate-handler-id"
    )
  );
}
async function ownedHistory(ctx: TrpcContext, requestedId?: number) {
  const header = ctx.req.headers["x-impersonate-handler-id"];
  if (
    Object.prototype.hasOwnProperty.call(
      ctx.req.headers,
      "x-impersonate-handler-id"
    ) &&
    (typeof header !== "string" || !/^[1-9]\d*$/.test(header))
  )
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Invalid handler preview",
    });
  const db = await getDb();
  if (!db)
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Call records unavailable",
    });
  const roster = await db
    .select({
      id: handlers.id,
      name: handlers.name,
      aircallUserId: handlers.aircallUserId,
      active: handlers.active,
    })
    .from(handlers);
  const scope = resolveClaimsDeskScope(ctx.user!, header, requestedId, roster);
  const evidence = await collectClaimsDeskEvidence(scope);
  const normalized = normalizeClaimsDeskEvidence(evidence, new Date());
  return {
    db,
    scope,
    normalized,
    ids: normalized.records
      .filter(row => row.hasCall && row.callHandlerId === scope.handlerId)
      .map(row => row.callHistoryId!),
    intakeIds: normalized.records
      .filter(row => row.hasIntake && row.intakeHandlerId === scope.handlerId)
      .map(row => row.intakeId!),
  };
}

export const callsRouter = router({
  list: protectedProcedure
    .input(
      z.object({
        status: z.string().optional(),
        agentName: z.string().optional(),
        claimsRosterOnly: z.boolean().optional(),
        limit: z.number().int().min(1).max(200).default(100),
        offset: z.number().int().nonnegative().default(0),
      })
    )
    .query(async ({ input, ctx }) => {
      if (isNativeLeadership(ctx)) return getCallHistory(input);
      const owned = await ownedHistory(ctx);
      if (
        input.agentName &&
        !owned.normalized.groups.some(
          group =>
            group.id === owned.scope.handlerId &&
            group.aliases.some(
              alias =>
                normalizePerformanceAgent(alias) ===
                normalizePerformanceAgent(input.agentName)
            )
        )
      )
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Handler filter exceeds your allowed scope",
        });
      if (!owned.ids.length) return { calls: [], total: 0 };
      const rows = await owned.db
        .select()
        .from(callHistory)
        .where(
          and(
            inArray(callHistory.id, owned.ids),
            input.status
              ? eq(callHistory.status, input.status as any)
              : undefined
          )
        )
        .orderBy(desc(callHistory.startedAt));
      return {
        calls: rows.slice(input.offset, input.offset + input.limit),
        total: rows.length,
      };
    }),
  analytics: nativeLeadershipProcedure.query(() => getCallHistoryAnalytics()),
  fullAnalytics: nativeLeadershipProcedure.query(() => getFullCallAnalytics()),
  performanceDashboard: nativeLeadershipProcedure
    .input(reportingInput.strict())
    .query(({ input }) =>
      getCallPerformanceDashboard(
        input.period,
        input.month,
        new Date(),
        input.year
      )
    ),
  performanceRecords: nativeLeadershipProcedure
    .input(reportingRecordsInput)
    .query(({ input }) => getCallPerformanceRecords(input)),
  callerHistory: protectedProcedure
    .input(z.object({ phone: z.string().min(1).max(64) }))
    .query(async ({ input, ctx }) => {
      if (isNativeLeadership(ctx)) return getCallerHistory(input.phone);
      const owned = await ownedHistory(ctx);
      const authorized = owned.normalized.records.some(
        row =>
          row.callerPhone === input.phone &&
          (row.callHandlerId === owned.scope.handlerId ||
            row.intakeHandlerId === owned.scope.handlerId)
      );
      if (!authorized)
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Caller history is outside your allowed scope",
        });
      const calls = owned.ids.length
        ? await owned.db
            .select()
            .from(callHistory)
            .where(
              and(
                inArray(callHistory.id, owned.ids),
                eq(callHistory.callerPhone, input.phone)
              )
            )
            .orderBy(desc(callHistory.startedAt))
            .limit(100)
        : [];
      const intakes = owned.intakeIds.length
        ? await owned.db
            .select()
            .from(intakeRecords)
            .where(
              and(
                inArray(intakeRecords.id, owned.intakeIds),
                eq(intakeRecords.callerPhone, input.phone)
              )
            )
            .orderBy(desc(intakeRecords.createdAt))
            .limit(20)
        : [];
      // Global caller profiles aggregate other handlers' interactions. Never return them in private views.
      return { calls, profile: null, intakeRecords: intakes };
    }),
  missedBreakdown: nativeLeadershipProcedure
    .input(z.object({ yearMonth: z.string() }))
    .query(({ input }) => getMissedCallBreakdown(input.yearMonth)),
  // This older operational Intake tab remains available to handlers, but uses
  // canonical identity resolution (name/Aircall ID/confirmed aliases), not the
  // almost-always-null legacy handlerId column and never a client-chosen scope.
  extensionCalls: protectedProcedure
    .input(
      z.object({
        view: z
          .enum(["answered", "pending_callback"])
          .default("pending_callback"),
        handlerId: z.number().int().positive().optional(),
        limit: z.number().int().min(1).max(200).default(50),
        offset: z.number().int().nonnegative().default(0),
        dateFrom: z.date().optional(),
      })
    )
    .query(async ({ input, ctx }) => {
      if (isNativeLeadership(ctx) && input.handlerId === undefined)
        return getExtensionCalls(input);
      const { db, ids } = await ownedHistory(ctx, input.handlerId);
      if (!ids.length) return { calls: [], total: 0 };
      const since =
        input.dateFrom ??
        (() => {
          const date = new Date();
          date.setHours(0, 0, 0, 0);
          return date;
        })();
      const rows = await db
        .select()
        .from(callHistory)
        .where(
          and(
            inArray(callHistory.id, ids),
            eq(callHistory.direction, "inbound"),
            inArray(callHistory.callSource, ["ring_group", "extension"]),
            input.view === "answered"
              ? eq(callHistory.status, "answered")
              : inArray(callHistory.status, ["missed", "voicemail"]),
            gte(callHistory.startedAt, since)
          )
        )
        .orderBy(desc(callHistory.startedAt));
      return {
        calls: rows.slice(input.offset, input.offset + input.limit),
        total: rows.length,
      };
    }),
});
