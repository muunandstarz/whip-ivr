import { TRPCError } from "@trpc/server";
import type { TrainingAcademyRun } from "../drizzle/trainingSchema";
import { ACADEMY_MODULES, getAcademyModule } from "../shared/trainingAcademy";

/** No score is inferred from progress, and no legacy self-reported state is read. */
export function academySummary(rows: readonly TrainingAcademyRun[]) {
  const modules = ACADEMY_MODULES.map(module => {
    const runs = rows.filter(row => row.moduleId === module.id && row.version === module.version)
      .sort((a, b) => b.startedAt - a.startedAt || b.attemptId.localeCompare(a.attemptId));
    const current = runs[0];
    const finished = runs.filter(row => row.completedAt !== null);
    const bestPassing = finished.filter(row => row.passed === true)
      .sort((a, b) => (b.correct ?? 0) - (a.correct ?? 0) || (a.completedAt! - b.completedAt!))[0];
    const latestFinished = [...finished].sort((a, b) => b.completedAt! - a.completedAt!)[0];
    const score = bestPassing ?? latestFinished;
    return {
      ...module,
      slide: current?.slide ?? 0,
      currentProgress: current ? {
        attemptId: current.attemptId, slide: current.slide, slides: module.slides,
        startedAt: current.startedAt, expiresAt: current.expiresAt,
      } : null,
      complete: !!bestPassing,
      finished: finished.length > 0,
      passed: !!bestPassing,
      correct: score?.correct ?? null,
      total: score?.total ?? null,
      completedAt: score?.completedAt ?? null,
    };
  });
  return {
    modules, completed: modules.filter(module => module.complete).length,
    total: modules.length, finished: modules.filter(module => module.finished).length,
  };
}

export function requireAcademyRun(run: TrainingAcademyRun | undefined, userId: number, now: number) {
  if (!run || run.userId !== userId) throw new TRPCError({ code: "NOT_FOUND", message: "This training run was not found." });
  const module = getAcademyModule(run.moduleId);
  if (!module || run.version !== module.version || run.slides !== module.slides || run.quizTotal !== module.quizTotal)
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This module version has changed. Open a new training run." });
  if (run.completedAt === null && now >= run.expiresAt)
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This training run expired. Open the module again to start a new run." });
  return module;
}

export function nextAcademySlide(run: TrainingAcademyRun, slide: number) {
  if (!Number.isSafeInteger(slide) || slide < 1 || slide > run.slides || slide > run.slide + 1)
    throw new TRPCError({ code: "BAD_REQUEST", message: "Report each training slide sequentially, starting with slide 1." });
  return Math.max(run.slide, slide);
}

export function validateAcademyCompletion(run: TrainingAcademyRun, correct: number, total: number) {
  if (!Number.isSafeInteger(correct) || !Number.isSafeInteger(total) || correct < 0 || total < 0 ||
      correct > total || total !== run.quizTotal)
    throw new TRPCError({ code: "BAD_REQUEST", message: "The score does not match this module's knowledge check." });
  if (run.slide !== run.slides)
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Finish and report every slide before completing this module." });
  if (run.completedAt !== null && (run.correct !== correct || run.total !== total))
    throw new TRPCError({ code: "CONFLICT", message: "This attempt already has a saved score. Start a new attempt to retry." });
  return total === 0 || correct * 100 >= total * 70;
}

export function academyCompletionResult(run: TrainingAcademyRun) {
  return {
    attemptId: run.attemptId, moduleId: run.moduleId, finished: true as const,
    passed: run.passed === true, complete: run.passed === true,
    correct: run.correct!, total: run.total!, completedAt: run.completedAt!,
  };
}
