import { randomUUID } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { trainingAcademyRuns } from "../drizzle/trainingSchema";
import { ACADEMY_RUN_TTL_MS } from "../shared/trainingAcademy";
import { getToolModule, toolMediaReady, toolCoveredSeconds } from "../shared/academyToolsCatalog";
import { canAcknowledgeVideo, nextVideoProgress, requireToolRun, toolRunResult, videoState } from "./academyTools";
import type { TrpcContext } from "./_core/context";
import { protectedProcedure } from "./_core/trpc";
import type { getDb } from "./db";
const previewField = z.number().int().positive().safe().nullable().optional();
const runInput = z.object({ attemptId: z.string().uuid(), previewHandlerId: previewField }).strict();
export function toolsProcedures({ previewId, database }: {
  previewId: (ctx: TrpcContext, requested?: number | null) => number | null;
  database: () => Promise<NonNullable<Awaited<ReturnType<typeof getDb>>>>;
}) {
  const writable = (ctx: TrpcContext, requested?: number | null) => {
    if (previewId(ctx, requested) !== null) throw new TRPCError({ code: "FORBIDDEN", message: "Handler Preview is read-only. Exit Handler View to save your own video progress." });
  };
  return {
    startToolModule: protectedProcedure.input(z.object({ moduleId: z.string().min(1).max(80), previewHandlerId: previewField }).strict())
      .mutation(async ({ ctx, input }) => {
        writable(ctx, input.previewHandlerId);
        const module = getToolModule(input.moduleId);
        if (!module) throw new TRPCError({ code: "BAD_REQUEST", message: "Unknown Tools module." });
        if (!toolMediaReady(module)) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Approved media is not available yet." });
        const db = await database();
        // A reopen resumes only THIS account and revision, never another identity.
        const rows = await db.select().from(trainingAcademyRuns).where(and(eq(trainingAcademyRuns.userId, ctx.user.id), eq(trainingAcademyRuns.moduleId, module.id), eq(trainingAcademyRuns.version, module.version)));
        const current = rows.filter(row => row.slides === 0 && row.quizTotal === 0).sort((a, b) => b.startedAt - a.startedAt)[0];
        const now = Date.now();
        if (current && (current.completedAt !== null || current.expiresAt > now)) return toolRunResult(current);
        const attemptId = randomUUID();
        const inherited = videoState(current);
        const state = { attemptId, userId: ctx.user.id, moduleId: module.id, version: module.version, slides: 0, quizTotal: 0, slide: 0,
          correct: null, total: null, passed: null, videoProgress: { ...inherited, baselineCoveredSeconds: toolCoveredSeconds(inherited.ranges) }, startedAt: now, expiresAt: now + ACADEMY_RUN_TTL_MS, updatedAt: now, completedAt: null };
        await db.insert(trainingAcademyRuns).values(state);
        return toolRunResult(state);
      }),
    reportToolPlayback: protectedProcedure.input(runInput.extend({
      segment: z.tuple([z.number().finite().nonnegative(), z.number().finite().nonnegative()]).nullable(),
      position: z.number().finite().nonnegative(), ended: z.boolean(),
    }).strict()).mutation(async ({ ctx, input }) => {
      writable(ctx, input.previewHandlerId);
      const db = await database();
      return db.transaction(async tx => {
        const scope = and(eq(trainingAcademyRuns.attemptId, input.attemptId), eq(trainingAcademyRuns.userId, ctx.user.id));
        const [run] = await tx.select().from(trainingAcademyRuns).where(scope).limit(1).for("update");
        const now = Date.now();
        const module = requireToolRun(run, ctx.user.id, now);
        const progress = nextVideoProgress(run, module, input, now);
        if (run.completedAt === null) await tx.update(trainingAcademyRuns).set({ videoProgress: progress, updatedAt: now }).where(scope);
        return toolRunResult({ ...run, videoProgress: progress });
      });
    }),
    acknowledgeToolModule: protectedProcedure.input(runInput.extend({ acknowledged: z.literal(true) }).strict()).mutation(async ({ ctx, input }) => {
      writable(ctx, input.previewHandlerId);
      const db = await database();
      return db.transaction(async tx => {
        const scope = and(eq(trainingAcademyRuns.attemptId, input.attemptId), eq(trainingAcademyRuns.userId, ctx.user.id));
        const [run] = await tx.select().from(trainingAcademyRuns).where(scope).limit(1).for("update");
        const now = Date.now();
        const module = requireToolRun(run, ctx.user.id, now);
        if (run.completedAt !== null) return toolRunResult(run);
        if (!canAcknowledgeVideo(module, videoState(run))) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Play at least 95% of this video and reach its end before acknowledging watched." });
        const state = { completedAt: now, passed: true, correct: 0, total: 0, updatedAt: now };
        await tx.update(trainingAcademyRuns).set(state).where(scope);
        return toolRunResult({ ...run, ...state });
      });
    }),
  };
}
