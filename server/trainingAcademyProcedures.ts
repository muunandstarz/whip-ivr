import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { handlers, users } from "../drizzle/schema";
import { trainingAcademyRuns } from "../drizzle/trainingSchema";
import { ACADEMY_MODULES, ACADEMY_RUN_TTL_MS, getAcademyModule } from "../shared/trainingAcademy";
import type { TrpcContext } from "./_core/context";
import { protectedProcedure } from "./_core/trpc";
import { getDb } from "./db";
import { academyCompletionResult, academySummary, nextAcademySlide, requireAcademyRun, validateAcademyCompletion } from "./trainingAcademy";
import type { trainingTeamMatrix } from "./routers/training";
import { toolsSummary } from "./academyTools";

const previewField = z.number().int().positive().safe().nullable().optional();
const viewerInput = z.object({ previewHandlerId: previewField }).strict().optional();
const startInput = z.object({ moduleId: z.string().min(1).max(80), previewHandlerId: previewField }).strict();
const progressInput = z.object({ attemptId: z.string().uuid(), slide: z.number().int().positive().safe(), previewHandlerId: previewField }).strict();
const completeInput = z.object({ attemptId: z.string().uuid(), correct: z.number().int().nonnegative().safe(), total: z.number().int().nonnegative().safe(), previewHandlerId: previewField }).strict();
type Database = NonNullable<Awaited<ReturnType<typeof getDb>>>;
type Dependencies = {
  previewId: (ctx: TrpcContext, requested?: number | null) => number | null;
  database: () => Promise<Database>;
  trainingTeamMatrix: typeof trainingTeamMatrix;
};
const emailKey = (value: string | null) => value?.trim().toLowerCase() || null;

export function academyProcedures({ previewId, database, trainingTeamMatrix }: Dependencies) {
  const writable = (ctx: TrpcContext, requested?: number | null) => {
    if (previewId(ctx, requested) !== null) throw new TRPCError({ code: "FORBIDDEN", message: "Handler Preview is read-only. Exit Handler View to update your own training." });
  };
  return {
    academySummary: protectedProcedure.input(viewerInput).query(async ({ ctx, input }) => {
      const preview = previewId(ctx, input?.previewHandlerId);
      const db = await database();
      let userId: number | null = ctx.user.id;
      let name = ctx.user.name || "Your account";
      if (preview !== null) {
        const [handler] = await db.select().from(handlers).where(eq(handlers.id, preview)).limit(1);
        if (!handler?.active) throw new TRPCError({ code: "NOT_FOUND", message: "This active team member was not found." });
        name = handler.name;
        let linked = await db.select({ id: users.id }).from(users).where(eq(users.handlerProfileId, preview)).limit(2);
        if (!linked.length && emailKey(handler.email)) {
          const sameEmailHandlers = await db.select({ id: handlers.id }).from(handlers)
            .where(sql`LOWER(TRIM(${handlers.email})) = ${emailKey(handler.email)}`).limit(2);
          if (sameEmailHandlers.length === 1) linked = await db.select({ id: users.id }).from(users)
            .where(sql`${users.handlerProfileId} IS NULL AND LOWER(TRIM(${users.email})) = ${emailKey(handler.email)}`).limit(2);
        }
        if (linked.length > 1) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This member has multiple linked accounts. Review account links before previewing progress." });
        userId = linked[0]?.id ?? null;
      }
      const rows = userId === null ? [] : await db.select().from(trainingAcademyRuns).where(eq(trainingAcademyRuns.userId, userId));
      return {
        ...academySummary(rows),
        tools: toolsSummary(rows),
        viewer: { name, isPreview: preview !== null, accountLinked: userId !== null, canWrite: preview === null },
        canViewTeam: ctx.user.role === "admin" && preview === null,
      };
    }),
    academyTeam: protectedProcedure.input(viewerInput).query(async ({ ctx, input }) => {
      const preview = previewId(ctx, input?.previewHandlerId);
      if (ctx.user.role !== "admin" || preview !== null) throw new TRPCError({ code: "FORBIDDEN", message: "Exit Handler View. Team completion is available only to native admins." });
      const db = await database();
      const team = await db.select({ id: handlers.id, name: handlers.name, email: handlers.email, role: handlers.role, active: handlers.active }).from(handlers);
      const accounts = await db.select({ id: users.id, name: users.name, email: users.email, role: users.role, handlerProfileId: users.handlerProfileId }).from(users);
      const runs = await db.select().from(trainingAcademyRuns);
      // Reuse the EXACT legacy identity policy, never its self-reported completions.
      const identity = trainingTeamMatrix(team, accounts, []);
      return {
        total: ACADEMY_MODULES.length, modules: ACADEMY_MODULES, limitations: identity.limitations,
        tools: toolsSummary([]),
        members: identity.members.map(member => {
          const ownRuns = runs.filter(run => member.sourceUserIds.includes(run.userId));
          return { ...member, ...academySummary(ownRuns), tools: toolsSummary(ownRuns) };
        }),
      };
    }),
    startAcademyModule: protectedProcedure.input(startInput).mutation(async ({ ctx, input }) => {
      writable(ctx, input.previewHandlerId);
      const module = getAcademyModule(input.moduleId);
      if (!module) throw new TRPCError({ code: "BAD_REQUEST", message: "Unknown academy module." });
      const db = await database();
      const now = Date.now();
      const attemptId = randomUUID();
      await db.insert(trainingAcademyRuns).values({
        attemptId, userId: ctx.user.id, moduleId: module.id, version: module.version,
        slides: module.slides, quizTotal: module.quizTotal, slide: 0,
        startedAt: now, expiresAt: now + ACADEMY_RUN_TTL_MS, updatedAt: now,
      });
      return { attemptId, moduleId: module.id, slides: module.slides, quizTotal: module.quizTotal, version: module.version };
    }),
    reportAcademyProgress: protectedProcedure.input(progressInput).mutation(async ({ ctx, input }) => {
      writable(ctx, input.previewHandlerId);
      const db = await database();
      return db.transaction(async tx => {
        const scope = and(eq(trainingAcademyRuns.attemptId, input.attemptId), eq(trainingAcademyRuns.userId, ctx.user.id));
        const [run] = await tx.select().from(trainingAcademyRuns).where(scope).limit(1).for("update");
        requireAcademyRun(run, ctx.user.id, Date.now());
        const slide = nextAcademySlide(run, input.slide);
        if (slide > run.slide) await tx.update(trainingAcademyRuns).set({ slide, updatedAt: Date.now() }).where(scope);
        return { attemptId: run.attemptId, moduleId: run.moduleId, slide, slides: run.slides };
      });
    }),
    completeAcademyModule: protectedProcedure.input(completeInput).mutation(async ({ ctx, input }) => {
      writable(ctx, input.previewHandlerId);
      const db = await database();
      return db.transaction(async tx => {
        const scope = and(eq(trainingAcademyRuns.attemptId, input.attemptId), eq(trainingAcademyRuns.userId, ctx.user.id));
        const [run] = await tx.select().from(trainingAcademyRuns).where(scope).limit(1).for("update");
        const now = Date.now();
        requireAcademyRun(run, ctx.user.id, now);
        const passed = validateAcademyCompletion(run, input.correct, input.total);
        if (run.completedAt !== null) return academyCompletionResult(run);
        const state = { correct: input.correct, total: input.total, passed, completedAt: now, updatedAt: now };
        await tx.update(trainingAcademyRuns).set(state).where(scope);
        return academyCompletionResult({ ...run, ...state });
      });
    }),
  };
}
