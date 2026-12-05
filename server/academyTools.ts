import { TRPCError } from "@trpc/server";
import type { TrainingAcademyRun } from "../drizzle/trainingSchema";
import { ACADEMY_TOOLS, getToolModule, toolMediaReady, toolCoveredSeconds, TOOL_COVERAGE_REQUIRED, TOOL_MAX_SEGMENT_SECONDS, type ToolModule, type ToolVideoProgress } from "../shared/academyToolsCatalog";

export function mergeToolRanges(ranges: readonly [number, number][]): [number, number][] {
  const merged: [number, number][] = [];
  for (const [from, to] of [...ranges].sort((a, b) => a[0] - b[0])) {
    const previous = merged.at(-1);
    if (previous && from <= previous[1]) previous[1] = Math.max(previous[1], to);
    else merged.push([from, to]);
  }
  return merged;
}
export function videoState(run?: TrainingAcademyRun): ToolVideoProgress {
  const state = run?.videoProgress;
  return state && Array.isArray(state.ranges) ? state : { ranges: [], position: 0, ended: false };
}
export function requireToolRun(run: TrainingAcademyRun | undefined, userId: number, now: number) {
  if (!run || run.userId !== userId) throw new TRPCError({ code: "NOT_FOUND", message: "This video run was not found." });
  const module = getToolModule(run.moduleId);
  if (!module || !toolMediaReady(module) || run.version !== module.version || run.slides !== 0 || run.quizTotal !== 0)
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Approved media changed or is unavailable. Reopen the module." });
  if (run.completedAt === null && now >= run.expiresAt)
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "This video run expired. Reopen to resume saved coverage." });
  return module;
}
export type VideoReport = { segment: [number, number] | null; position: number; ended: boolean };
export function nextVideoProgress(run: TrainingAcademyRun, module: ToolModule & { media: NonNullable<ToolModule["media"]> }, input: VideoReport, now: number): ToolVideoProgress {
  const duration = module.media.duration;
  if (!Number.isFinite(input.position) || input.position < 0 || input.position > duration + 0.5)
    throw new TRPCError({ code: "BAD_REQUEST", message: "Video position is out of bounds." });
  const old = videoState(run);
  if (run.completedAt !== null) return old;
  let ranges = old.ranges;
  if (input.segment) {
    const [from, to] = input.segment;
    if (![from, to].every(Number.isFinite) || from < 0 || to > duration + 0.05 || to <= from || to - from > TOOL_MAX_SEGMENT_SECONDS || Math.abs(to - input.position) > 1)
      throw new TRPCError({ code: "BAD_REQUEST", message: "Report bounded actual playback, not a seek or skipped video." });
    ranges = mergeToolRanges([...ranges, [from, Math.min(to, duration)]]);
    const elapsedBudget = (old.baselineCoveredSeconds ?? 0) + Math.max(0, now - run.startedAt) / 1000 * 2 + 0.5;
    if (toolCoveredSeconds(ranges) > elapsedBudget)
      throw new TRPCError({ code: "BAD_REQUEST", message: "Playback coverage exceeds elapsed run time." });
    if (ranges.length > 1000) throw new TRPCError({ code: "BAD_REQUEST", message: "Too many discontinuous playback ranges." });
  }
  const nearEnd = input.position >= duration - 1 && ranges.some(([, to]) => to >= duration - 1);
  if (input.ended && !nearEnd) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Play the end of the video before acknowledging it." });
  return { ranges, position: Math.min(input.position, duration), ended: old.ended || input.ended, baselineCoveredSeconds: old.baselineCoveredSeconds ?? 0 };
}
export function canAcknowledgeVideo(module: ToolModule, state: ToolVideoProgress) {
  return toolMediaReady(module) && state.ended && toolCoveredSeconds(state.ranges) >= module.media.duration * TOOL_COVERAGE_REQUIRED;
}
export function toolsSummary(rows: readonly TrainingAcademyRun[], catalog: readonly ToolModule[] = ACADEMY_TOOLS) {
  const modules = catalog.map(module => {
    const matching = rows.filter(row => row.moduleId === module.id && row.version === module.version && row.slides === 0 && row.quizTotal === 0)
      .sort((a, b) => b.startedAt - a.startedAt || b.attemptId.localeCompare(a.attemptId));
    const finished = matching.find(row => row.completedAt !== null && row.passed === true);
    const state = videoState(finished ?? matching[0]);
    const available = toolMediaReady(module);
    return { ...module, available, watched: available && !!finished, coveredSeconds: toolCoveredSeconds(state.ranges),
      position: state.position, ended: state.ended, completedAt: finished?.completedAt ?? null };
  });
  return { modules, total: modules.filter(module => module.available).length, planned: modules.length,
    watched: modules.filter(module => module.watched).length };
}
export function toolRunResult(run: TrainingAcademyRun) {
  return { attemptId: run.attemptId, moduleId: run.moduleId, version: run.version, ...videoState(run),
    coveredSeconds: toolCoveredSeconds(videoState(run).ranges), watched: run.completedAt !== null && run.passed === true, completedAt: run.completedAt };
}
