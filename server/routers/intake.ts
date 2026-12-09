import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, like, or, sql } from "drizzle-orm";
import { z } from "zod";
import { callbackLogs, intakeRecords } from "../../drizzle/schema";
import { protectedProcedure, router } from "../_core/trpc";
import {
  createIntakeRecord,
  getIntakeAnalytics,
  resolveHandlerName,
} from "../db";
import { collectClaimsDeskEvidence } from "../claimsDeskMetrics";
import {
  callbackHistoryReporting,
  intakeReportingFields,
  intakeReportingIndex,
} from "../intakeReporting";
import {
  currentIntakeOwner,
  intakeAgeWhere,
  intakeNameKey,
  loadIntakeAccess,
  requireNativeIntakeAdmin,
  validateIntakeContext,
} from "../intakeAccess";
import type { TrpcContext } from "../_core/context";

const status = z.enum(["open", "closed", "escalated"]);
const callerType = z.enum([
  "carrier",
  "law_office",
  "medical_provider",
  "member",
  "claimant",
  "police",
  "unknown",
]);
const id = z.number().int().positive();
const filters = {
  handlerName: z.string().trim().min(1).max(128).optional(),
  handlerId: id.optional(),
  team: z.string().trim().min(1).max(64).optional(),
};
const editFields = {
  handlerName: z.string().trim().min(1).max(128).optional(),
  handlerId: id.optional(),
  callerName: z.string().optional(),
  callerOrg: z.string().optional(),
  whipClaimNumber: z.string().optional(),
  callerRefNumber: z.string().optional(),
  message: z.string().optional(),
  callbackPhone: z.string().optional(),
  callbackEmail: z.string().optional(),
  priority: z.enum(["normal", "high", "urgent"]).optional(),
  notes: z.string().optional(),
};
export const intakeListInput = z.object({
  search: z.string().optional(),
  status: status.optional(),
  callerType: z.string().optional(),
  ...filters,
  priority: z.string().optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
  limit: z.number().int().min(1).max(500).default(50),
  offset: z.number().int().nonnegative().default(0),
  sortBy: z.enum(["createdAt", "handlerName", "priority", "status"]).optional(),
  sortDir: z.enum(["asc", "desc"]).optional(),
  intakeSource: z.enum(["voicemail", "extension_missed"]).optional(),
  age: z.enum(["recent", "older", "all"]).optional(),
});

async function assignment(
  data: { handlerId?: number; handlerName?: string },
  access: Awaited<ReturnType<typeof loadIntakeAccess>>
) {
  if (data.handlerId === undefined && data.handlerName === undefined) return {};
  // Retain native-admin reassignment and prior first-name normalization, but
  // normalize only after authorization. No fuzzy name ever grants read access.
  const name =
    data.handlerName === undefined
      ? undefined
      : await resolveHandlerName(data.handlerName);
  const byName = name
    ? access.roster.find(h => intakeNameKey(h.name) === intakeNameKey(name))
    : undefined;
  const byId =
    data.handlerId === undefined
      ? undefined
      : access.roster.find(h => h.id === data.handlerId);
  if (
    (name && !byName) ||
    (data.handlerId !== undefined && !byId) ||
    (byId && byName && intakeNameKey(byId.name) !== intakeNameKey(byName.name))
  )
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Unknown or conflicting handler assignment",
    });
  const handler = byId ?? byName!;
  if (
    !access.nativeAdmin &&
    !access.scope.sourceHandlerIds.includes(handler.id)
  )
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Reassignment requires native admin access",
    });
  return { handlerName: handler.name, handlerId: handler.id };
}
async function ownedRecord(
  tx: any,
  access: Awaited<ReturnType<typeof loadIntakeAccess>>,
  recordId: number,
  lock = false
) {
  let query = tx
    .select()
    .from(intakeRecords)
    .where(and(eq(intakeRecords.id, recordId), access.where))
    .limit(1);
  if (lock) query = query.for("update");
  const [record] = await query;
  if (!record)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "Intake record not found",
    });
  return record as typeof intakeRecords.$inferSelect;
}

export const intakeRouter = router({
  cohortCounts: protectedProcedure
    .input(z.object(filters).strict())
    .query(async ({ ctx, input }) => {
      const access = await loadIntakeAccess(ctx, input);
      const now = new Date();
      // Card cohorts deliberately ignore table search/status filters. Reuse the
      // exact ownership and age predicates from list, without loading any rows
      // or callback/SLA evidence merely to report totals.
      const [counts] = await access.db
        .select({
          recent: sql<number>`COALESCE(SUM(CASE WHEN ${and(eq(intakeRecords.status, "open"), intakeAgeWhere("recent", now))} THEN 1 ELSE 0 END), 0)`,
          older: sql<number>`COALESCE(SUM(CASE WHEN ${intakeAgeWhere("older", now)} THEN 1 ELSE 0 END), 0)`,
        })
        .from(intakeRecords)
        .where(access.where);
      return {
        recent: Number(counts?.recent ?? 0),
        older: Number(counts?.older ?? 0),
      };
    }),
  list: protectedProcedure
    .input(intakeListInput)
    .query(async ({ ctx, input }) => {
      const access = await loadIntakeAccess(ctx, input);
      const conditions = [access.where, intakeAgeWhere(input.age, new Date())];
      if (input.status) conditions.push(eq(intakeRecords.status, input.status));
      if (input.callerType && input.callerType !== "all")
        conditions.push(eq(intakeRecords.callerType, input.callerType as any));
      if (input.priority)
        conditions.push(
          eq(
            intakeRecords.priority,
            input.priority as "normal" | "high" | "urgent"
          )
        );
      if (input.dateFrom)
        conditions.push(sql`${intakeRecords.createdAt} >= ${input.dateFrom}`);
      if (input.dateTo)
        conditions.push(
          sql`${intakeRecords.createdAt} < DATE_ADD(${input.dateTo}, INTERVAL 1 DAY)`
        );
      if (input.intakeSource === "voicemail")
        conditions.push(eq(intakeRecords.source, "voicemail"));
      if (input.intakeSource === "extension_missed")
        conditions.push(
          eq(intakeRecords.routingMethod, "extension"),
          sql`${intakeRecords.source} != 'voicemail'`
        );
      if (input.search)
        conditions.push(
          or(
            ...[
              intakeRecords.callerName,
              intakeRecords.callerOrg,
              intakeRecords.whipClaimNumber,
              intakeRecords.callerPhone,
              intakeRecords.handlerName,
            ].map(col => like(col, `%${input.search}%`))
          )
        );
      const where = and(...conditions);
      const col = {
        createdAt: intakeRecords.createdAt,
        handlerName: intakeRecords.handlerName,
        priority: intakeRecords.priority,
        status: intakeRecords.status,
      }[input.sortBy ?? "createdAt"];
      const [records, count] = await Promise.all([
        access.db
          .select()
          .from(intakeRecords)
          .where(where)
          .orderBy(
            input.sortDir === "asc" ? asc(col) : desc(col),
            desc(intakeRecords.id)
          )
          .limit(input.limit)
          .offset(input.offset),
        access.db
          .select({ count: sql<number>`count(*)` })
          .from(intakeRecords)
          .where(where),
      ]);
      const evidence = records.length
        ? await collectClaimsDeskEvidence(access.scope)
        : null;
      const index = evidence
        ? intakeReportingIndex(evidence, new Date())
        : new Map();
      return {
        records: records.map(row => ({
          ...row,
          ...intakeReportingFields(index.get(row.id)),
        })),
        total: Number(count[0]?.count ?? 0),
      };
    }),
  get: protectedProcedure
    .input(z.object({ id }))
    .query(async ({ ctx, input }) => {
      const access = await loadIntakeAccess(ctx);
      return ownedRecord(access.db, access, input.id);
    }),
  reassign: protectedProcedure
    .input(z.object({ id, handlerId: id, handlerName: z.string().trim().min(1).max(128) }).strict())
    .mutation(async ({ ctx, input }) => {
      // Intake handoffs are live writes, never an action on behalf of a view-as
      // identity. Reject previews before loading any record or directory data.
      if (validateIntakeContext(ctx).header !== undefined)
        throw new TRPCError({ code: "FORBIDDEN", message: "Handler preview is read-only. Exit view-as to reassign records." });
      const access = await loadIntakeAccess(ctx);
      if (!access.nativeAdmin && !access.roster.some(handler => handler.id === ctx.user.handlerProfileId && handler.active === true))
        throw new TRPCError({ code: "FORBIDDEN", message: "A current active linked handler profile is required" });
      return access.db.transaction(async tx => {
        const record = await ownedRecord(tx, access, input.id, true);
        const owner = currentIntakeOwner(record, access.roster);
        if (!access.nativeAdmin && (!owner || !owner.sourceHandlerIds.some(id => access.scope.sourceHandlerIds.includes(id))))
          throw new TRPCError({ code: "NOT_FOUND", message: "Intake record not found in your queue" });
        const target = access.roster.find(handler => handler.id === input.handlerId && handler.active === true);
        if (!target || target.name.trim() !== input.handlerName)
          throw new TRPCError({ code: "BAD_REQUEST", message: "Choose a current active handler and try again" });
        const assigned = { handlerId: target.id, handlerName: target.name };
        const targetOwner = currentIntakeOwner(assigned, access.roster);
        if (owner?.id !== targetOwner?.id)
          await tx.update(intakeRecords).set(assigned).where(and(eq(intakeRecords.id, input.id), access.where));
        return { success: true, intakeId: input.id, ...assigned, remainsInScope: access.nativeAdmin || Boolean(targetOwner?.sourceHandlerIds.some(id => access.scope.sourceHandlerIds.includes(id))) };
      });
    }),
  update: protectedProcedure
    .input(z.object({ id, status: status.optional(), ...editFields }))
    .mutation(async ({ ctx, input }) => {
      const access = await loadIntakeAccess(ctx);
      const { id: recordId, ...data } = input;
      await access.db.transaction(async tx => {
        const record = await ownedRecord(tx, access, recordId, true);
        const assigned = await assignment(data, access);
        // Own assignment fields may be echoed by legacy forms; only native admins
        // may actually change the canonical owner.
        if (
          !access.nativeAdmin &&
          Object.keys(assigned).length &&
          currentIntakeOwner(record, access.roster)?.id !==
            currentIntakeOwner(assigned as any, access.roster)?.id
        )
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Reassignment requires native admin access",
          });
        await tx
          .update(intakeRecords)
          .set({ ...data, ...assigned })
          .where(and(eq(intakeRecords.id, recordId), access.where));
      });
      return { success: true };
    }),
  create: protectedProcedure
    .input(
      z.object({
        callerPhone: z.string().optional(),
        callerType: callerType.default("unknown"),
        ...editFields,
      })
    )
    .mutation(async ({ ctx, input }) => {
      const access = await loadIntakeAccess(ctx);
      const assigned = await assignment(input, access);
      const own = access.roster.find(h => h.id === access.scope.handlerId);
      const scopeAssignment =
        !access.nativeAdmin && !Object.keys(assigned).length
          ? { handlerId: own!.id, handlerName: own!.name }
          : assigned;
      const recordId = await createIntakeRecord({
        ...input,
        ...scopeAssignment,
        priority: input.priority ?? "normal",
        source: "manual",
        status: "open",
      });
      return { id: recordId };
    }),
  analytics: protectedProcedure.query(({ ctx }) => {
    requireNativeIntakeAdmin(ctx);
    return getIntakeAnalytics();
  }),
});

export const handlerActionsRouter = router({
  calledBack: protectedProcedure
    .input(z.object({ intakeId: id, handlerName: z.string().optional() }))
    .mutation(async ({ ctx, input }) => {
      const access = await loadIntakeAccess(ctx);
      if (
        !access.nativeAdmin &&
        input.handlerName &&
        intakeNameKey(input.handlerName) !==
          intakeNameKey(access.scope.handlerName)
      )
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "Callback actor exceeds your allowed scope",
        });
      const handlerName = access.nativeAdmin
        ? input.handlerName
        : (access.scope.handlerName ?? undefined);
      const now = new Date();
      const note = `[Called back by ${handlerName ?? "handler"} on ${now.toLocaleString()}]`;
      await access.db.transaction(async tx => {
        await ownedRecord(tx, access, input.intakeId, true);
        await tx
          .update(intakeRecords)
          .set({
            status: "closed",
            callbackAt: now,
            callbackHandlerName: handlerName ?? null,
            notes: sql`CONCAT(COALESCE(${intakeRecords.notes}, ''), '\n', ${note})`,
            updatedAt: now,
          })
          .where(and(eq(intakeRecords.id, input.intakeId), access.where));
      });
      return { success: true };
    }),
});

export const callbacksRouter = router({
  log: protectedProcedure
    .input(
      z.object({
        intakeId: id,
        disposition: z.enum([
          "reached",
          "no_answer",
          "left_voicemail",
          "wrong_number",
          "busy",
          "emailed",
          "sent_sms",
        ]),
        notes: z.string().optional(),
        outcome: z
          .enum(["resolved", "escalated", "follow_up", "closed"])
          .optional(),
        closeRecord: z.boolean().optional(),
        newNotes: z.string().optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const access = await loadIntakeAccess(ctx);
      const handlerName = access.nativeAdmin
        ? (ctx.user.name ?? undefined)
        : (access.scope.handlerName ?? undefined);
      // Callback history and captured callbackAt retain legacy semantics, now atomic
      // with the scoped intake update. Archival never calls this pathway.
      const logId = await access.db.transaction(async tx => {
        await ownedRecord(tx, access, input.intakeId, true);
        const result = await tx
          .insert(callbackLogs)
          .values({
            intakeId: input.intakeId,
            handlerName,
            disposition: input.disposition,
            notes: input.notes,
            outcome: input.outcome ?? "follow_up",
          });
        const updates: Partial<typeof intakeRecords.$inferInsert> = {
          callbackAt: new Date(),
          callbackHandlerName: handlerName,
        };
        if (
          input.closeRecord ||
          input.outcome === "resolved" ||
          input.outcome === "closed"
        )
          updates.status = "closed";
        if (input.newNotes) updates.notes = input.newNotes;
        await tx
          .update(intakeRecords)
          .set(updates)
          .where(and(eq(intakeRecords.id, input.intakeId), access.where));
        return Number((result[0] as any).insertId);
      });
      return { success: true, logId };
    }),
  history: protectedProcedure
    .input(z.object({ intakeId: id }))
    .query(async ({ ctx, input }) => {
      const access = await loadIntakeAccess(ctx);
      await ownedRecord(access.db, access, input.intakeId);
      return access.db
        .select()
        .from(callbackLogs)
        .innerJoin(intakeRecords, eq(callbackLogs.intakeId, intakeRecords.id))
        .where(and(eq(callbackLogs.intakeId, input.intakeId), access.where))
        .orderBy(desc(callbackLogs.calledAt))
        .then(rows => rows.map(row => row.callback_logs));
    }),
  all: protectedProcedure
    .input(
      z.object({
        ...filters,
        disposition: z.string().optional(),
        limit: z.number().int().min(1).max(500).default(50),
        offset: z.number().int().nonnegative().default(0),
      })
    )
    .query(async ({ ctx, input }) => {
      const access = await loadIntakeAccess(ctx, input);
      // Scope history by the CURRENT intake assignment, never by a substring of
      // the callback actor name, so reassigned records and all attempts stay together.
      const where = and(
        access.where,
        input.disposition
          ? eq(callbackLogs.disposition, input.disposition as any)
          : undefined
      );
      const [rows, count] = await Promise.all([
        access.db
          .select({
            id: callbackLogs.id,
            intakeId: callbackLogs.intakeId,
            handlerName: callbackLogs.handlerName,
            calledAt: callbackLogs.calledAt,
            disposition: callbackLogs.disposition,
            outcome: callbackLogs.outcome,
            notes: callbackLogs.notes,
            callerName: intakeRecords.callerName,
            callerPhone: intakeRecords.callerPhone,
            callerOrg: intakeRecords.callerOrg,
            callerType: intakeRecords.callerType,
            status: intakeRecords.status,
            intakeCreatedAt: intakeRecords.createdAt,
          })
          .from(callbackLogs)
          .innerJoin(intakeRecords, eq(callbackLogs.intakeId, intakeRecords.id))
          .where(where)
          .orderBy(desc(callbackLogs.calledAt), desc(callbackLogs.id))
          .limit(input.limit)
          .offset(input.offset),
        access.db
          .select({ count: sql<number>`count(*)` })
          .from(callbackLogs)
          .innerJoin(intakeRecords, eq(callbackLogs.intakeId, intakeRecords.id))
          .where(where),
      ]);
      const evidence = rows.length
        ? await collectClaimsDeskEvidence(access.scope)
        : { handlers: [], calls: [], intakes: [], callbacks: [] };
      return {
        rows: callbackHistoryReporting(rows, evidence, new Date()),
        total: Number(count[0]?.count ?? 0),
      };
    }),
});
