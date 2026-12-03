/** Local runtime validation only; manifest metadata comes from the academy API. */
export interface AcademyModule {
  id: string;
  title: string;
  track: string;
  order: number;
  minutes: number;
  slides: number;
  quizTotal: number;
  complete?: boolean;
  finished?: boolean;
  passed?: boolean;
  correct?: number | null;
  total?: number | null;
  completedAt?: string | number | Date | null;
  slide?: number | null;
}
export type AcademyMessage =
  | { type: "ready"; slides: number }
  | { type: "progress"; slide: number; of: number }
  | {
      type: "complete";
      correct: number;
      total: number;
      passed: boolean;
      completedAt: string;
    }
  | { type: "navigate"; target: "next" | "prev" | "index" };

const integer = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n) && Number.isInteger(n);
const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Modules run in a scripts-only opaque-origin sandbox. Trust neither origin
 * alone nor a claimed id: both the exact current Window and manifest id match. */
export function validateAcademyMessage(
  event: Pick<MessageEvent, "origin" | "source" | "data">,
  frameWindow: Window | null,
  module: AcademyModule,
  knownIds: ReadonlySet<string>
): AcademyMessage | null {
  if (!frameWindow || event.origin !== "null" || event.source !== frameWindow)
    return null;
  const d: unknown = event.data;
  if (
    !record(d) ||
    d.source !== "whip-claims-academy" ||
    d.version !== 1 ||
    d.module !== module.id ||
    !knownIds.has(module.id)
  )
    return null;
  const fields: Record<string, string[]> = {
    ready: ["slides"],
    progress: ["slide", "of"],
    complete: ["correct", "total", "passed", "completedAt"],
    navigate: ["target"],
  };
  if (typeof d.type !== "string" || !Object.hasOwn(fields, d.type)) return null;
  const allowed = new Set([
    "source",
    "version",
    "module",
    "title",
    "type",
    ...fields[d.type],
  ]);
  if (
    Object.keys(d).some(key => !allowed.has(key)) ||
    (d.title !== undefined &&
      (typeof d.title !== "string" || d.title !== module.title))
  )
    return null;
  if (
    !integer(module.slides) ||
    module.slides < 1 ||
    !integer(module.quizTotal) ||
    module.quizTotal < 0
  )
    return null;
  switch (d.type) {
    case "ready":
      return integer(d.slides) && d.slides === module.slides
        ? { type: "ready", slides: d.slides }
        : null;
    case "progress":
      return integer(d.slide) &&
        d.slide >= 1 &&
        d.slide <= module.slides &&
        d.of === module.slides
        ? { type: "progress", slide: d.slide, of: d.of }
        : null;
    case "complete": {
      if (
        !integer(d.correct) ||
        !integer(d.total) ||
        d.total !== module.quizTotal ||
        d.correct < 0 ||
        d.correct > d.total ||
        typeof d.passed !== "boolean" ||
        d.passed !== (d.total === 0 || d.correct / d.total >= 0.7)
      )
        return null;
      if (
        typeof d.completedAt !== "string" ||
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(d.completedAt) ||
        !Number.isFinite(Date.parse(d.completedAt))
      )
        return null;
      return {
        type: "complete",
        correct: d.correct,
        total: d.total,
        passed: d.passed,
        completedAt: d.completedAt,
      };
    }
    case "navigate":
      return d.target === "next" || d.target === "prev" || d.target === "index"
        ? { type: "navigate", target: d.target }
        : null;
    default:
      return null;
  }
}

export type SaveState = "idle" | "saving" | "saved" | "failed";
type Completion = Extract<AcademyMessage, { type: "complete" }>;

/** One queue per iframe/attempt. Failed work stays at the head for explicit
 * retry, so a completion can never race or bypass pending slide writes. */
export class AcademySaveQueue {
  private tasks: Array<() => Promise<unknown>> = [];
  private busy = false;
  private dead = false;
  private completionQueued = false;
  private coverage = 0;
  ready = false;
  completed = false;
  state: SaveState = "idle";
  constructor(
    private options: {
      module: AcademyModule;
      progress: (slide: number) => Promise<unknown>;
      complete: (score: Completion) => Promise<unknown>;
      onState: (state: SaveState) => void;
      onCompleted: (score: Completion) => void;
    }
  ) {}
  invalidate() {
    this.dead = true;
    this.tasks = [];
  }
  get pending() {
    return this.busy || this.tasks.length > 0;
  }
  get hasCompletion() {
    return this.completionQueued;
  }
  receive(message: AcademyMessage) {
    if (this.dead) return;
    if (message.type === "ready") {
      this.ready = true;
      return;
    }
    if (message.type === "progress") {
      // Backtracking is allowed. Forward gaps never establish slide coverage.
      if (message.slide > this.coverage + 1 || this.completionQueued) return;
      this.coverage = Math.max(this.coverage, message.slide);
      this.tasks.push(() => this.options.progress(message.slide));
      if (this.state !== "failed") void this.drain();
    }
    if (
      message.type === "complete" &&
      this.ready &&
      this.coverage === this.options.module.slides &&
      !this.completionQueued
    ) {
      this.completionQueued = true;
      this.tasks.push(async () => {
        await this.options.complete(message);
        if (this.dead) return;
        this.completed = true;
        this.options.onCompleted(message);
      });
      if (this.state !== "failed") void this.drain();
    }
  }
  retry() {
    if (!this.dead && this.state === "failed") void this.drain();
  }
  private change(state: SaveState) {
    if (!this.dead) {
      this.state = state;
      this.options.onState(state);
    }
  }
  private async drain() {
    if (this.busy || this.dead) return;
    this.busy = true;
    this.change("saving");
    while (this.tasks.length && !this.dead) {
      try {
        await this.tasks[0]();
        if (this.dead) break;
        this.tasks.shift();
      } catch {
        this.busy = false;
        this.change("failed");
        return;
      }
    }
    this.busy = false;
    if (!this.dead) this.change("saved");
  }
}

export function academyStatus(module: AcademyModule) {
  if (module.passed === true) return "Passed";
  if (module.finished === true) return "Finished · retry to pass";
  if (typeof module.slide === "number" && module.slide > 0)
    return "In progress";
  return "Not started";
}
